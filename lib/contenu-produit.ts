// Ce que contient un produit numérique, pour l'onglet de sa fiche (boutiques digitales) : uniquement
// ce que le marchand a réellement enregistré, jamais un lien ni un fichier.
import { prisma } from "./prisma";

export interface ContenuProduit { titre: string; lignes: { nom: string; detail?: string }[]; infos: { nom: string; valeur: string }[] }

const VIDE: ContenuProduit = { titre: "Contenu", lignes: [], infos: [] };
const LIEUX: Record<string, string> = { visio: "En visio", presentiel: "En présentiel", telephone: "Par téléphone", whatsapp: "Sur WhatsApp" };
const FREQUENCES: Record<number, string> = { 7: "Chaque semaine", 30: "Chaque mois", 90: "Tous les 3 mois", 365: "Chaque année" };
const duree = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}` : `${min} min`);

export async function contenuDuProduit(produitId: string, type: string): Promise<ContenuProduit> {
  const inclus = { orderBy: { ordre: "asc" as const } };
  if (type === "fichier") {
    const f = await prisma.fichierNumerique.findMany({ where: { produitFichier: { produitId } }, select: { nom: true }, ...inclus });
    if (f.length < 2) return VIDE; // un seul fichier : son format est déjà dans « Ce que vous recevez »
    return { ...VIDE, lignes: f.map(({ nom }) => ({ nom: nom.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " "), detail: nom.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toUpperCase() })) };
  }
  if (type === "bundle") {
    const b = await prisma.bundleProduit.findUnique({ where: { produitId }, select: { elements: { ...inclus, select: { produitInclus: { select: { nom: true } } } } } });
    return { titre: "Contenu du pack", lignes: (b?.elements ?? []).map((e) => ({ nom: e.produitInclus.nom })), infos: [] };
  }
  if (type === "parcours") {
    const p = await prisma.parcoursProduit.findUnique({ where: { produitId }, select: { certificatFinal: true, etapes: { ...inclus, select: { obligatoire: true, formation: { select: { nom: true } } } } } });
    return { titre: "Étapes", lignes: (p?.etapes ?? []).map((e) => ({ nom: e.formation.nom, detail: e.obligatoire ? undefined : "Facultatif" })), infos: p?.certificatFinal ? [{ nom: "Certificat", valeur: "À la fin du parcours" }] : [] };
  }
  if (type === "abonnement") {
    const a = await prisma.abonnementProduit.findUnique({ where: { produitId }, select: { periodeJours: true, essaiJours: true, avantages: true, contenus: { ...inclus, select: { produitInclus: { select: { nom: true } } } } } });
    if (!a) return VIDE;
    return {
      titre: "Inclus", lignes: [...a.avantages.map((nom) => ({ nom })), ...a.contenus.map((c) => ({ nom: c.produitInclus.nom }))],
      infos: [{ nom: "Renouvellement", valeur: FREQUENCES[a.periodeJours] ?? `Tous les ${a.periodeJours} jours` }, ...(a.essaiJours ? [{ nom: "Essai", valeur: `${a.essaiJours} jours` }] : [])],
    };
  }
  if (type === "service") {
    const s = await prisma.serviceProduit.findUnique({ where: { produitId }, select: { mode: true, seances: true, dureeMin: true, lieu: true, delaiLivraisonJours: true, revisionsIncluses: true } });
    if (!s) return VIDE;
    return { ...VIDE, infos: s.mode === "livrable"
      ? [...(s.delaiLivraisonJours ? [{ nom: "Délai", valeur: `${s.delaiLivraisonJours} jours après votre brief` }] : []), { nom: "Révisions incluses", valeur: String(s.revisionsIncluses) }]
      : [{ nom: "Séances", valeur: String(s.seances) }, { nom: "Durée", valeur: duree(s.dureeMin) }, { nom: "Lieu", valeur: LIEUX[s.lieu] ?? s.lieu }] };
  }
  if (type === "licence") {
    const l = await prisma.licenceProduit.findUnique({ where: { produitId }, select: { maxActivations: true, dureeJours: true } });
    return l ? { ...VIDE, infos: [{ nom: "Activations", valeur: String(l.maxActivations) }, { nom: "Validité", valeur: l.dureeJours ? `${l.dureeJours} jours` : "Sans limite" }] } : VIDE;
  }
  if (type === "formation") {
    const f = await prisma.formation.findUnique({ where: { produitId }, select: { accesDureeJours: true, certif: true } });
    return f ? { ...VIDE, infos: [{ nom: "Format", valeur: "Cours en ligne" }, { nom: "Accès", valeur: f.accesDureeJours ? `${f.accesDureeJours} jours` : "À vie" }, ...(f.certif ? [{ nom: "Certificat", valeur: "À la fin" }] : [])] } : VIDE;
  }
  return VIDE;
}
