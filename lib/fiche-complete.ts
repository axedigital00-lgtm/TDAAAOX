// Fiche produit complète, composée d'office (création de boutique, nouveau produit, « Régénérer »).
// 1. Stella demande AVANT au marchand ce qui ne se devine pas (composition, résultats, garantie,
//    délais…) : ses réponses arrivent ici en `infos` et sont gardées sur la fiche (infosFiche).
// 2. Un modèle de langue rédige chaque bloc de la famille du produit (lib/fiche-produit.ts,
//    MODELE_PAGE_LONGUE) à partir de ces seules données : un bloc sans donnée reste vide, donc
//    masqué sur la vitrine (jamais d'avis, de garantie, de délai ou de chiffre inventés).
// 3. Images : les photos du marchand d'abord, une par emplacement ; puis au plus 3 images IA,
//    mises en file (VisuelIa, cle « fiche:<produit>:<bloc>:<n> ») et posées à leur arrivée.
// Le travail passe par la file VisuelIa (type « fiche-texte ») : tâche de 5 minutes, inscription,
// Stella et Constructeur la déclenchent, rien ne bloque le marchand.
import { prisma } from "@/lib/prisma";
import { completionAuto } from "@/lib/llm-client";
import { appliquerActionFiche, blocsDeLaFamille, ficheDuProduit, plein, FAMILLES_FICHE, type FamilleFiche } from "@/lib/fiche-produit";
import { lireReglagesPaiement, moyensPhysique, operateursEnLigne } from "@/lib/paiement-pays";
import { TYPES_NUMERIQUES } from "@/lib/pricing";
import type { ThemeProductPageConfig } from "@/lib/theme-config";

/** Réponses du marchand (formulaire de Stella), par sujet. Clés libres, texte court. */
export type InfosFiche = Record<string, string>;
export const IMAGES_IA_MAX = 4;

type Element = Record<string, any>;
type Emplacement = { bloc: string; index: number | null; illustration: string; format: "carre" | "large" };

// ─── Partie pure (tests/fiche-complete.test.ts) ─────────────────────────────

const txt = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, n) : "");
const liste = (v: unknown, n: number): Element[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, n) : []);

