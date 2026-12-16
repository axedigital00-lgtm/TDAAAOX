// Actions sensibles de Stella : jamais exécutées directement. L'outil crée une
// demande de confirmation (AxiaProposition "confirmation") affichée dans la
// bulle Stella ; l'action ne part qu'au clic « Autoriser » du marchand
// (app/api/axia/propositions). Le blocage est côté serveur : le modèle ne
// peut pas le contourner, même par délégation à un agent ou via le cron.
import { randomUUID, createHash } from "crypto";
import { prisma } from "@/lib/prisma";

// Argent, prix, envois aux clients, publication, retours, livraison.
const SENSIBLES: Record<string, string> = {
  // Outils Stella (lib/axia/tools.ts)
  mettre_a_jour_prix: "Changer un prix",
  supprimer_produit: "Supprimer définitivement un produit",
  payer_commission_affilie: "Payer une commission",
  creer_code_promo: "Créer un code promo",
  router_commande_fournisseur: "Préparer une commande fournisseur",
  configurer_livraison: "Modifier la livraison",
  ajouter_regle_livraison: "Ajouter un tarif de livraison",
  publier_boutique: "Publier la boutique",
  configurer_moyens_paiement: "Changer les moyens de paiement",
  envoyer_campagne_email: "Envoyer une campagne email",
  envoyer_email_client: "Envoyer un email à un client",
  creer_automation: "Créer une automatisation",
  initier_retour: "Lancer un retour",
  creer_retour: "Créer un retour",
  mettre_a_jour_retour: "Modifier un retour",
  assigner_livreur: "Assigner un livreur",
  changer_statut_commande: "Changer le statut d'une commande",
  marquer_especes_remises: "Confirmer la remise des espèces d'un livreur",
  sync_fournisseurs: "Synchroniser les fournisseurs (stocks, pauses ; prix seulement si le prix automatique est activé)",
  appliquer_prix_fournisseur: "Appliquer les nouveaux prix après un changement de coût fournisseur",
  creer_popup: "Créer un popup (actif tout de suite)",
  // Outils des agents autonomes (lib/agents/*)
  ajuster_prix_produit: "Changer un prix",
  creer_offre_flash: "Créer une offre flash",
  creer_code_vip: "Créer un code VIP",
  relancer_clients_abandons: "Relancer des clients",
  campagne_reactivation: "Lancer une campagne de réactivation",
  campagne_acquisition_email: "Envoyer une campagne email",
  message_anniversaire: "Envoyer un message d'anniversaire",
  creer_programme_parrainage: "Créer un programme de parrainage",
  creer_pack_bundle: "Créer un pack produits",
  desactiver_produit_rupture: "Désactiver un produit",
  mettre_a_jour_statut: "Changer le statut d'une commande",
  // Caisse & magasin (lib/axia/pos-tools.ts) : actions préparées, jamais exécutées sans validation
  pos_preparer_bon_commande: "Préparer un bon de commande fournisseur (brouillon)",
  pos_preparer_promotion: "Préparer une promotion (inactive)",
  pos_preparer_inventaire: "Ouvrir un inventaire",
  pos_preparer_transfert: "Préparer un transfert de stock (brouillon)",
  // Académie (lib/axia/academie-tools.ts) : génération IA payante, publication
  releasit_creer_offre_quantite: "Créer une offre de quantité Releasit (prix dégressif appliqué aux commandes)",
  academie_lancer_generation: "Lancer une génération IA de formation (coût estimé débité du plafond IA)",
  academie_publier_formation: "Publier le studio en formation (inactive)",
};

// Connecteurs (Meta, WhatsApp, Gmail, SMS…) : tout ce qui publie ou envoie.
// Higgsfield : chaque génération consomme des crédits payants.
const PREFIXES_ENVOI = /^(meta|whatsapp|gmail|sms|tiktok|google_ads|higgsfield)_/;
const LECTURE = /(^|_)(lister|lire|stats|statut)(_|$)/;

