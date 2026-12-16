// File des images IA des boutiques (table VisuelIa) : préparation, génération, vérification, placement.
// Appelée à la création de la boutique, par la tâche de 5 minutes et par le tableau de bord ouvert.
import { prisma } from "@/lib/prisma";
import { persisterImageGeneree } from "@/lib/image-gen";
import { cloudflareConfigure, genererImageCloudflare, QuotaImages } from "@/lib/ia/cloudflare-images";
import { completionAuto, hasDeepSeek, hasGemini, questionSurImage } from "@/lib/llm-client";
import type { BlockNode } from "@/lib/theme-config";
import { composerFicheComplete, lireCleImage, poserImageFiche } from "@/lib/fiche-complete";
import { remplacerTextes, repriseAcceptable, resoudreAdresses, textesDuDesign, PREFIXE, type AnciensTextes } from "./design";
import { ESSAIS_MAX, VERROU_MS, affichage, consigneSimple, ficheDeBase, lireFiche, lireVerdict, prochainEssai, questionVerification, tacheProduit, tachesDeLaBoutique, type Fiche, type Tache } from "./regles";

export async function ficheBoutique(tenantId: string): Promise<Fiche | null> {
  const c = await prisma.contexteBoutique.findUnique({ where: { tenantId } });
  return c ? lireFiche(c.fiche) : null;
}

/** Enregistre ce que vend la boutique ; sans fiche de l'IA, part de ce que le marchand a écrit. */
export async function enregistrerFiche(tenantId: string, brut: unknown): Promise<Fiche> {
  let fiche = lireFiche(brut);
  if (!fiche.activite && !fiche.activiteEn) {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { categorie: true, description: true, produits: { select: { nom: true }, take: 3 } } });
    fiche = ficheDeBase({ categorie: t?.categorie, description: t?.description, produits: t?.produits.map((p) => p.nom) });
  }
  await prisma.contexteBoutique.upsert({ where: { tenantId }, create: { tenantId, fiche }, update: { fiche } });
  return fiche;
}

/** Boutique créée sans le parcours d'inscription : l'IA rédige sa fiche à partir de ce qui a été saisi. */
export async function preparerFicheEtVisuels(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { categorie: true, description: true, nomBoutique: true } });
  if (!t) return;
  try {
    const { text } = await completionAuto([
      { role: "system", content: `Décris ce que vend une boutique pour guider la création de ses images. Pars uniquement de ce qui est dit ; si c'est vague, reste neutre. Ni marque, ni texte écrit, ni promesse. Réponds uniquement en JSON : {"activite":"en français","activiteEn":"in English","ambiance":"in English","aEviter":"in English","banniere":"wide scene, in English","apropos":"scene, in English","univers":[3 ou 4 fois {"titre":"rayon en français, 14 caractères au plus","description":"image in English"}],"galerie":["in English","in English","in English"]}` },
      { role: "user", content: `Nom : ${t.nomBoutique}. Catégorie : ${t.categorie}. Description : ${t.description ?? "aucune"}.` },
    ], 2000, true);
    await enregistrerFiche(tenantId, JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "{}"));
  } catch { /* la fiche de base suffit */ }
  await preparerVisuels(tenantId);
  await traiterVisuels({ tenantId, dureeMs: 40_000 });
}

const enBase = (tenantId: string, t: Tache) => ({ tenantId, ...t });

/** Met en file les images manquantes de la boutique (sans toucher à celles déjà prévues) et ses textes. */
export async function preparerVisuels(tenantId: string) {
  const [fiche, t] = await Promise.all([
    ficheBoutique(tenantId),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { nomBoutique: true, pays: true, themeConfig: true, produits: { select: { id: true, nom: true, categorie: true, images: true }, orderBy: { createdAt: "asc" }, take: 5 } } }),
  ]);
  if (!fiche || !t) return;
  const taches = tachesDeLaBoutique(fiche, { tenantId, nom: t.nomBoutique, pays: nomPays(t.pays), produits: t.produits.filter((p) => !p.images.length) });
  // Boutique digitale : son thème n'a pas de décor, seules les images des produits servent.
  const digitale = (t.themeConfig as { modeBoutique?: string } | null)?.modeBoutique === "digital";
  await prisma.visuelIa.createMany({ data: taches.filter((x) => !digitale || x.type === "produit").map((x) => enBase(tenantId, x)), skipDuplicates: true });
  await demanderTextes(tenantId);
}

