import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { STATUTS_COURSE_ACTIVE } from "@/lib/commandes";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { lirePosition, positionPartageable, vueSuiviClient } from "@/lib/logistique/position";
import { suivrePosition } from "@/lib/livraison-code";
import { notifierEtapeCommande } from "@/lib/notifications-commande";

const limitePosition = rateLimit({ windowMs: 60_000, max: 40, keyPrefix: "position-lien" });

// Lien livreur (livreurToken) : valable seulement pendant la course. Livrée ou
// annulée, il ne donne plus ni l'adresse du client ni l'envoi de position.
const COURSE_TERMINEE = { error: "Cette course est terminée : ce lien n'est plus actif." };

// GET — client/marchand poll la position du livreur
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const commande = await prisma.commande.findFirst({
    where: { OR: [{ trackingToken: token }, { livreurToken: token }] },
    select: {
      id: true, numero: true, statut: true, livraisonStatut: true, updatedAt: true,
      clientNom: true, clientTelephone: true, adresseExacte: true, adresseLivraison: true, ville: true,
      latitudeClient: true, longitudeClient: true, mapsLienClient: true,
      livreurPosition: true, livreurNom: true, livreurTelephone: true, livreurId: true, livreur: { select: { vehicule: true } },
      trackingToken: true, livreurToken: true, codeLivraison: true, expedieeAt: true, livreeAt: true, echecRaison: true,
      lignes: { select: { nom: true, quantite: true, prix: true, imageUrl: true, produitId: true } },
      tenant: { select: { nomBoutique: true, logoUrl: true, slug: true, whatsapp: true, whatsappNumero: true, telephone: true } },
    },
  });
  if (!commande) return NextResponse.json({ error: "Introuvable" }, { status: 404 });

  // Ne pas exposer livreurToken au client (uniquement trackingToken)
  const isLivreurToken = commande.livreurToken === token;
  if (isLivreurToken && !STATUTS_COURSE_ACTIVE.includes(commande.statut)) return NextResponse.json(COURSE_TERMINEE, { status: 410 });

  const vue = isLivreurToken ? commande : vueSuiviClient(commande, new Date());
  const { livreurId, livreur, tenant, ...reste } = vue;
  // Personne d'assigné ni de nom déclaré par le lien : c'est la boutique qui livre (cas par défaut).
  const parBoutique = !livreurId && !commande.livreurNom;
  return NextResponse.json({
    commande: {
      ...reste,
      tenant: { nomBoutique: tenant.nomBoutique, logoUrl: tenant.logoUrl, slug: tenant.slug, whatsapp: tenant.whatsappNumero || tenant.whatsapp || undefined },
      parBoutique,
      livreurVehicule: livreur?.vehicule ?? undefined,
      // Pendant la course, le client peut appeler celui qui livre : le livreur, ou la boutique quand elle livre elle-même.
      livreurTelephone: vue.livreurTelephone ?? (parBoutique && !(vue as { lienExpire?: boolean }).lienExpire ? tenant.telephone || tenant.whatsappNumero || tenant.whatsapp || null : null),
      livreurToken: isLivreurToken ? commande.livreurToken : undefined,
      // Jamais au lien livreur : avec le lien client il lirait le code de remise et se déclarerait livré sans voir le client.
      trackingToken: isLivreurToken ? undefined : commande.trackingToken,
      // Le livreur doit pouvoir joindre le client ; la page de suivi du client n'en a pas besoin.
      clientTelephone: isLivreurToken ? commande.clientTelephone : undefined,
      // Le code prouve la remise au client : jamais exposé au lien livreur, et inutile une fois livrée
      codeLivraison: !isLivreurToken && ["expediee", "tentative_echouee"].includes(commande.statut) ? commande.codeLivraison : undefined,
    },
  });
}

// POST — livreur envoie sa position GPS
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const rl = limitePosition.check(token);
    if (!rl.success) return rateLimitResponse(rl.reset);
    const { lat: latBrute, lng: lngBrute, nom, telephone } = await req.json();
    const position = lirePosition(latBrute, lngBrute);
    if (!position) return NextResponse.json({ error: "Position invalide" }, { status: 400 });
    const { lat, lng } = position;

    const commande = await prisma.commande.findFirst({
      where: { livreurToken: token },
    });
    if (!commande) return NextResponse.json({ error: "Token livreur invalide" }, { status: 404 });
    if (!STATUTS_COURSE_ACTIVE.includes(commande.statut)) return NextResponse.json(COURSE_TERMINEE, { status: 410 });

    // Identité affichée au client : jamais réécrite par le lien. Livreur assigné (compte) :
    // elle vient de l'assignation. Livreur externe : sa première déclaration fait foi.
    const externe = !commande.livreurId;
    // Proche (≈ 500 m) puis arrivé (≈ 80 m) : annoncés une seule fois, drapeaux gardés dans livreurPosition.
    const suivi = positionPartageable(commande.statut)
      ? suivrePosition(commande.livreurPosition, { lat, lng }, { lat: commande.latitudeClient, lng: commande.longitudeClient }, new Date())
      : null;
    await prisma.commande.update({
      where: { id: commande.id },
      data: {
        // Avant le départ, la position n'est pas conservée.
        ...(suivi ? { livreurPosition: suivi.position } : {}),
        ...(externe && nom && !commande.livreurNom ? { livreurNom: String(nom).slice(0, 60) } : {}),
        ...(externe && telephone && !commande.livreurTelephone ? { livreurTelephone: String(telephone).slice(0, 30) } : {}),
      },
    });

    if (suivi?.etape) {
      const etape = suivi.etape;
      after(() => notifierEtapeCommande({ commandeId: commande.id, etape }));
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