/** Contenus rédigés → contenus de page_longue, nettoyés et bornés (le modèle de langue n'est pas digne de confiance). */
export function nettoyerBlocs(brut: Record<string, any>, famille: FamilleFiche): Record<string, Record<string, any>> {
  const permis = new Set(blocsDeLaFamille(famille).map((b) => b.cle));
  const sortie: Record<string, Record<string, any>> = {};
  const titre = (b: Element) => (txt(b?.titre, 80) ? { titre: txt(b.titre, 80) } : {});
  for (const [cle, b] of Object.entries(brut ?? {})) {
    if (!permis.has(cle) || !b || typeof b !== "object") continue;
    switch (cle) {
      case "pointsForts": case "garantie":
        sortie[cle] = { ...titre(b), items: liste(b.items, 4).map((x) => ({ icone: txt(x.icone, 4) || "✓", titre: txt(x.titre, 60), texte: txt(x.texte, 220) })).filter((x) => x.titre || x.texte) };
        break;
      case "probleme": case "cible": case "apprendre":
        sortie[cle] = { ...titre(b), items: liste(b.items, 4).map((x) => ({ image: "", titre: txt(x.titre, 60), texte: txt(x.texte, 260), lienTexte: "", lien: "", illustration: txt(x.illustration, 300) })).filter((x) => x.titre || x.texte) };
        break;
      case "mecanisme": case "formule": case "matiere":
        sortie[cle] = { ...titre(b), texte: txt(b.texte, 900), image: "", illustration: txt(b.illustration, 300) };
        break;
      case "chronologie":
        sortie[cle] = { ...titre(b), items: liste(b.items, 4).map((x) => ({ image: "", titre: txt(x.titre, 60), texte: txt(x.texte, 300), ctaTexte: "", ctaLien: "", illustration: txt(x.illustration, 300) })).filter((x) => x.titre || x.texte) };
        break;
      case "caracteristiques":
        sortie[cle] = { ...titre(b), rows: liste(b.rows, 12).map((x) => ({ cle: txt(x.cle, 50), valeur: txt(x.valeur, 120) })).filter((x) => x.cle && x.valeur) };
        break;
      case "programme":
        sortie[cle] = { ...titre(b), items: liste(b.items, 12).map((x) => ({ titre: txt(x.titre, 80), contenu: txt(x.contenu, 600), image: "" })).filter((x) => x.titre && x.contenu) };
        break;
      case "modeEmploi":
        sortie[cle] = { ...titre(b), steps: liste(b.steps, 5).map((x, i) => ({ num: String(i + 1).padStart(2, "0"), titre: txt(x.titre, 60), texte: txt(x.texte, 260), image: "", illustration: txt(x.illustration, 300) })).filter((x) => x.titre || x.texte) };
        break;
      case "comparatif": {
        const headers = (Array.isArray(b.headers) ? b.headers : []).slice(0, 3).map((h: unknown) => txt(h, 40));
        const rows = liste(b.rows, 6).map((x) => ({ cells: (Array.isArray(x.cells) ? x.cells : []).slice(0, 3).map((c: unknown) => txt(c, 80)) })).filter((x) => x.cells.length === 3 && x.cells[0]);
        if (headers.length === 3 && rows.length) sortie[cle] = { ...titre(b), headers, rows, images: ["", "", ""] };
        break;
      }
      case "guideTailles": {
        const headers = (Array.isArray(b.headers) ? b.headers : []).slice(0, 6).map((h: unknown) => txt(h, 30)).filter(Boolean);
        const rows = liste(b.rows, 12).map((x) => ({ cells: (Array.isArray(x.cells) ? x.cells : []).slice(0, headers.length).map((c: unknown) => txt(c, 30)) })).filter((x) => x.cells.some(Boolean));
        if (headers.length >= 2 && rows.length) sortie[cle] = { ...titre(b), headers, rows };
        break;
      }
      case "faq":
        sortie[cle] = { ...titre(b), items: liste(b.items, 6).map((x) => ({ question: txt(x.question, 160), reponse: txt(x.reponse, 500) })).filter((x) => x.question && x.reponse) };
        break;
      case "rappel":
        if (txt(b.texte, 300)) sortie[cle] = { ...titre(b), texte: txt(b.texte, 300) };
        break;
    }
  }
  return sortie;
}

/** Emplacements d'image, du plus important au moins important. */
export function emplacements(contenus: Record<string, Record<string, any>>): Emplacement[] {
  const e: Emplacement[] = [];
  for (const bloc of ["mecanisme", "formule", "matiere"]) if (contenus[bloc]?.texte) e.push({ bloc, index: null, illustration: contenus[bloc].illustration ?? "", format: "large" });
  for (const bloc of ["probleme", "chronologie", "cible", "apprendre"])
    (contenus[bloc]?.items ?? []).forEach((x: Element, i: number) => e.push({ bloc, index: i, illustration: x.illustration ?? "", format: "carre" }));
  (contenus.modeEmploi?.steps ?? []).forEach((x: Element, i: number) => e.push({ bloc: "modeEmploi", index: i, illustration: x.illustration ?? "", format: "carre" }));
  return e;
}

/** Pose une image dans un emplacement (élément ou bloc). */
export function poserImage(contenus: Record<string, Record<string, any>>, em: Pick<Emplacement, "bloc" | "index">, url: string) {
  const b = contenus[em.bloc];
  if (!b) return;
  if (em.index === null) b.image = url;
  else (b.items ?? b.steps)?.[em.index] && ((b.items ?? b.steps)[em.index].image = url);
}

/**
 * Photos du marchand : chacune une seule fois (les secondaires d'abord, la principale est déjà en haut),
 * puis jusqu'à IMAGES_IA_MAX emplacements à générer, par bloc entier : jamais une carte nue à côté de cartes
 * illustrées. Les autres blocs restent en cartes texte.
 */
