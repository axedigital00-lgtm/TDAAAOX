// Créer une commande physique ou en dropshipping (paiement à la livraison) + lien WhatsApp + tokens
// tracking/facture. Le marchand est prévenu par e-mail et sur le dashboard ; le client lui envoie sa
// commande sur WhatsApp. Les produits numériques ont leur propre route (/api/commandes/numerique).
// canal « en_ligne » (Paiement en ligne activé par la boutique) : prix majorés (MAJORATION_EN_LIGNE),
// stock réservé, dépôt Mobile Money lancé (lib/paiements/commande-numerique.ts) ; le client attend la
// validation sur /[slug]/paiement. Le marchand n'est prévenu qu'une fois le paiement confirmé.
import { lienBoutique } from "@/lib/origine-site";
import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { erreurQuantite, lireVenteGros, prixPourQuantite } from "@/lib/commerce/gros";
import { publier } from "@/lib/controle-ia/evenements";
import { genererNumeroCommande, formatMontant } from "@/lib/utils";
import { notifierEtapeCommande } from "@/lib/notifications-commande";
import { envoyerAlerteNouvelleCommande, emailReel } from "@/lib/email";
import { fraisLivraisonServeur, poidsPanier, verifierZone } from "@/lib/livraison";
import { villeCommande } from "@/lib/livraison-reglages";
import { codePays } from "@/lib/devise-convert";
import { randomBytes, randomUUID } from "crypto";
import { rateLimit, getClientIp, rateLimitResponse } from "@/lib/rate-limit";
import { reductionPromo, filtreUsagePromo, TYPES_NUMERIQUES, MAJORATION_EN_LIGNE, prixEnLigne, tauxCommande } from "@/lib/pricing";
import { clientPawapay } from "@/lib/paiements/pawapay";
import { preparerPaiementCommande, lancerPaiementCommande, ErreurVente } from "@/lib/paiements/commande-numerique";
import { RuptureStock, sortirStock } from "@/lib/stock";
import { COOKIE_XP, noterConversion } from "@/lib/builder/experiences";
import { noterReponses } from "@/lib/reglages-produit";
import { lireReglagesPaiement, moyensPhysique } from "@/lib/paiement-pays";
import { livreDans, paysLivres } from "@/lib/livraison-reglages";
import { synchroniserSheets } from "@/lib/commande-express/sheets";

function genToken() { return randomBytes(20).toString("hex"); }

// Formulaire public : limite par IP.
const limiteCommande = rateLimit({ windowMs: 60_000, max: 10, keyPrefix: "commande-vitrine" });