const nomPays = (code?: string | null) => { try { return code ? new Intl.DisplayNames(["en"], { type: "region" }).of(code) : null; } catch { return null; } };

/** (Re)met en file l'adaptation des textes du design en place — à chaque nouveau design. `anciens` : textes du design quitté, à reprendre. */
export async function demanderTextes(tenantId: string, anciens?: AnciensTextes) {
  const consigne = anciens ? JSON.stringify(anciens) : "";
  const neuf = { statut: "attente", essais: 0, prochainEssaiAt: new Date(), verrouAt: null, erreur: null, consigne };
  await prisma.visuelIa.upsert({ where: { tenantId_cle: { tenantId, cle: "textes" } }, create: { tenantId, cle: "textes", type: "textes", consigne }, update: neuf });
}

/** Images pour des produits ajoutés sans photo (Magic Import…). */
export async function demanderImagesProduits(tenantId: string, produits: { id: string; nom: string; categorie?: string | null }[]) {
  const fiche = (await ficheBoutique(tenantId)) ?? (await enregistrerFiche(tenantId, null));
  await prisma.visuelIa.createMany({ data: produits.map((p) => enBase(tenantId, tacheProduit(fiche, tenantId, p))), skipDuplicates: true });
}

// ─── Traitement ──────────────────────────────────────────────────────────────

async function prendre(tenantId?: string, type?: string) {
  const maintenant = new Date(), perime = new Date(maintenant.getTime() - VERROU_MS);
  const libre = { OR: [{ statut: "attente", prochainEssaiAt: { lte: maintenant } }, { statut: "encours", verrouAt: { lt: perime } }] };
  for (let i = 0; i < 5; i++) {
    const v = await prisma.visuelIa.findFirst({ where: { ...libre, ...(tenantId && { tenantId }), ...(type && { type }) }, orderBy: [{ priorite: "asc" }, { essais: "asc" }, { createdAt: "asc" }] });
    if (!v) return null;
    // Verrou : un seul traitement gagne la mise à jour.
    const { count } = await prisma.visuelIa.updateMany({ where: { id: v.id, updatedAt: v.updatedAt, ...libre }, data: { statut: "encours", verrouAt: maintenant, essais: { increment: 1 } } });
    if (count) return { ...v, essais: v.essais + 1 };
  }
  return null;
}
type Visuel = NonNullable<Awaited<ReturnType<typeof prendre>>>;

async function reporter(v: Visuel, e: unknown) {
  const erreur = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  if (e instanceof QuotaImages) { // pas un essai raté : on attend la recharge
    await prisma.visuelIa.updateMany({ where: { id: v.id, statut: "encours" }, data: { statut: "attente", essais: { decrement: 1 }, verrouAt: null, erreur, prochainEssaiAt: prochainEssai("lendemain") } });
    return;
  }
  const epuise = v.essais >= ESSAIS_MAX * 2; // 3 essais, puis 3 le lendemain
  // Image de fiche abandonnée : l'adresse d'attente est retirée (carte sans image plutôt qu'un fond vide).
  if (epuise && v.type === "fiche") await poserImageFiche(v.tenantId, v.cle, "").catch(() => {});
  await prisma.visuelIa.updateMany({
    where: { id: v.id, statut: "encours" },
    data: { statut: epuise ? "echec" : "attente", verrouAt: null, erreur, prochainEssaiAt: prochainEssai(v.essais % ESSAIS_MAX === 0 ? "lendemain" : "essai") },
  });
}