export function repartirImages(contenus: Record<string, Record<string, any>>, photos: string[], dejaPretes: Record<string, string> = {}) {
  const libres = [...photos.slice(1), ...photos.slice(0, 1)];
  const manquants: Emplacement[] = [];
  for (const em of emplacements(contenus)) {
    const pret = dejaPretes[`${em.bloc}:${em.index ?? "x"}`];
    if (libres.length) poserImage(contenus, em, libres.shift()!);
    else if (pret) poserImage(contenus, em, pret);
    else manquants.push(em);
  }
  const aGenerer: Emplacement[] = [];
  for (const bloc of new Set(manquants.map((em) => em.bloc))) {
    const duBloc = manquants.filter((em) => em.bloc === bloc);
    if (aGenerer.length + duBloc.length <= IMAGES_IA_MAX) aGenerer.push(...duBloc);
  }
  return aGenerer;
}

export const cleImage = (produitId: string, em: Pick<Emplacement, "bloc" | "index">) => `fiche:${produitId}:${em.bloc}:${em.index ?? "x"}`;
/**
 * Adresse stable posée tout de suite dans la fiche (app/api/visuels-ia/[tenantId]/[cle]) : fond pendant
 * la génération, puis l'image. Une sauvegarde du Constructeur entre-temps ne peut donc rien effacer.
 */
export const adresseImageFiche = (tenantId: string, cle: string) => `/api/visuels-ia/${tenantId}/${cle.replace(/:/g, ".")}`;
export const cleDepuisAdresse = (segment: string) => (/^fiche\.[^.]+\.[a-zA-Z]+\.(x|\d+)$/.test(segment) ? segment.replace(/\./g, ":") : null);
export function lireCleImage(cle: string): { produitId: string; bloc: string; index: number | null } | null {
  const m = cle.match(/^fiche:([^:]+):([a-zA-Z]+):(x|\d+)$/);
  return m ? { produitId: m[1], bloc: m[2], index: m[3] === "x" ? null : Number(m[3]) } : null;
}

/** Badges sous le bouton : les vrais moyens de paiement de la boutique, puis délais / garantie donnés par le marchand. */
export function badgesReassurance(p: { numerique: boolean; parametresPaiement: unknown; pays?: string | null; reassurance?: string[] }) {
  const badges: { icone: string; texte: string }[] = [];
  const ops = operateursEnLigne(p.pays);
  if (p.numerique) {
    badges.push({ icone: "⚡", texte: "Accès immédiat après paiement" });
    if (ops.length) badges.push({ icone: "📱", texte: `Paiement ${ops.join(" / ")}` });
    badges.push({ icone: "💻", texte: "Sur téléphone et ordinateur" });
  } else {
    const m = moyensPhysique(lireReglagesPaiement(p.parametresPaiement), { paysBoutique: p.pays, paysClient: p.pays });
    if (m.livraison || m.whatsapp) badges.push({ icone: "💵", texte: "Paiement à la livraison" });
    if (m.enLigne) badges.push({ icone: "📱", texte: `Paiement ${ops.join(" / ")}` });
  }
  const garantie = /retour|rembours|garanti|[ée]chang|ab[iî]m/i;
  // Numérique : rien à livrer, seule une garantie donnée par le marchand s'ajoute.
  for (const r of (p.reassurance ?? []).map((x) => txt(x, 40)).filter((r) => r && (!p.numerique || garantie.test(r))).slice(0, 2)) badges.push({ icone: garantie.test(r) ? "🛡️" : "🚚", texte: r });
  if (badges.length < 2) badges.push({ icone: "🔒", texte: "Commande sécurisée" });
  return badges.slice(0, 4);
}

const REMPLACEES = new Set(["features", "ingredients", "guarantee", "faq", "howto", "comparison", "specs", "richtext", "imageTexte", "multiligne", "multicolonne", "reductible"]);