export async function POST(req: NextRequest) {
  try {
    const rl = limiteCommande.check(getClientIp(req));
    if (!rl.success) return rateLimitResponse(rl.reset);
    // Prix, total, remise et devise NE viennent JAMAIS du navigateur : recalculés depuis la base.
    const { tenantId, slug, client, items: itemsClient, codePromo: codeSaisi, localisation, canal, champPersonnalise, reponses, zone, codeAffiliation } = await req.json();
    const enLigne = canal === "en_ligne";
    const viaWhatsapp = !enLigne && canal !== "direct";

    if (!tenantId || !Array.isArray(itemsClient) || !itemsClient.length || itemsClient.length > 50 || !client?.nom || !client?.telephone) {
      return NextResponse.json({ error: "Données manquantes" }, { status: 400 });
    }
    // Ville (ou zone choisie dans la liste) obligatoire : elle dit où livrer et fixe les frais.
    if (!String(zone ?? "").trim() && !String(client.ville ?? "").trim()) {
      return NextResponse.json({ error: "Indiquez votre ville de livraison" }, { status: 400 });
    }

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.statut !== "active") {
      return NextResponse.json({ error: "Boutique introuvable" }, { status: 404 });
    }

    // Pays où la boutique livre (Ma boutique → Livraison), puis moyen choisi accepté par la boutique (le navigateur ne fait que proposer).
    const livres = paysLivres(tenant);
    if (!livreDans(livres, client?.pays)) {
      return NextResponse.json({ error: "Cette boutique ne livre pas encore dans ce pays. Contactez-la pour commander." }, { status: 409 });
    }
    const moyens = moyensPhysique(lireReglagesPaiement(tenant.parametresPaiement), {
      paysClient: codePays(client?.pays), paysBoutique: tenant.pays, paysLivres: livres,
    });
    if (enLigne ? !moyens.enLigne : !(viaWhatsapp ? moyens.whatsapp : moyens.livraison)) {
      return NextResponse.json({ error: enLigne ? "Le paiement en ligne n'est pas proposé par cette boutique" : "Ce moyen de commande n'est pas proposé par cette boutique" }, { status: 409 });
    }

    const produits = await prisma.produit.findMany({
      where: { id: { in: itemsClient.map((i: any) => String(i.produitId)) }, tenantId, actif: true },
      select: { id: true, nom: true, type: true, prix: true, images: true, venteGros: true, champsCommande: true, variantes: { where: { actif: true }, select: { nom: true, valeur: true, prix: true } } },
    });
    const notes: string[] = [];
    const items: { produitId: string; nom: string; prix: number; quantite: number; imageUrl: string | null; variante: string | null }[] = [];
    for (const item of itemsClient) {
      const p = produits.find((x) => x.id === String(item.produitId));
      if (!p) return NextResponse.json({ error: "Produit introuvable dans cette boutique" }, { status: 400 });
      if (TYPES_NUMERIQUES.has(p.type)) {
        return NextResponse.json({ error: "Ce produit se paie en ligne" }, { status: 400 });
      }
      const { note, erreur } = noterReponses(p.champsCommande, reponses);
      if (erreur) return NextResponse.json({ error: erreur }, { status: 400 });
      if (note) notes.push(note);
      const variante = item.variante ? p.variantes.find((v) => `${v.nom}: ${v.valeur}` === item.variante) : null;
      if (item.variante && !variante) return NextResponse.json({ error: `Variante « ${item.variante} » introuvable pour ${p.nom}` }, { status: 400 });
      const quantite = Math.min(Math.max(Math.floor(Number(item.quantite) || 1), 1), 99999);
      const gros = lireVenteGros(p.venteGros);
      const refus = erreurQuantite(gros, quantite, p.nom) ?? (!gros && quantite > 999 ? `${p.nom} : maximum 999 unités` : null);
      if (refus) return NextResponse.json({ error: refus }, { status: 400 });
      const prixMarchand = prixPourQuantite(variante?.prix ?? p.prix, gros, quantite);
      items.push({
        // À la livraison : prix du marchand, sans commission ; prix de gros selon la quantité. En ligne : majoré.
        produitId: p.id, nom: p.nom, prix: enLigne ? prixEnLigne(prixMarchand) : prixMarchand,
        quantite,
        imageUrl: p.images[0] ?? null, variante: variante ? item.variante : null,
      });
    }
    if (champPersonnalise?.valeur) notes.push(`${String(champPersonnalise.label ?? "").slice(0, 80)} : ${String(champPersonnalise.valeur).slice(0, 300)}`);
    const sousTotal = items.reduce((s, i) => s + i.prix * i.quantite, 0);
    const devise = tenant.devise;

    // Code promo revérifié ici (le panier ne fait qu'afficher une estimation).
    const promo = codeSaisi ? await prisma.codePromo.findFirst({ where: { tenantId, code: String(codeSaisi).toUpperCase(), actif: true } }) : null;
    const reduction = reductionPromo(promo, sousTotal, items);
    const promoValide = promo && reduction > 0;
    const total = sousTotal - reduction;
    const codePromo = promoValide ? promo.code : null;

    let clientRecord = await prisma.client.findFirst({ where: { tenantId, telephone: client.telephone } });
    if (!clientRecord) {
      clientRecord = await prisma.client.create({
        data: {
          tenantId, nom: client.nom,
          email: client.email?.trim() || null, // facultatif : le client se retrouve par son téléphone
          telephone: client.telephone, ville: client.ville || null, pays: client.pays || null,
        },
      });
    }

    const trackingToken = genToken();
    const livreurToken  = genToken();
    const mapsLien = localisation?.lat
      ? `https://www.google.com/maps?q=${localisation.lat},${localisation.lng}`
      : null;

    // Frais de livraison calculés côté serveur — jamais confiance en un
    // montant envoyé par le client (seuls le pays et le quartier choisis
    // servent à trouver la ReglePort applicable — voir lib/livraison.ts).
    const erreurZone = await verifierZone(tenantId, codePays(client?.pays), zone);
    if (erreurZone) return NextResponse.json({ error: erreurZone }, { status: 400 });
    const poids = await poidsPanier(tenantId, items);
    const montantLivraison = await fraisLivraisonServeur({ tenantId, pays: codePays(client?.pays), zone, poids, montantCommande: total });
    const montantTotalAvecLivraison = total + montantLivraison;

    // En ligne : numéro Mobile Money vérifié (opérateur ouvert, montant accepté) AVANT de réserver le stock.
    const pawapay = enLigne ? clientPawapay() : null;
    if (enLigne && !pawapay) return NextResponse.json({ error: "Le paiement en ligne n'est pas disponible pour le moment" }, { status: 503 });
    const paiement = pawapay ? await preparerPaiementCommande(pawapay, String(client.telephonePaiement || client.telephone), montantTotalAvecLivraison, devise) : null;
    const depositId = randomUUID();

    // Création + sortie du stock dans la même transaction : une rupture annule tout.
    const commande = await prisma.$transaction(async (tx) => {
      const c = await tx.commande.create({
      data: {
        tenantId, numero: genererNumeroCommande(),
        clientId: clientRecord.id,
        clientNom: client.nom,
        clientEmail: client.email?.trim() || (emailReel(clientRecord.email) ? clientRecord.email : null),
        clientTelephone: client.telephone,
        adresseLivraison: localisation?.adresseExacte || client.adresse || "À préciser",
        ville: villeCommande(zone, client.ville) || "—",
        tauxCommission: enLigne ? tauxCommande(items, MAJORATION_EN_LIGNE) : null, // à la livraison : rien n'est prélevé
        pays: client.pays || "—",
        montantSousTotal: sousTotal,
        montantReduction: reduction,
        codePromoId: promoValide ? promo.id : null,
        montantLivraison,
        montantTotal: montantTotalAvecLivraison,
        devise,
        statut: "en_attente",
        paiementStatut: "pending",
        methodePaiement: enLigne ? "pawapay" : viaWhatsapp ? "whatsapp_cod" : "direct_cod",
        codeAffiliation: codeAffiliation || null,
        noteClient: notes.join("\n") || null,
        trackingToken,
        livreurToken,
        latitudeClient: localisation?.lat ?? null,
        longitudeClient: localisation?.lng ?? null,
        adresseExacte: localisation?.adresseExacte || client.adresse || null,
        mapsLienClient: mapsLien,
        lignes: {
          create: items,
        },
      },
      include: { lignes: true },
      });
      await sortirStock(tx, { tenantId, commandeId: c.id, motif: `Commande #${c.numero}` });
      // Incrément conditionnel : deux commandes simultanées ne dépassent pas maxUtilisations.
      if (promoValide) {
        const { count } = await tx.codePromo.updateMany({ where: filtreUsagePromo(promo), data: { utilisations: { increment: 1 } } });
        if (!count) throw new RuptureStock("Ce code promo vient d'être épuisé — réessayez sans le code");
      }
      if (paiement) await tx.paiementPawapay.create({ data: { id: depositId, type: "commande", tenantId, commandeId: c.id, montant: paiement.montantDepot, devise: paiement.depot.devise, pays: paiement.depot.pays } });
      return c;
    });

    publier(tenantId, "order.created", { commandeId: commande.id, numero: commande.numero, montant: commande.montantTotal, devise: commande.devise, methode: commande.methodePaiement });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://axsoafrica.com";
    const factureUrl  = await lienBoutique(tenant.slug, `/facture/${trackingToken}`);
    const trackingUrl = await lienBoutique(tenant.slug, `/tracking/${trackingToken}`);
    const adresseLivraison = [localisation?.adresseExacte || client.adresse, client.ville, client.pays].filter(Boolean).join(", ");

    const lignesTexte = items.map((i) =>
      `• ${i.nom}${i.variante ? ` (${i.variante})` : ""} × ${i.quantite} — ${formatMontant(i.prix * i.quantite, devise)}`
    ).join("\n");

    // Message WhatsApp marchand (nouvelle commande)
    const messageMarchand = [
      `🛍️ *Nouvelle commande — ${tenant.nomBoutique}*`,
      `📋 N° *${commande.numero}*`,
      ``,
      `👤 *Client :* ${client.nom}`,
      `📞 *Tél :* ${client.telephone}`,
      adresseLivraison ? `📍 *Adresse :* ${adresseLivraison}` : null,
      mapsLien ? `🗺️ *Google Maps :* ${mapsLien}` : null,
      ...notes.map((n) => `📝 ${n}`),
      ``,
      `🛒 *Articles :*`,
      lignesTexte,
      ``,
      montantLivraison > 0 ? `🚚 *Livraison${zone ? ` (${zone})` : ""} :* ${formatMontant(montantLivraison, devise)}` : null,
      `💰 *Total à percevoir :* ${formatMontant(montantTotalAvecLivraison, devise)}`,
      codePromo ? `🏷️ Code promo : ${codePromo} (−${formatMontant(reduction, devise)})` : null,
      ``,
      `📄 Facture : ${factureUrl}`,
      `🚚 Tracking : ${trackingUrl}`,
    ].filter(Boolean).join("\n");

    const numero = (tenant.whatsappNumero || (tenant as any).whatsapp || "").replace(/\D/g, "");
    const whatsappUrl = numero ? `https://wa.me/${numero}?text=${encodeURIComponent(messageMarchand)}` : null;

    // Test A/B en cours : commande attribuée à la variante vue par ce visiteur (lib/builder/experiences.ts).
    await noterConversion(tenantId, req.cookies.get(COOKIE_XP)?.value);
    // Ligne dans la feuille Google du marchand dès la commande (il appelle le client tout de suite) : juste après
    // la réponse (waitUntil sur Cloudflare), sans attendre la tâche planifiée. Commande express comprise.
    after(() => synchroniserSheets(tenantId).catch((e) => console.error("[sheets]", tenantId, e instanceof Error ? e.message : e)));
    // En ligne : rien n'est annoncé avant le paiement (« paiement_confirme » au retour de pawaPay).
    if (pawapay && paiement) {
      const r = await lancerPaiementCommande(pawapay, { depositId, depot: paiement.depot, montantDepot: paiement.montantDepot, commande, tenant, origine: req.nextUrl.origin });
      return NextResponse.json({ commandeId: commande.id, numero: commande.numero, enLigne: true, paiementId: r.id, application: r.application, montantTotal: montantTotalAvecLivraison });
    }
    // Marchand (tableau de bord + push) et client (WhatsApp, e-mail récapitulatif, SMS) : lib/notifications-commande.ts.
    // Après la réponse : WhatsApp, e-mail et SMS ne ralentissent jamais le checkout.
    after(() => notifierEtapeCommande({ commandeId: commande.id, etape: "recue", extra: { acteur: "client", complement: champPersonnalise?.valeur ? `${champPersonnalise.label}: ${champPersonnalise.valeur}` : null } }));

    if (tenant.email) {
      await envoyerAlerteNouvelleCommande({
        email: tenant.email,
        numeroCommande: commande.numero,
        montantTotal: montantTotalAvecLivraison,
        devise,
        clientNom: client.nom,
        boutique: tenant.nomBoutique,
        lien: `${appUrl}/dashboard/commandes/${commande.id}`,
      }).catch(() => {});
    }

    // Message WhatsApp client (confirmation automatique)
    const telClient = client.telephone.replace(/\D/g, "");
    const messageClient = [
      `✅ *Commande confirmée — ${tenant.nomBoutique}*`,
      ``,
      `Bonjour ${client.nom} ! 🙏`,
      `Votre commande *#${commande.numero}* a bien été reçue.`,
      ``,
      `📋 *${items.length} article(s)* — Total : *${formatMontant(montantTotalAvecLivraison, devise)}*`,
      montantLivraison > 0 ? `🚚 dont livraison : ${formatMontant(montantLivraison, devise)}` : null,
      `💳 Paiement à la livraison`,
      ``,
      `📄 *Votre facture :*`,
      factureUrl,
      ``,
      `🚚 *Suivre votre livraison :*`,
      trackingUrl,
      ``,
      `Nous vous contacterons pour la livraison. Merci ! 🎉`,
    ].filter(Boolean).join("\n");

    const whatsappClientUrl = telClient ? `https://wa.me/${telClient}?text=${encodeURIComponent(messageClient)}` : null;

    return NextResponse.json({
      commandeId: commande.id,
      numero: commande.numero,
      viaWhatsapp,
      whatsappUrl,
      whatsappClientUrl,
      trackingToken,
      factureUrl,
      trackingUrl,
      montantLivraison,
      montantTotal: montantTotalAvecLivraison,
    });

  } catch (err) {
    if (err instanceof RuptureStock || err instanceof ErreurVente) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[whatsapp-creer]", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