async function traiterImage(v: Visuel) {
  const fiche = await ficheBoutique(v.tenantId);
  const { donnees, mime } = await genererImageCloudflare({ prompt: v.essais % ESSAIS_MAX === 0 ? consigneSimple(v.sujet) : v.consigne, largeur: v.largeur, hauteur: v.hauteur, tenantId: v.tenantId, reference: await photoReference(v) });
  const dataUrl = `data:${mime};base64,${donnees.toString("base64")}`;
  let aVerifier = false;
  try {
    const verdict = lireVerdict(await questionSurImage(dataUrl, questionVerification(v.type, v.sujet, fiche?.activiteEn || fiche?.activite || v.sujet)));
    if (verdict === false) throw new Refusee("Image non conforme au produit");
    aVerifier = verdict === null;
  } catch (e) {
    if (e instanceof Refusee) throw e;
    aVerifier = true; // vérification indisponible : on garde l'image, signalée au marchand
  }
  const url = await persisterImageGeneree(dataUrl, v.tenantId);
  if (url.startsWith("data:") && process.env.NODE_ENV === "production") throw new Error("Stockage des fichiers indisponible");
  // « encours » encore : le marchand n'a pas remplacé l'image entre-temps.
  const { count } = await prisma.visuelIa.updateMany({ where: { id: v.id, statut: "encours" }, data: { statut: "pret", url, aVerifier, garde: false, erreur: null, verrouAt: null } });
  if (count && v.type === "fiche") await poserImageFiche(v.tenantId, v.cle, url, v.url);
  if (count && v.type === "produit") {
    const id = v.cle.slice("produit:".length);
    const p = await prisma.produit.findFirst({ where: { id, tenantId: v.tenantId }, select: { images: true } });
    // Photo ajoutée par le marchand : jamais écrasée (sauf l'ancienne image IA quand il a demandé « refaire »).
    if (p && (!p.images.length || (v.url && p.images[0] === v.url))) await prisma.produit.update({ where: { id }, data: { images: [url, ...p.images.slice(1)] } });
  }
}
class Refusee extends Error {}

/**
 * Photo réelle du produit (envoyée par le marchand, pas une image IA) qui sert de modèle :
 * images de la fiche de ce produit, et décor de la boutique d'après son premier produit.
 */
async function photoReference(v: Visuel) {
  const id = v.type === "fiche" ? lireCleImage(v.cle)?.produitId : v.type === "design" ? undefined : null;
  if (id === null) return undefined;
  const p = await prisma.produit.findFirst({ where: { tenantId: v.tenantId, ...(id ? { id } : {}), images: { isEmpty: false } }, orderBy: { createdAt: "asc" }, select: { images: true } });
  const url = p?.images[0];
  if (!url || !/^https:\/\//.test(url)) return undefined;
  if (await prisma.visuelIa.count({ where: { tenantId: v.tenantId, url } })) return undefined; // image IA : pas une vraie photo
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r?.ok) return undefined;
  const donnees = Buffer.from(await r.arrayBuffer());
  return donnees.length < 4_000_000 ? { donnees, mime: r.headers.get("content-type") || "image/jpeg" } : undefined;
}

/** Fiche produit complète (lib/fiche-complete.ts) : rédaction, puis ses images en file. */
async function traiterFicheTexte(v: Visuel) {
  const produitId = v.cle.slice("fiche:".length);
  const existe = await prisma.produit.findFirst({ where: { id: produitId, tenantId: v.tenantId }, select: { id: true } });
  if (existe) {
    let infos: Record<string, string> = {};
    try { infos = JSON.parse(v.consigne || "{}"); } catch {}
    await composerFicheComplete(v.tenantId, produitId, infos);
  }
  await prisma.visuelIa.updateMany({ where: { id: v.id, statut: "encours" }, data: { statut: "pret", verrouAt: null, erreur: null } });
}