/** Applique une composition à la fiche d'un produit. Pur : renvoie la nouvelle fiche. */
export function appliquerComposition(pp: ThemeProductPageConfig | null | undefined, c: {
  famille: FamilleFiche; contenus: Record<string, Record<string, any>>; accroche?: string; benefices?: string[];
  badges: { icone: string; texte: string }[]; infos?: InfosFiche;
}): ThemeProductPageConfig & { infosFiche?: InfosFiche } {
  // Les champs « illustration » servent à la génération, pas à l'affichage.
  const contenus = JSON.parse(JSON.stringify(c.contenus), (k, v) => (k === "illustration" ? undefined : v));
  let fiche = appliquerActionFiche(pp, { action: "page_longue", famille: c.famille, contenus }).pp;
  // La fiche complète remplace les sections de contenu d'avant (souvent celles du thème, avec des affirmations
  // génériques : « cliniquement testé », « certifié ISO »…). Restent : sections de base, médias, avis et offres.
  fiche = { ...fiche, sections: fiche.sections?.filter((s) => s.config?.modele || !REMPLACEES.has(s.type)) };
  // Guide des tailles : jamais le tableau générique d'office, seulement des mesures données par le marchand.
  const guide = fiche.sections?.find((s) => s.config?.modele === "guideTailles");
  if (guide && !contenus.guideTailles) fiche = appliquerActionFiche(fiche, { action: "masquer", section: guide.id }).pp;
  const benefices = (c.benefices ?? []).map((b) => txt(b, 120)).filter(Boolean).slice(0, 3);
  const presente = (type: string) => !!fiche.sections?.some((s) => s.type === type);
  if (presente("info")) fiche = appliquerActionFiche(fiche, { action: "configurer", section: "info", config: { accroche: txt(c.accroche, 220), benefices } }).pp;
  if (presente("trust") && c.badges.length) fiche = appliquerActionFiche(fiche, { action: "configurer", section: "trust", config: { items: c.badges } }).pp;
  return { ...fiche, ...(c.infos && Object.keys(c.infos).length ? { infosFiche: c.infos } : {}) };
}

/** Premier objet JSON complet de la réponse (le modèle ajoute parfois du texte ou un second objet après). */
export function lireJson(texte: string): Record<string, any> {
  const debut = texte.indexOf("{");
  if (debut < 0) throw new Error("Réponse du modèle illisible");
  let profondeur = 0, chaine = false, echap = false;
  for (let i = debut; i < texte.length; i++) {
    const c = texte[i];
    if (chaine) { if (echap) echap = false; else if (c === "\\") echap = true; else if (c === '"') chaine = false; continue; }
    if (c === '"') chaine = true;
    else if (c === "{") profondeur++;
    else if (c === "}" && --profondeur === 0) return JSON.parse(texte.slice(debut, i + 1));
  }
  throw new Error("Réponse du modèle incomplète");
}

// ─── Rédaction et enregistrement ────────────────────────────────────────────