/** Consigne à ajouter au prompt de tout assistant qui passe par demanderConfirmation. */
export const CONSIGNE_ACCORD = `─── ACTIONS SENSIBLES : ACCORD DU MARCHAND ───
Toute modification d'un produit (modifier_produit, enrichir_produit : prix, textes, bouton d'achat, champs de commande…), suppression d'un produit, codes promo, synchronisation fournisseurs, popups, générations Higgsfield (crédits payants), envois aux clients (email, WhatsApp, SMS, réseaux sociaux), paiements, publication, retours, livraisons (assigner un livreur, changer le statut d'une commande, confirmer une remise d'espèces) : quand tu appelles un de ces outils, l'action n'est PAS exécutée tout de suite. Le marchand reçoit une demande d'autorisation (bouton « Autoriser ») dans la fenêtre de Stella, juste sous ta réponse. Dis-lui en une phrase ce que tu t'apprêtes à faire et que tu attends son feu vert — ne dis jamais que c'est fait.
- Quand le marchand te demande explicitement une de ces actions (« assigne… », « passe la commande en… », « envoie… »), appelle l'outil tout de suite : la bulle EST la demande d'accord. Ne lui redemande pas « tu valides ? » dans le texte, sinon il doit dire oui deux fois.
- Si c'est toi qui as l'idée (il ne l'a pas demandée), propose-la d'abord en une phrase et attends sa réponse avant d'appeler l'outil.
- Ne parle JAMAIS de la bulle ni d'une validation en attente si tu n'as pas appelé l'outil dans cette réponse et reçu « EN ATTENTE DE CONFIRMATION ».`;

// Un produit n'est jamais changé sans l'accord du marchand ; appelé avec le seul produitId, l'outil ne fait que lire la fiche.
const modifieProduit = (nom: string, args?: Record<string, any>) =>
  (nom === "modifier_produit" || nom === "enrichir_produit") && Object.entries(args ?? {}).some(([k, v]) => k !== "produitId" && v !== undefined && v !== null);

export function estSensible(nom: string, args?: Record<string, any>): boolean {
  return nom in SENSIBLES || (PREFIXES_ENVOI.test(nom) && !LECTURE.test(nom)) || modifieProduit(nom, args);
}

// Les ids techniques ne disent rien au marchand qui doit décider : on les remplace par des noms.
async function lisibles(tenantId: string, args: Record<string, any>): Promise<Record<string, any>> {
  const a = { ...(args ?? {}) };
  if (a.livreurId) {
    const l = await prisma.livreur.findUnique({ where: { id: String(a.livreurId) }, select: { nom: true, telephone: true } }).catch(() => null);
    delete a.livreurId;
    if (l) a.livreur = `${l.nom} (${l.telephone})`;
  }
  if (a.produitId) {
    const p = await prisma.produit.findFirst({ where: { id: String(a.produitId), tenantId }, select: { nom: true } }).catch(() => null);
    delete a.produitId;
    if (p) a.produit = p.nom;
  }
  if (a.commandeId) {
    const c = await prisma.commande.findFirst({ where: { tenantId, OR: [{ id: String(a.commandeId) }, { numero: String(a.commandeId) }] }, select: { numero: true } }).catch(() => null);
    delete a.commandeId;
    if (c) a.commande = `#${c.numero}`;
  }
  return a;
}

