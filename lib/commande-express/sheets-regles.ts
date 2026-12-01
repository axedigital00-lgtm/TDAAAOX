// Google Sheets de Releasit COD AXSO : colonnes, règles d'envoi, statuts et signature du retour.
// Fonctions pures, testées dans tests/releasit-sheets.test.ts.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ResultatAppel } from "./confirmation";

export const STATUTS_FEUILLE = {
  a_confirmer: "À confirmer", confirmee: "Confirmée", injoignable: "Injoignable", rappeler: "À rappeler", annulee: "Annulée", faux_numero: "Faux numéro",
} as const;
export type StatutFeuille = keyof typeof STATUTS_FEUILLE;

export interface CommandeFeuille {
  numero: string; creeLe: Date; statut: string; nom: string; telephone: string; email: string | null; ville: string; quartier: string | null; repere: string | null;
  position: string | null; produits: string; quantite: number; sousTotal: number; livraison: number; total: number; devise: string; source: string | null; campagne: string | null;
  risque: number | null; verifiee: boolean; note: string | null; agent: string | null; champs: string | null; statutLivraison: string; suivi: string | null;
}

/** Colonnes possibles. Le n° de commande et le statut sont toujours écrits : le retour des statuts en dépend. */
export const COLONNES: Record<string, { nom: string; valeur: (c: CommandeFeuille) => string | number }> = {
  numero: { nom: "N° commande", valeur: (c) => c.numero },
  date: { nom: "Date", valeur: (c) => c.creeLe.toISOString().slice(0, 16).replace("T", " ") },
  statut: { nom: "Statut", valeur: (c) => STATUTS_FEUILLE[c.statut as StatutFeuille] ?? c.statut },
  nom: { nom: "Client", valeur: (c) => c.nom },
  telephone: { nom: "Téléphone", valeur: (c) => c.telephone },
  email: { nom: "E-mail", valeur: (c) => c.email ?? "" },
  ville: { nom: "Ville", valeur: (c) => c.ville },
  quartier: { nom: "Quartier", valeur: (c) => c.quartier ?? "" },
  repere: { nom: "Repère", valeur: (c) => c.repere ?? "" },
  position: { nom: "Position", valeur: (c) => c.position ?? "" },
  produits: { nom: "Produits", valeur: (c) => c.produits },
  quantite: { nom: "Quantité", valeur: (c) => c.quantite },
  sousTotal: { nom: "Sous-total", valeur: (c) => c.sousTotal },
  livraison: { nom: "Livraison", valeur: (c) => c.livraison },
  total: { nom: "Total", valeur: (c) => c.total },
  devise: { nom: "Devise", valeur: (c) => c.devise },
  statutLivraison: { nom: "Suivi", valeur: (c) => c.statutLivraison },
  agent: { nom: "Agent", valeur: (c) => c.agent ?? "" },
  note: { nom: "Note", valeur: (c) => c.note ?? "" },
  champs: { nom: "Réponses", valeur: (c) => c.champs ?? "" },
  source: { nom: "Source", valeur: (c) => c.source ?? "" },
  campagne: { nom: "Campagne", valeur: (c) => c.campagne ?? "" },
  risque: { nom: "Risque", valeur: (c) => c.risque ?? "" },
  verifiee: { nom: "Numéro vérifié", valeur: (c) => (c.verifiee ? "Oui" : "Non") },
  lien: { nom: "Lien de suivi", valeur: (c) => c.suivi ?? "" },
};
const DEFAUT = ["numero", "date", "statut", "nom", "telephone", "ville", "quartier", "repere", "produits", "quantite", "total", "devise", "statutLivraison", "agent", "note", "source"];

/** Colonnes choisies, dans l'ordre : connues, sans doublon, n° de commande en premier et statut présent. */
export function lireColonnes(brut: unknown): string[] {
  const choisies = Array.isArray(brut) ? brut.filter((c): c is string => typeof c === "string" && Object.hasOwn(COLONNES, c)) : [];
  const liste = choisies.length ? choisies : DEFAUT;
  const sans = [...new Set(liste)].filter((c) => c !== "numero");
  return ["numero", ...(sans.includes("statut") ? sans : ["statut", ...sans])];
}
export const entetes = (colonnes: string[]) => colonnes.map((c) => COLONNES[c].nom);
export const ligneFeuille = (c: CommandeFeuille, colonnes: string[]) => colonnes.map((k) => COLONNES[k].valeur(c));
export const empreinteLigne = (l: (string | number)[]) => createHash("sha256").update(JSON.stringify(l)).digest("hex").slice(0, 32);