function consigneRedaction(famille: FamilleFiche | null) {
  const blocs = famille ? blocsDeLaFamille(famille) : null;
  return `Tu rédiges la fiche produit complète d'une boutique en ligne africaine (français simple, ton chaleureux et vendeur, tutoiement interdit : vouvoie le client).
Tu reçois le produit, la boutique et les RÉPONSES DU MARCHAND. Règle absolue : aucun fait inventé. Composition, ingrédients, matière, caractéristiques techniques, résultats et délais, garantie, retours, délais de livraison, chiffres, pourcentages, études, labels, avis : UNIQUEMENT s'ils figurent dans les données reçues. Sinon, n'écris PAS le bloc (omets-le du JSON). Aucune promesse médicale (« guérit », « soigne »).
Tu DOIS en revanche écrire, à partir de ce que le produit est manifestement (nom, description, catégorie, réponses) : les points forts, le problème résolu, à qui il s'adresse, « comment ça marche » (ce que fait le produit et pourquoi, d'après sa composition ou sa description), le comparatif qualitatif avec un produit ordinaire, la FAQ et le rappel. Aucun de ces blocs ne doit manquer.
Pas de remplissage : chaque élément apporte une information utile (pas d'étape « préparez un verre d'eau » pour gonfler une liste). Les titres s'adressent au client (« Pourquoi vous allez l'adorer », jamais « votre produit »).
${famille ? `Famille : ${famille}.` : `Choisis "famille" parmi : ${FAMILLES_FICHE.join(", ")} (beaute_sante = cosmétiques, soins, santé, bien-être ; numerique = ebook, formation, fichier).`}
Blocs possibles${blocs ? ` pour cette famille : ${blocs.map((b) => b.cle).join(", ")}` : " (selon la famille)"}.
Réponds uniquement en JSON :
{"famille": "...",
 "accroche": "1 phrase qui donne envie (max 200 caractères)",
 "description": "présentation du produit en 2 ou 3 paragraphes (80 à 140 mots) séparés par une ligne vide : ce que c'est, à quoi il sert, pourquoi le choisir ; texte simple, sans titre ni émoji",
 "benefices": ["3 bénéfices clés, 8 mots max chacun"],
 "reassurance": ["0 à 2 badges très courts tirés des réponses du marchand, ex. « Livré en 24 h à Douala », « Retour sous 7 jours »"],
 "blocs": {
  "pointsForts": {"titre": "...", "items": [{"icone": "un émoji", "titre": "...", "texte": "..."}]} (3 items),
  "probleme": {"titre": "...", "items": [{"titre": "...", "texte": "...", "illustration": "scène à photographier, en anglais"}]} (3 items : le problème vécu par le client),
  "cible": {"titre": "Pour qui ?", "items": [ même forme ]} (3 profils),
  "apprendre": {"titre": "...", "items": [ même forme ]} (numérique : 3 ou 4 acquis),
  "mecanisme": {"titre": "...", "texte": "2 à 4 phrases, puces « - » permises", "illustration": "..."},
  "chronologie": {"titre": "...", "items": [{"titre": "Jour 1", "texte": "...", "illustration": "..."}]} (seulement si le marchand a décrit les résultats),
  "formule" ou "matiere": {"titre": "...", "texte": "...", "illustration": "..."} (seulement avec la composition / matière donnée),
  "caracteristiques": {"rows": [{"cle": "...", "valeur": "..."}]} (seulement des valeurs données),
  "programme": {"items": [{"titre": "Module 1 : ...", "contenu": "..."}]} (numérique, seulement le plan donné),
  "modeEmploi": {"steps": [{"titre": "...", "texte": "...", "illustration": "..."}]} (2 ou 3 vraies étapes ; avec le mode d'emploi du marchand s'il est donné),
  "comparatif": {"headers": ["", "<nom court du produit>", "Produits ordinaires"], "rows": [{"cells": ["critère", "✓ ...", "✗ ..."]}]} (3 à 5 lignes, qualitatif, sans chiffre inventé),
  "guideTailles": {"headers": [...], "rows": [{"cells": [...]}]} (seulement avec les mesures données),
  "garantie": {"items": [{"icone": "🛡️", "titre": "...", "texte": "..."}]} (seulement avec la garantie / les retours donnés),
  "faq": {"items": [{"question": "...", "reponse": "..."}]} (5 questions que les clients posent vraiment ; réponses prudentes, sans fait inventé),
  "rappel": {"titre": "...", "texte": "1 phrase qui pousse à commander maintenant, sans fausse urgence"}
 }}
Les "illustration" décrivent une photo réaliste liée au produit (personnes africaines si des personnes apparaissent), sans texte ni logo.`;
}

/** Réponse du marchand → bloc factuel qu'elle permet d'écrire (le modèle de langue a tendance à en oublier). */
const BLOCS_DES_REPONSES: Record<string, string[]> = {
  composition: ["formule", "matiere", "caracteristiques"], caracteristiques: ["caracteristiques"], resultats: ["chronologie"],
  garantie: ["garantie"], tailles: ["guideTailles"], programme: ["programme"], modeEmploi: ["modeEmploi"],
};
export function blocsAttendus(infos: InfosFiche, famille: FamilleFiche | null): string[] {
  const permis = famille ? new Set(blocsDeLaFamille(famille).map((b) => b.cle)) : null;
  const blocs = Object.keys(infos).flatMap((k) => BLOCS_DES_REPONSES[k] ?? []);
  return [...new Set(blocs)].filter((b) => !permis || permis.has(b));
}