// Noms lisibles des paramètres les plus courants ; les autres sont découpés en mots.
const LIBELLES: Record<string, string> = {
  nom: "Nom", description: "Description", prix: "Prix", prixCompare: "Prix barré", cout: "Coût d'achat", categorie: "Catégorie",
  tags: "Mots-clés", actif: "En vente", featured: "Mis en avant", visibleListage: "Visible dans le catalogue", masquerVentes: "Ventes masquées",
  texteBoutonAchat: "Texte du bouton d'achat", champsCommande: "Champs du formulaire de commande", type: "Type", stock: "Stock",
  suivreStock: "Suivi du stock", poids: "Poids", sku: "Référence", codeBarres: "Code-barres", images: "Photos", ajouter_images: "Photos ajoutées",
  retirer_images: "Photos retirées", videos: "Vidéos", metaTitle: "Titre pour Google", metaDesc: "Description pour Google", ogImage: "Image de partage",
  fichierUrl: "Fichier", fichierNom: "Nom du fichier", produit: "Produit", commande: "Commande", livreur: "Livreur", statut: "Statut",
  code: "Code", reduction: "Réduction", pourcentage: "Pourcentage", montant: "Montant", sujet: "Objet", message: "Message", email: "E-mail",
  telephone: "Téléphone", zones: "Zones", frais: "Frais", paysLivres: "Pays livrés", dateFin: "Fin", dateDebut: "Début",
};
const etiquette = (k: string) => LIBELLES[k] ?? (k.replace(/_/g, " ").replace(/([a-zà-ÿ])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const court = (t: string, n = 90) => (t.length > n ? t.slice(0, n).trimEnd() + "…" : t);
const texteSeul = (t: string) => t.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
// Un élément d'une liste d'objets : son nom, libellé ou titre ; sinon rien de technique.
const nomElement = (o: any) => (o && typeof o === "object" ? o.nom ?? o.label ?? o.libelle ?? o.titre ?? o.texte ?? o.name ?? null : o);

function valeurLisible(v: unknown): string {
  if (typeof v === "boolean") return v ? "oui" : "non";
  if (typeof v === "number") return v.toLocaleString("fr-FR");
  if (typeof v === "string") return /^https?:\/\//.test(v) ? "1 lien" : court(texteSeul(v));
  if (Array.isArray(v)) {
    if (!v.length) return "aucun";
    const noms = v.map(nomElement).filter((x) => typeof x === "string" || typeof x === "number").map(String);
    if (noms.length === v.length && !noms.some((x) => /^https?:\/\//.test(x))) return court(noms.slice(0, 4).join(", ") + (v.length > 4 ? ` et ${v.length - 4} autre(s)` : ""));
    return `${v.length} élément${v.length > 1 ? "s" : ""}`;
  }
  if (v && typeof v === "object") {
    const n = nomElement(v);
    return typeof n === "string" ? court(n) : "modifié";
  }
  return "";
}

/** Détails d'une action en langage courant : « Prix : 15 000 », jamais de JSON ni d'identifiant. */
export function resumerArgs(args: Record<string, any>): string {
  return Object.entries(args ?? {})
    .filter(([k, v]) => v !== undefined && v !== null && v !== "" && !/(^id$|Id$|_id$|token|secret)/i.test(k))
    .slice(0, 6)
    .map(([k, v]) => `${etiquette(k)} : ${valeurLisible(v)}`)
    .filter((l) => !l.endsWith(": "))
    .join("\n");
}

function semaine() {
  return Math.floor(Date.now() / (7 * 86_400_000));
}

/** Enregistre l'action en attente et renvoie au modèle la consigne à suivre. */
export async function demanderConfirmation(tenantId: string, outil: string, args: Record<string, any>, agent?: string, interactif = false, origine?: string, ia?: { connexionId: string; actionId: string }) {
  const libelle = SENSIBLES[outil] ?? (outil === "modifier_produit" || outil === "enrichir_produit" ? "Modifier un produit" : outil.replace(/_/g, " "));
  const details = resumerArgs(await lisibles(tenantId, args));
  // Agent autonome (cron horaire) : la même action n'est proposée qu'une fois par semaine.
  // En conversation (interactif), chaque demande compte : le marchand peut redemander après un refus.
  const cle = agent && !interactif
    ? `confirmation:${agent}:${semaine()}:${createHash("sha1").update(outil + JSON.stringify(args)).digest("hex")}`
    : `confirmation:${randomUUID()}`;
  // Même action déjà en attente (le marchand a répondu « oui » dans la conversation) : pas de seconde demande.
  const enAttente = await prisma.axiaProposition.findFirst({
    where: { tenantId, type: "confirmation", statut: { in: ["nouveau", "vu"] }, action: { path: ["outil"], equals: outil }, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    select: { action: true },
    orderBy: { createdAt: "desc" },
  }).catch(() => null);
  if (enAttente && JSON.stringify((enAttente.action as any)?.args ?? {}) === JSON.stringify(args ?? {})) {
    return {
      succes: true,
      resultat: `DÉJÀ EN ATTENTE : « ${libelle} » attend toujours l'accord du marchand. Ne crée pas de nouvelle demande ; dis-lui simplement de cliquer sur « Autoriser », juste sous ta réponse.`,
    };
  }
  await prisma.axiaProposition.createMany({
    skipDuplicates: true,
    data: {
      tenantId,
      type: "confirmation",
      cle,
      // `origine` : IA externe qui demande (« Claude »…), voir lib/controle-ia.
      message: (origine ? `${origine} · ` : "") + (details ? `${libelle}\n${details}` : libelle),
      // `ia` : demande d'une IA externe, exécutée à l'accord par lib/controle-ia (executerAccordIA).
      action: { outil, args, ...(agent && { agent }), ...(ia && { ia }) },
    },
  });
  return {
    succes: true,
    resultat: `EN ATTENTE DE CONFIRMATION : « ${libelle} » n'est PAS encore fait. Le marchand doit l'autoriser avec le bouton « Autoriser » qui s'affiche juste sous ta réponse. Dis-lui en une phrase ce que tu t'apprêtes à faire et que tu attends son feu vert ; ne dis jamais que c'est fait.`,
  };
}