/** Adapte les textes du design à ce que vend la boutique ; ceux que le marchand a modifiés restent. */
async function traiterTextes(v: Visuel) {
  const [fiche, tenant] = await Promise.all([ficheBoutique(v.tenantId), prisma.tenant.findUnique({ where: { id: v.tenantId }, select: { themeId: true, themeConfig: true, nomBoutique: true } })]);
  const fini = () => prisma.visuelIa.updateMany({ where: { id: v.id, statut: "encours" }, data: { statut: "pret", verrouAt: null, erreur: null } });
  if (!fiche || !tenant) return void (await fini());
  const theme = await prisma.theme.findFirst({ where: { id: tenant.themeId, tenantId: v.tenantId } });
  const cfg = (theme?.config ?? {}) as Record<string, any>;
  const pages = ["builderHtml", "builderHtmlProduits", "builderHtmlProduit", "builderHtmlPanierChrome", "builderHtmlCheckoutChrome", "builderHtmlConfirmationChrome"].filter((k) => typeof cfg[k] === "string");
  const textes = textesDuDesign(pages.map((k) => cfg[k]));
  if (!textes.length) return void (await fini());
  if (!hasGemini() && !hasDeepSeek()) throw new Error("Aucun modèle de texte");

  // Changement de design : textes déjà validés de la boutique (ancien design, retouches du marchand comprises).
  let anciens: AnciensTextes | null = null;
  try { anciens = v.consigne ? JSON.parse(v.consigne) : null; } catch {}
  const valides = new Set([...(anciens?.textes ?? []), ...Object.values(anciens?.hero ?? {})].filter((t): t is string => typeof t === "string" && !!t.trim()));
  const reprise = valides.size ? `
Textes déjà validés de la boutique, venant de son design précédent (une ligne par texte) — à réutiliser en priorité :
${[...valides].map((t) => `- ${t}`).join("\n")}
Pour chaque texte numéroté du nouveau design qui joue le même rôle qu'un texte déjà validé (titre ou surtitre de section, accroche, bouton, à-propos, bandeau, avantage, pied de page…), renvoie ce texte validé mot pour mot. N'écris du neuf que là où aucun texte validé ne correspond.` : "";

  const table: Record<string, string> = {};
  for (let i = 0; i < textes.length; i += 60) {
    const lot = textes.slice(i, i + 60);
    const { text } = await completionAuto([
      { role: "system", content: `Tu adaptes les textes d'un design de boutique en ligne à ce que vend réellement la boutique. Ce qu'elle vend : ${fiche.activite || fiche.activiteEn}.${fiche.aEviter ? ` À ne jamais évoquer : ${fiche.aEviter}.` : ""}
Les textes viennent d'un autre métier. Ne renvoie QUE ceux qui ne conviennent pas à cette boutique (autre métier, autre produit, vocabulaire inadapté, texte de démonstration), réécrits en français, même longueur, même ton, même rôle. Les textes généraux (panier, paiement, commander, contact, accueil…) ne changent pas.${reprise}
Interdits : inventer un prix, un chiffre, une promesse, une garantie, un avis, une marque, une ville, un délai.
Réponds uniquement en JSON : {"<numéro>": "<nouveau texte>"}` },
      { role: "user", content: lot.map((t, n) => `${n}. ${t}`).join("\n") },
    ], 3000, true);
    const reponse = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "{}");
    for (const [n, neuf] of Object.entries(reponse)) {
      const avant = lot[Number(n)];
      if (avant && avant !== neuf && repriseAcceptable(avant, neuf, valides)) table[avant] = neuf.trim();
    }
  }
  if (Object.keys(table).length) {
    const neuf = { ...cfg };
    for (const k of pages) neuf[k] = remplacerTextes(cfg[k], table);
    if (theme) await prisma.theme.update({ where: { id: theme.id }, data: { config: neuf as any } });
    // Design déjà ouvert dans le Constructeur : ses sections sont dans themeConfig.builderTree.
    const actuel = ((await prisma.tenant.findUnique({ where: { id: v.tenantId }, select: { themeConfig: true } }))?.themeConfig ?? {}) as Record<string, any>;
    const maj = { ...actuel };
    if (Array.isArray(maj.builderTree)) maj.builderTree = arbre(maj.builderTree, (h) => remplacerTextes(h, table));
    for (const k of pages) if (typeof maj[k] === "string") maj[k] = remplacerTextes(maj[k], table);
    if (JSON.stringify(maj) !== JSON.stringify(actuel)) await prisma.tenant.update({ where: { id: v.tenantId }, data: { themeConfig: maj } });
  }
  await fini();
}

const arbre = (nodes: BlockNode[], f: (h: string) => string): BlockNode[] => nodes.map((n) => ({
  ...n,
  ...(n.type === "embed-html" && n.config?.html ? { config: { ...n.config, html: f(n.config.html) } } : {}),
  ...(n.children ? { children: arbre(n.children, f) } : {}),
}));