export const schemaRegle = z.discriminatedUnion("type", [
  z.object({ type: z.literal("toutes"), valeurs: z.array(z.string()).max(0).default([]) }),
  z.object({ type: z.literal("autres"), valeurs: z.array(z.string()).max(0).default([]) }),
  z.object({ type: z.enum(["ville", "produit"]), valeurs: z.array(z.string().trim().min(1).max(80)).min(1).max(40) }),
]);
export type Regle = z.infer<typeof schemaRegle>;
export const lireRegle = (brut: unknown): Regle => { const r = schemaRegle.safeParse(brut); return r.success ? r.data : { type: "toutes", valeurs: [] }; };

const cle = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const correspond = (r: Regle, c: { ville: string; produitIds: string[] }) =>
  r.type === "ville" ? r.valeurs.some((v) => cle(v) === cle(c.ville)) : r.type === "produit" ? r.valeurs.some((v) => c.produitIds.includes(v)) : r.type === "toutes";

/** Feuilles où va une commande. « autres » reçoit celles qu'aucune règle de ville ou de produit n'a prises. */
export function feuillesPour<F extends { regle: Regle }>(feuilles: F[], c: { ville: string; produitIds: string[] }): F[] {
  const precises = feuilles.filter((f) => (f.regle.type === "ville" || f.regle.type === "produit") && correspond(f.regle, c));
  return feuilles.filter((f) => f.regle.type === "toutes" || precises.includes(f) || (f.regle.type === "autres" && !precises.length));
}

/** Lettre de colonne (0 → A, 26 → AA). */
export function lettre(i: number): string { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }
export const plage = (onglet: string, a1: string) => `'${onglet.replace(/'/g, "''")}'!${a1}`;

// ─── Retour des statuts depuis la feuille ────────────────────────────────────

export const FENETRE_MS = 5 * 60_000;
export const schemaRetour = z.object({ boutique: z.string().min(5).max(40), numero: z.string().trim().min(1).max(40), statut: z.string().trim().min(1).max(40), horodatage: z.number().int(), signature: z.string().regex(/^[0-9a-f]{64}$/) });
export const texteSigne = (r: { boutique: string; numero: string; statut: string; horodatage: number }) => [r.boutique, r.numero, r.statut, r.horodatage].join("\n");
export const signerRetour = (secret: string, r: Parameters<typeof texteSigne>[0]) => createHmac("sha256", secret).update(texteSigne(r)).digest("hex");
export function retourValide(secret: string, r: z.infer<typeof schemaRetour>, maintenant = Date.now()): boolean {
  if (Math.abs(maintenant - r.horodatage) > FENETRE_MS) return false;
  return timingSafeEqual(Buffer.from(signerRetour(secret, r)), Buffer.from(r.signature));
}
/** Statut écrit à la main dans la feuille → résultat d'appel (null : pas un statut d'appel). */
export function resultatDepuisFeuille(texte: string): ResultatAppel | null {
  const k = (Object.entries(STATUTS_FEUILLE) as [StatutFeuille, string][]).find(([, l]) => cle(l) === cle(texte))?.[0];
  return k && k !== "a_confirmer" ? k : null;
}

/** Script à coller dans Extensions → Apps Script : renvoie à AXSO chaque changement de la colonne Statut. */
export function scriptRetour(p: { url: string; boutique: string; secret: string }) {
  return `// AXSO : renvoie les statuts vers votre boutique. 1) Collez tout. 2) Lancez « axsoInstaller » une fois et acceptez.
var AXSO = ${JSON.stringify(p, null, 1)};
function axsoInstaller() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "axsoEdition") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("axsoEdition").forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
}
function axsoEdition(e) {
  var f = e.range.getSheet(), tetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0];
  var cStatut = tetes.indexOf("Statut") + 1, cNumero = tetes.indexOf("N° commande") + 1;
  if (!cStatut || !cNumero || e.range.getColumn() > cStatut || e.range.getLastColumn() < cStatut) return;
  for (var l = Math.max(2, e.range.getRow()); l <= e.range.getLastRow(); l++) {
    var r = { boutique: AXSO.boutique, numero: String(f.getRange(l, cNumero).getValue()), statut: String(f.getRange(l, cStatut).getValue()), horodatage: Date.now() };
    if (!r.numero || !r.statut) continue;
    var octets = Utilities.computeHmacSha256Signature([r.boutique, r.numero, r.statut, r.horodatage].join("\\n"), AXSO.secret, Utilities.Charset.UTF_8);
    r.signature = octets.map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join("");
    var rep = UrlFetchApp.fetch(AXSO.url, { method: "post", contentType: "application/json", payload: JSON.stringify(r), muteHttpExceptions: true });
    if (rep.getResponseCode() >= 300) f.getParent().toast("AXSO : " + rep.getContentText().slice(0, 120), "Statut non transmis", 8);
  }
}
`;
}
