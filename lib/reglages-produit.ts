// Bouton d'achat et informations demandées à la commande, adaptés à chaque produit.
// Stella reconnaît le produit et PROPOSE (app/api/produits/[id]/proposition) ; rien n'est
// enregistré sans l'accord du marchand. Pur (sans import serveur) : testé dans tests/reglages-produit.test.ts.
import { sansAccents } from "@/lib/utils";

export type ChampCommande = { label: string; type: "texte" | "email" | "telephone" | "choix"; requis: boolean; options?: string[] };
export type Reglages = { bouton: string; champs: ChampCommande[]; raison: string };

const TYPES = ["texte", "email", "telephone", "choix"];
const txt = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Champs lus en base ou proposés par l'IA : libellés bornés, un « choix » a au moins 2 options, 5 champs au plus. */
export function nettoyerChamps(brut: unknown, max = 5): ChampCommande[] {
  const vus = new Set<string>();
  return (Array.isArray(brut) ? brut : []).flatMap((c: any): ChampCommande[] => {
    const label = txt(c?.label, 80);
    if (!label || vus.has(label.toLowerCase())) return [];
    const options = [...new Set((Array.isArray(c?.options) ? c.options : []).map((o: unknown) => txt(o, 40)).filter(Boolean))].slice(0, 20) as string[];
    const type = TYPES.includes(c?.type) ? c.type : "texte";
    if (type === "choix" && options.length < 2) return [];
    vus.add(label.toLowerCase());
    return [{ label, type, requis: !!c?.requis, ...(type === "choix" && { options }) }];
  }).slice(0, max);
}