/** Traite la file jusqu'à l'échéance. Renvoie le nombre de demandes traitées. */
export async function traiterVisuels(o: { tenantId?: string; type?: string; max?: number; dureeMs?: number } = {}) {
  const fin = Date.now() + (o.dureeMs ?? 40_000), max = o.max ?? 12;
  let traites = 0, echecs = 0;
  while (Date.now() < fin && traites < max) {
    const v = await prendre(o.tenantId, o.type);
    if (!v) break;
    traites++;
    try { await (v.type === "textes" ? traiterTextes(v) : v.type === "fiche-texte" ? traiterFicheTexte(v) : traiterImage(v)); }
    catch (e) {
      echecs++;
      await reporter(v, e).catch(() => {});
      if (e instanceof QuotaImages && !o.tenantId && /boutique/.test(e.message) === false) break; // quota global : inutile d'insister
    }
  }
  return { traites, echecs };
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

export async function visuelsBoutique(tenantId: string) {
  return prisma.visuelIa.findMany({ where: { tenantId, type: { notIn: ["textes", "fiche-texte"] } }, orderBy: [{ type: "asc" }, { createdAt: "asc" }, { cle: "asc" }] });
}

/** Emplacement → ce qu'il faut montrer. « produit-n » est la photo du n-ième produit mis en file. */
export async function etatsVisuels(tenantId: string): Promise<Record<string, { url?: string | null; base?: boolean }>> {
  const liste = await visuelsBoutique(tenantId);
  const pret = cloudflareConfigure(), etats: Record<string, { url?: string | null; base?: boolean }> = {};
  const etat = (v: (typeof liste)[number] | null) => {
    const a = affichage(v, pret);
    return a === "image" ? { url: v!.url } : { base: a === "base" };
  };
  for (const cle of ["banniere", "apropos", ...[1, 2, 3, 4].map((i) => `univers-${i}`), ...[1, 2, 3].map((i) => `galerie-${i}`)]) etats[cle] = etat(liste.find((v) => v.cle === cle) ?? null);
  // Moins de produits que d'emplacements : on reprend ceux qui existent, puis la galerie.
  const produits = liste.filter((v) => v.type === "produit"), repli = liste.filter((v) => v.cle.startsWith("galerie-"));
  const source = produits.length ? produits : repli;
  for (let i = 0; i < 5; i++) etats[`produit-${i + 1}`] = etat(source.length ? source[i % source.length] : null);
  return etats;
}

/** Image d'une fiche produit complète : prête, en cours (fond) ou abandonnée (rien). */
export async function etatImageFiche(tenantId: string, cle: string): Promise<{ url?: string | null; base?: boolean }> {
  const v = await prisma.visuelIa.findUnique({ where: { tenantId_cle: { tenantId, cle } } }).catch(() => null);
  const a = affichage(v, cloudflareConfigure());
  return a === "image" ? { url: v!.url } : { base: a === "base" };
}

/** Vitrine : remplace les adresses d'emplacement par les images prêtes (une seule lecture par page). */
export async function appliquerVisuels<T extends Record<string, any>>(cfg: T, tenantId: string): Promise<T> {
  if (!JSON.stringify([cfg.builderTree ?? null, cfg.builderHtml ?? null, cfg.builderHtmlProduits ?? null, cfg.builderHtmlProduit ?? null]).includes(PREFIXE)) return cfg;
  const etats = await etatsVisuels(tenantId);
  const sortie: Record<string, any> = { ...cfg };
  for (const k of Object.keys(sortie)) if (k.startsWith("builderHtml") && typeof sortie[k] === "string") sortie[k] = resoudreAdresses(sortie[k], tenantId, etats);
  if (Array.isArray(sortie.builderTree)) sortie.builderTree = arbre(sortie.builderTree, (h) => resoudreAdresses(h, tenantId, etats));
  return sortie as T;
}

export async function etatFile() {
  const g = await prisma.visuelIa.groupBy({ by: ["statut"], _count: true });
  return Object.fromEntries(g.map((x) => [x.statut, x._count])) as Record<string, number>;
}