/** Rédige et enregistre la fiche complète d'un produit. Renvoie un résumé (blocs remplis / à compléter). */
export async function composerFicheComplete(tenantId: string, produitId: string, infosDonnees?: InfosFiche): Promise<string> {
  const [produit, tenant] = await Promise.all([
    prisma.produit.findFirst({ where: { id: produitId, tenantId }, select: { id: true, nom: true, description: true, type: true, categorie: true, images: true, prix: true, prixCompare: true, tags: true, faq: true, variantes: { select: { nom: true, valeur: true } } } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { nomBoutique: true, categorie: true, pays: true, devise: true, themeConfig: true, parametresPaiement: true } }),
  ]);
  if (!produit || !tenant) throw new Error("Produit ou boutique introuvable");
  const config = (tenant.themeConfig ?? {}) as Record<string, any>;
  const avant = ficheDuProduit(config, produit.id) as (ThemeProductPageConfig & { infosFiche?: InfosFiche }) | undefined;
  // Réponses déjà données : gardées d'une composition à l'autre (« Régénérer » ne redemande rien).
  const infos: InfosFiche = { ...(config.productPagesParProduit?.[produit.id]?.infosFiche ?? {}), ...(infosDonnees ?? {}) };
  const numerique = TYPES_NUMERIQUES.has(produit.type);
  const familleImposee: FamilleFiche | null = numerique ? "numerique" : null;
  const faqProduit = Array.isArray(produit.faq) ? (produit.faq as { question: string; reponse: string }[]) : [];

  const donnees = [
    `Produit : ${produit.nom} (${numerique ? "numérique" : "physique"}${produit.categorie ? `, catégorie ${produit.categorie}` : ""})`,
    `Prix : ${produit.prix} ${tenant.devise}${produit.prixCompare ? ` (au lieu de ${produit.prixCompare})` : ""}`,
    produit.description && `Description du marchand : ${produit.description.slice(0, 2000)}`,
    produit.variantes.length && `Variantes : ${[...new Set(produit.variantes.map((v) => `${v.nom} ${v.valeur}`))].join(", ")}`,
    produit.tags.length && `Mots-clés : ${produit.tags.join(", ")}`,
    faqProduit.length && `FAQ déjà écrite par le marchand : ${faqProduit.map((q) => `${q.question} → ${q.reponse}`).join(" | ")}`,
    `Boutique : ${tenant.nomBoutique} (${tenant.categorie}, pays ${tenant.pays})`,
    Object.keys(infos).length ? `RÉPONSES DU MARCHAND :\n${Object.entries(infos).map(([k, v]) => `- ${k} : ${v}`).join("\n")}` : "RÉPONSES DU MARCHAND : aucune (n'écris donc aucun bloc factuel).",
    blocsAttendus(infos, familleImposee).length && `Blocs OBLIGATOIRES grâce à ces réponses : ${blocsAttendus(infos, familleImposee).join(", ")}.`,
  ].filter(Boolean).join("\n");

  const { text } = await completionAuto([
    { role: "system", content: consigneRedaction(familleImposee) },
    { role: "user", content: donnees },
  ], 6000, true);
  const r = lireJson(text);
  const famille: FamilleFiche = familleImposee ?? (FAMILLES_FICHE.includes(r.famille) ? r.famille : "autre");
  const contenus = nettoyerBlocs(r.blocs ?? {}, famille);
  // FAQ écrite par le marchand : prioritaire, et plus affichée en double en bas de page.
  if (faqProduit.length) contenus.faq = { items: faqProduit.slice(0, 8) };

  // Images déjà générées lors d'une composition précédente : réutilisées (quota ménagé).
  const pretes = await prisma.visuelIa.findMany({ where: { tenantId, type: "fiche", cle: { startsWith: `fiche:${produit.id}:` }, statut: "pret", url: { not: null } }, select: { cle: true, url: true } });
  const dejaPretes = Object.fromEntries(pretes.map((v) => [v.cle.split(":").slice(2).join(":"), v.url!]));
  const aGenerer = repartirImages(contenus, produit.images, dejaPretes);
  for (const em of aGenerer) poserImage(contenus, em, adresseImageFiche(tenantId, cleImage(produit.id, em)));

  const badges = badgesReassurance({ numerique, parametresPaiement: tenant.parametresPaiement, pays: tenant.pays, reassurance: Array.isArray(r.reassurance) ? r.reassurance : [] });
  const fiche = appliquerComposition(avant, { famille, contenus, accroche: r.accroche, benefices: Array.isArray(r.benefices) ? r.benefices : [], badges, infos });

  // Relu juste avant d'écrire : le marchand a pu enregistrer autre chose pendant la rédaction.
  const actuel = ((await prisma.tenant.findUnique({ where: { id: tenantId }, select: { themeConfig: true } }))?.themeConfig ?? {}) as Record<string, any>;
  await prisma.tenant.update({ where: { id: tenantId }, data: { themeConfig: { ...actuel, productPagesParProduit: { ...actuel.productPagesParProduit, [produit.id]: fiche } } } });

  // Description d'une seule phrase (saisie vite ou proposée à l'inscription) : complétée à la suite, jamais remplacée.
  const suite = typeof r.description === "string" ? r.description.trim().slice(0, 2000) : "";
  const courte = produit.description?.trim() ?? "";
  if (courte.length < 160 && suite.length > 160) await prisma.produit.update({ where: { id: produit.id }, data: { description: courte ? `${courte}\n\n${suite}` : suite } });

  if (aGenerer.length) {
    await prisma.visuelIa.deleteMany({ where: { tenantId, type: "fiche", cle: { in: aGenerer.map((em) => cleImage(produit.id, em)) }, statut: { not: "pret" } } });
    await prisma.visuelIa.createMany({
      skipDuplicates: true,
      data: aGenerer.map((em) => {
        const sujet = em.illustration || `${produit.nom}${produit.categorie ? `, ${produit.categorie}` : ""}`;
        return {
          tenantId, cle: cleImage(produit.id, em), type: "fiche", sujet, priorite: 1,
          ...(em.format === "large" ? { largeur: 1344, hauteur: 768 } : { largeur: 1024, hauteur: 1024 }),
          consigne: `Photorealistic e-commerce lifestyle photo: ${sujet}. Product: ${produit.nom}. Natural light, sharp, warm colours. Any people shown are African. No text, no logo, no watermark.`,
        };
      }),
    });
  }

  const remplis = Object.keys(contenus);
  const aCompleter = blocsDeLaFamille(famille).filter((b) => !remplis.includes(b.cle) && !["guideTailles"].includes(b.cle)).map((b) => b.titre);
  return `Fiche complète de « ${produit.nom} » (${famille}) : ${remplis.length} blocs rédigés${aGenerer.length ? `, ${aGenerer.length} image(s) en cours de création` : ""}.${aCompleter.length ? ` Masqués faute de données (à compléter si le marchand les donne) : ${aCompleter.join(", ")}.` : ""}`;
}