/** Réponses du client aux champs du produit, contrôlées par le serveur : `note` enregistrée sur la commande, ou `erreur`. */
export function noterReponses(champsProduit: unknown, reponses: unknown): { note: string | null; erreur?: string } {
  const r = (reponses && typeof reponses === "object" ? reponses : {}) as Record<string, unknown>;
  const lignes: string[] = [];
  for (const c of nettoyerChamps(champsProduit, 20)) {
    const v = txt(r[c.label], 300);
    if (!v) { if (c.requis) return { note: null, erreur: `Renseignez « ${c.label} »` }; continue; }
    if (c.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { note: null, erreur: `« ${c.label} » : e-mail invalide` };
    if (c.type === "telephone" && v.replace(/\D/g, "").length < 6) return { note: null, erreur: `« ${c.label} » : numéro invalide` };
    if (c.type === "choix" && !c.options!.includes(v)) return { note: null, erreur: `« ${c.label} » : choix invalide` };
    lignes.push(`${c.label} : ${v}`);
  }
  return { note: lignes.length ? lignes.join("\n") : null };
}

type Produit = { nom: string; type: string; categorie?: string | null; tags?: string[]; variantes?: { nom: string }[] };
const texte = (label: string, requis = false): ChampCommande => ({ label, type: "texte", requis });
const choix = (label: string, options: string[], requis = false): ChampCommande => ({ label, type: "choix", requis, options });

const WHATSAPP: ChampCommande = { label: "Votre numéro WhatsApp", type: "telephone", requis: true };
const NIVEAU = choix("Votre niveau", ["Débutant", "Intermédiaire", "Avancé"]);

// Première règle reconnue gagne. Le type numérique (formation, licence…) passe avant les mots du nom.
const PAR_TYPE: Record<string, Reglages> = {
  formation: { bouton: "Je m'inscris", champs: [NIVEAU], raison: "C'est une formation : le client s'inscrit, et son niveau vous aide à l'accompagner." },
  bootcamp: { bouton: "Je réserve ma place", champs: [WHATSAPP, NIVEAU], raison: "C'est un bootcamp : le numéro WhatsApp sert à ajouter le client au groupe." },
  parcours: { bouton: "Commencer le parcours", champs: [NIVEAU], raison: "C'est un parcours de formations." },
  licence: { bouton: "Obtenir ma licence", champs: [choix("Votre appareil", ["Windows", "Mac", "Android", "iPhone"])], raison: "C'est une licence : l'appareil du client évite les problèmes d'installation." },
  service: { bouton: "Réserver ma séance", champs: [WHATSAPP, texte("Votre objectif en une phrase")], raison: "C'est un service : il faut pouvoir joindre le client et connaître son besoin." },
  abonnement: { bouton: "Je m'abonne", champs: [], raison: "C'est un abonnement : un bouton clair suffit." },
  evenement: { bouton: "Réserver ma place", champs: [WHATSAPP], raison: "C'est un événement : le numéro WhatsApp sert à envoyer les rappels." },
  bundle: { bouton: "Obtenir le pack", champs: [], raison: "C'est un pack : tout part en une fois, rien de plus à demander." },
};
/** Bouton d'achat par défaut d'un type numérique, quand le marchand n'en a pas choisi. */
export const boutonDuType = (type: string): string | undefined => PAR_TYPE[type]?.bouton;
const NUMERIQUE: [RegExp, Reglages][] = [
  [/\b(formation|masterclass|cours|coaching)\b/, PAR_TYPE.formation],
  [/\b(e-?books?|livres?|guides?|pdf|roman|manuel)\b/, { bouton: "Télécharger l'ebook", champs: [], raison: "C'est un livre numérique : le client le reçoit par e-mail, rien de plus à demander." }],
  [/\b(templates?|modeles?|maquettes?|canva|notion|excel|presets?)\b/, { bouton: "Obtenir le modèle", champs: [], raison: "C'est un modèle prêt à utiliser : l'achat doit rester immédiat." }],
  [/\b(musique|audio|beats?|podcast|mp3)\b/, { bouton: "Télécharger l'audio", champs: [], raison: "C'est un fichier audio : l'achat doit rester immédiat." }],
  [/\b(logiciels?|applications?|scripts?|plugins?)\b/, PAR_TYPE.licence],
];
const PHYSIQUE: [RegExp, Reglages][] = [
  [/\b(gateaux?|patisserie|cakes?|cupcakes?)\b/, { bouton: "Commander mon gâteau", champs: [texte("Date souhaitée", true), texte("Texte à écrire sur le gâteau")], raison: "C'est un gâteau : la date et le texte à écrire évitent un appel au client." }],
  [/(personnalis|\bgrav(e|ure)|\bbrod(e|erie)|\bflocage|\bimprim)/, { bouton: "Personnaliser et commander", champs: [texte("Texte ou prénom à inscrire", true)], raison: "C'est un article personnalisé : il faut le texte à inscrire." }],
  [/\b(sur[ -]mesure|couture|tailleur)\b/, { bouton: "Commander sur mesure", champs: [texte("Vos mesures (poitrine, taille, hanches)", true), WHATSAPP], raison: "C'est du sur-mesure : il faut les mesures et un moyen de joindre le client." }],
  [/\b(plats?|repas|menus?|pizzas?|burgers?|poulet|poisson|restaurant|restauration|traiteur|ndole|attieke|thieb\w*)\b/, { bouton: "Commander mon repas", champs: [choix("Piment", ["Sans piment", "Un peu", "Bien pimenté"]), texte("Allergies ou précisions")], raison: "C'est un repas : le piment et les allergies se demandent avant de cuisiner." }],
  [/\b(chaussures?|baskets?|sneakers?|sandales?|escarpins?|mocassins?)\b/, { bouton: "Commander ma paire", champs: [texte("Votre pointure", true)], raison: "Ce sont des chaussures : il faut la pointure." }],
  [/\b(robes?|pantalons?|chemises?|t-?shirts?|vestes?|jupes?|boubous?|pagnes?|abayas?|jeans?|pulls?|vetements?|ensembles?)\b/, { bouton: "Commander ma taille", champs: [choix("Votre taille", ["S", "M", "L", "XL", "XXL"], true)], raison: "C'est un vêtement : il faut la taille." }],
  [/\b(perruques?|meches?|tissages?|lace)\b/, { bouton: "Commander la mienne", champs: [texte("Longueur ou couleur souhaitée")], raison: "C'est un article de coiffure : la longueur et la couleur varient." }],
  [/\b(coques?|etuis?|vitres?|protections?)\b/, { bouton: "Commander la mienne", champs: [texte("Modèle de votre téléphone", true)], raison: "C'est un accessoire de téléphone : il faut le modèle exact." }],
  [/\b(canapes?|meubles?|lits?|armoires?|tables?|fauteuils?|matelas|refrigerateurs?|frigos?|congelateurs?)\b/, { bouton: "Commander et me faire livrer", champs: [texte("Étage et accès (escalier, ascenseur)")], raison: "C'est un article volumineux : l'accès compte pour la livraison." }],
  [/\b(cadeaux?|coffrets?|bouquets?|fleurs?)\b/, { bouton: "Offrir maintenant", champs: [texte("Message à joindre au cadeau")], raison: "C'est un cadeau : le client aime joindre un message." }],
];

const TAILLE = /taille|pointure|size/i;

/** Proposition par règles : utilisée telle quelle quand l'IA n'est pas disponible. */
export function proposerReglages(p: Produit, numerique: boolean): Reglages {
  const mots = sansAccents(`${p.nom} ${p.categorie ?? ""} ${(p.tags ?? []).join(" ")}`).toLowerCase();
  const trouve = PAR_TYPE[p.type] ?? (numerique ? NUMERIQUE : PHYSIQUE).find(([m]) => m.test(mots))?.[1]
    ?? (numerique
      ? { bouton: "Télécharger maintenant", champs: [], raison: "Le client reçoit son fichier par e-mail : l'achat doit rester immédiat." }
      : { bouton: "Commander maintenant", champs: [], raison: "Rien de particulier à demander : moins il y a de champs, plus on commande." });
  return filtrerReglages(trouve, p);
}

/** Ce que les variantes du produit demandent déjà (taille, pointure…) n'est pas redemandé à la commande. */
export function filtrerReglages(r: Reglages, p: Produit): Reglages {
  const variantes = p.variantes ?? [];
  const champs = r.champs.filter((c) => !variantes.some((v) => v.nom.toLowerCase() === c.label.toLowerCase() || (TAILLE.test(v.nom) && TAILLE.test(c.label) && !/mesures/i.test(c.label))));
  if (champs.length === r.champs.length) return r;
  return { ...r, champs, raison: "Vos variantes demandent déjà la taille : rien de plus à demander au client." };
}