/** Met la composition en file (traitée par traiterVisuels). Les réponses du marchand voyagent avec. */
export async function demanderFicheComplete(tenantId: string, produitId: string, infos?: InfosFiche) {
  const neuf = { priorite: 0, statut: "attente", essais: 0, prochainEssaiAt: new Date(), verrouAt: null, erreur: null, consigne: JSON.stringify(infos ?? {}) };
  await prisma.visuelIa.upsert({
    where: { tenantId_cle: { tenantId, cle: `fiche:${produitId}` } },
    create: { tenantId, cle: `fiche:${produitId}`, type: "fiche-texte", ...neuf }, // priorité 0 : rédigée avant les images en file
    update: neuf,
  });
}

/**
 * Image de fiche prête (ou abandonnée : url vide) : remplace l'adresse d'attente, ou l'ancienne image IA
 * (« Refaire »). Une image mise par le marchand n'est jamais touchée.
 */
export async function poserImageFiche(tenantId: string, cle: string, url: string, ancienne?: string | null) {
  const c = lireCleImage(cle);
  if (!c) return;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { themeConfig: true } });
  const config = (tenant?.themeConfig ?? {}) as Record<string, any>;
  const pp = config.productPagesParProduit?.[c.produitId];
  const sec = pp?.sections?.find((s: any) => s.config?.modele === c.bloc);
  if (!sec) return;
  const cible = c.index === null ? sec.config : (sec.config.items ?? sec.config.steps)?.[c.index];
  const remplacable = !plein(cible?.image) || cible.image === ancienne || cible.image === adresseImageFiche(tenantId, cle);
  if (!cible || !remplacable || cible.image === url) return;
  cible.image = url;
  await prisma.tenant.update({ where: { id: tenantId }, data: { themeConfig: config } });
}
