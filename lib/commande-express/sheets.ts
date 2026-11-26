// Google Sheets pour Releasit COD AXSO : connexion OAuth (droit drive.file : AXSO ne voit que la feuille
// qu'il crée), feuille « Commandes » créée avec en-têtes figés et liste de statuts, une ligne par commande en
// temps réel, mise à jour du statut, et retour des statuts modifiés dans la feuille (Apps Script signé).
// Identifiants : GOOGLE_SHEETS_CLIENT_ID / GOOGLE_SHEETS_CLIENT_SECRET. Jeton de rafraîchissement chiffré.
import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chiffrer, dechiffrer } from "@/lib/chiffrement";

export const COLONNES = ["N° commande", "Date", "Client", "Téléphone", "Ville", "Quartier", "Repère", "Produits", "Quantité", "Total", "Devise", "Statut", "Source", "Risque", "Note"] as const;
export const STATUTS: Record<string, string> = { a_confirmer: "À confirmer", confirmee: "Confirmée", injoignable: "Injoignable", rappeler: "À rappeler", annulee: "Annulée", faux_numero: "Faux numéro" };
const COL_STATUT = "L", COL_NOTE = "O", ONGLET = "Commandes";

export type ConfigSheets = { refreshToken?: string; spreadsheetId?: string; url?: string; compte?: string; erreur?: string; dernierEnvoi?: string };
export const sheetsDisponible = () => !!(process.env.GOOGLE_SHEETS_CLIENT_ID && process.env.GOOGLE_SHEETS_CLIENT_SECRET);
const secret = () => [process.env.AXSO_CLE_CHIFFREMENT, process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET].map((s) => s?.trim()).find(Boolean) ?? "axso-dev";
const signe = (texte: string) => createHmac("sha256", secret()).update(texte).digest("base64url").slice(0, 32);
const egal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Paramètre « state » de la connexion Google : boutique + heure, signés (10 minutes). */
export const etatConnexion = (tenantId: string, maintenant = Date.now()) => { const ts = Math.floor(maintenant / 1000).toString(36); return `${tenantId}.${ts}.${signe(`sheets:${tenantId}:${ts}`)}`; };
export function lireEtat(etat: string, maintenant = Date.now()): string | null {
  const [tenantId, ts, sig] = etat.split(".");
  if (!tenantId || !ts || !sig || !egal(sig, signe(`sheets:${tenantId}:${ts}`))) return null;
  return maintenant / 1000 - parseInt(ts, 36) <= 600 ? tenantId : null;
}

/** Clé du retour depuis la feuille (Apps Script) : propre à la boutique, jamais réutilisable ailleurs. */
export const cleRetour = (tenantId: string) => signe(`sheets-retour:${tenantId}`);
export const cleRetourValide = (tenantId: string, cle: unknown) => typeof cle === "string" && egal(cle, cleRetour(tenantId));

export const adresseRetour = (origine: string) => `${origine}/api/commande-express/sheets/retour`;
export function urlConnexion(tenantId: string, origine: string) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_SHEETS_CLIENT_ID ?? "", redirect_uri: adresseRetour(origine), response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email", access_type: "offline", prompt: "consent",
    include_granted_scopes: "true", state: etatConnexion(tenantId),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function jeton(corps: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.GOOGLE_SHEETS_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_SHEETS_CLIENT_SECRET ?? "", ...corps }), signal: AbortSignal.timeout(15_000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error_description || d.error || `Google ${r.status}`);
  return d as { access_token: string; refresh_token?: string };
}
const google = async (url: string, acces: string, init: RequestInit = {}) => {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${acces}`, "Content-Type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `Google ${r.status}`);
  return d;
};

/** Ligne d'une commande, dans l'ordre de COLONNES (pure, testée). */
export function ligneCommande(c: { numero: string; createdAt: Date; clientNom: string; clientTelephone: string; ville: string; montantTotal: number; devise: string; lignes: { nom: string; quantite: number }[] },
  f: { quartier: string | null; repere: string | null; statutConfirmation: string; source: unknown; scoreRisque: number | null; noteConfirmation: string | null }) {
  const s = (f.source ?? {}) as Record<string, string>;
  return [
    c.numero, c.createdAt.toISOString().slice(0, 16).replace("T", " "), c.clientNom, `'${c.clientTelephone}`, c.ville, f.quartier ?? "", f.repere ?? "",
    c.lignes.map((l) => `${l.quantite} × ${l.nom}`).join(", "), c.lignes.reduce((n, l) => n + l.quantite, 0), c.montantTotal, c.devise,
    STATUTS[f.statutConfirmation] ?? f.statutConfirmation, s.utm_source ?? (s.fbclid ? "facebook" : s.ttclid ? "tiktok" : ""), f.scoreRisque ?? "", f.noteConfirmation ?? "",
  ];
}

async function lireConfig(tenantId: string) {
  const r = await prisma.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { sheets: true } });
  return (r?.sheets ?? {}) as ConfigSheets;
}
async function ecrireConfig(tenantId: string, maj: Partial<ConfigSheets>) {
  const avant = await lireConfig(tenantId);
  const sheets = JSON.parse(JSON.stringify({ ...avant, ...maj })) as Prisma.InputJsonValue;
  await prisma.reglagesCommandeExpress.upsert({ where: { tenantId }, create: { tenantId, sheets }, update: { sheets } });
}
async function acces(cfg: ConfigSheets) {
  const rt = cfg.refreshToken ? dechiffrer(cfg.refreshToken) : null;
  if (!rt) throw new Error("Google Sheets n'est pas connecté");
  return (await jeton({ grant_type: "refresh_token", refresh_token: rt })).access_token;
}

/** Retour de Google : échange le code, crée la feuille, garde le jeton chiffré. */
export async function connecter(tenantId: string, code: string, origine: string) {
  const t = await jeton({ grant_type: "authorization_code", code, redirect_uri: adresseRetour(origine) });
  if (!t.refresh_token) throw new Error("Google n'a pas donné d'accès durable : reconnectez-vous");
  const [moi, tenant] = await Promise.all([google("https://www.googleapis.com/oauth2/v2/userinfo", t.access_token).catch(() => ({})), prisma.tenant.findUnique({ where: { id: tenantId }, select: { nomBoutique: true } })]);
  const feuille = await google("https://sheets.googleapis.com/v4/spreadsheets", t.access_token, {
    method: "POST", body: JSON.stringify({ properties: { title: `Commandes Releasit · ${tenant?.nomBoutique ?? "AXSO"}`, locale: "fr_FR" }, sheets: [{ properties: { title: ONGLET, gridProperties: { frozenRowCount: 1 } } }] }),
  });
  const ongletId = feuille.sheets?.[0]?.properties?.sheetId ?? 0;
  await google(`https://sheets.googleapis.com/v4/spreadsheets/${feuille.spreadsheetId}/values/${ONGLET}!A1:${COL_NOTE}1?valueInputOption=RAW`, t.access_token, { method: "PUT", body: JSON.stringify({ values: [COLONNES] }) });
  // En-têtes en gras, liste déroulante des statuts, couleurs Confirmée / Annulée.
  const colonneStatut = COLONNES.indexOf("Statut");
  const plage = { sheetId: ongletId, startRowIndex: 1, startColumnIndex: colonneStatut, endColumnIndex: colonneStatut + 1 };
  await google(`https://sheets.googleapis.com/v4/spreadsheets/${feuille.spreadsheetId}:batchUpdate`, t.access_token, {
    method: "POST", body: JSON.stringify({ requests: [
      { repeatCell: { range: { sheetId: ongletId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.04, green: 0.1, blue: 0.2 }, horizontalAlignment: "CENTER" } }, fields: "userEnteredFormat(textFormat,backgroundColor,horizontalAlignment)" } },
      { repeatCell: { range: { sheetId: ongletId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } } } }, fields: "userEnteredFormat.textFormat" } },
      { setDataValidation: { range: plage, rule: { condition: { type: "ONE_OF_LIST", values: Object.values(STATUTS).map((v) => ({ userEnteredValue: v })) }, showCustomUi: true, strict: false } } },
      { addConditionalFormatRule: { index: 0, rule: { ranges: [plage], booleanRule: { condition: { type: "TEXT_EQ", values: [{ userEnteredValue: "Confirmée" }] }, format: { backgroundColor: { red: 0.85, green: 0.95, blue: 0.87 } } } } } },
      { addConditionalFormatRule: { index: 1, rule: { ranges: [plage], booleanRule: { condition: { type: "TEXT_EQ", values: [{ userEnteredValue: "Annulée" }] }, format: { backgroundColor: { red: 0.99, green: 0.88, blue: 0.88 } } } } } },
    ] }),
  });
  await ecrireConfig(tenantId, { refreshToken: chiffrer(t.refresh_token), spreadsheetId: feuille.spreadsheetId, url: feuille.spreadsheetUrl, compte: (moi as { email?: string }).email, erreur: undefined });
}

async function commandeEtFiche(tenantId: string, ficheId: string) {
  const f = await prisma.commandeExpress.findFirst({ where: { id: ficheId, tenantId }, select: { id: true, commandeId: true, quartier: true, repere: true, statutConfirmation: true, source: true, scoreRisque: true, noteConfirmation: true, sheetsLigne: true } });
  if (!f?.commandeId) return null;
  const c = await prisma.commande.findFirst({ where: { id: f.commandeId, tenantId }, select: { numero: true, createdAt: true, clientNom: true, clientTelephone: true, ville: true, montantTotal: true, devise: true, lignes: { select: { nom: true, quantite: true } } } });
  return c ? { f, c } : null;
}

/** Nouvelle commande : une ligne ajoutée à la fin de la feuille (numéro de ligne gardé pour les mises à jour). */
export async function envoyerLigneSheets(tenantId: string, ficheId: string) {
  const cfg = await lireConfig(tenantId);
  if (!cfg.spreadsheetId || !cfg.refreshToken || !sheetsDisponible()) return null;
  const x = await commandeEtFiche(tenantId, ficheId);
  if (!x || x.f.sheetsLigne) return null;
  try {
    const d = await google(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${ONGLET}!A:${COL_NOTE}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, await acces(cfg), { method: "POST", body: JSON.stringify({ values: [ligneCommande(x.c, x.f)] }) });
    const ligne = Number(/!A(\d+)/.exec(d.updates?.updatedRange ?? "")?.[1]) || null;
    if (ligne) await prisma.commandeExpress.update({ where: { id: x.f.id }, data: { sheetsLigne: ligne } });
    await ecrireConfig(tenantId, { dernierEnvoi: new Date().toISOString(), erreur: undefined });
    return ligne;
  } catch (e) {
    await ecrireConfig(tenantId, { erreur: (e as Error).message.slice(0, 200) });
    return null;
  }
}

/** Statut ou note changés dans AXSO : la ligne de la commande est mise à jour (ajoutée si absente). */
export async function majLigneSheets(tenantId: string, ficheId: string) {
  const cfg = await lireConfig(tenantId);
  if (!cfg.spreadsheetId || !cfg.refreshToken || !sheetsDisponible()) return;
  const x = await commandeEtFiche(tenantId, ficheId);
  if (!x) return;
  if (!x.f.sheetsLigne) { await envoyerLigneSheets(tenantId, ficheId); return; }
  try {
    const l = ligneCommande(x.c, x.f);
    await google(`https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values:batchUpdate`, await acces(cfg), {
      method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data: [
        { range: `${ONGLET}!${COL_STATUT}${x.f.sheetsLigne}`, values: [[l[COLONNES.indexOf("Statut")]]] },
        { range: `${ONGLET}!${COL_NOTE}${x.f.sheetsLigne}`, values: [[l[COLONNES.indexOf("Note")]]] },
      ] }),
    });
  } catch (e) { await ecrireConfig(tenantId, { erreur: (e as Error).message.slice(0, 200) }); }
}

/** Code Apps Script à coller dans la feuille : renvoie à AXSO chaque statut modifié à la main. */
export function scriptRetour(origine: string, tenantId: string) {
  return `// Releasit COD AXSO : renvoie à AXSO les statuts modifiés dans cette feuille.
// Extensions → Apps Script → collez ce code → Enregistrer → Déclencheurs (horloge) → Ajouter :
// fonction « envoyerStatut », source « Depuis une feuille de calcul », événement « Lors de la modification ».
function envoyerStatut(e) {
  var f = e.range.getSheet();
  if (f.getName() !== "${ONGLET}" || e.range.getColumn() !== ${COLONNES.indexOf("Statut") + 1} || e.range.getRow() < 2) return;
  var numero = f.getRange(e.range.getRow(), 1).getValue();
  var note = f.getRange(e.range.getRow(), ${COLONNES.indexOf("Note") + 1}).getValue();
  UrlFetchApp.fetch("${origine}/api/commande-express/sheets/statut", {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ boutique: "${tenantId}", cle: "${cleRetour(tenantId)}", numero: String(numero), statut: String(e.value || ""), note: String(note || "") })
  });
}
`;
}

/** Statut affiché dans la feuille → résultat d'appel AXSO (null : rien à faire). */
export function resultatDepuisFeuille(statut: string): "confirmee" | "injoignable" | "annulee" | "faux_numero" | null {
  const s = statut.trim().toLowerCase();
  return s.startsWith("confirm") ? "confirmee" : s.startsWith("injoignable") ? "injoignable" : s.startsWith("annul") ? "annulee" : s.startsWith("faux") ? "faux_numero" : null;
}

export async function deconnecter(tenantId: string) {
  await prisma.reglagesCommandeExpress.updateMany({ where: { tenantId }, data: { sheets: Prisma.DbNull } });
}

export const etatSheets = async (tenantId: string) => { const c = await lireConfig(tenantId); return { disponible: sheetsDisponible(), connecte: !!c.refreshToken, url: c.url ?? null, compte: c.compte ?? null, erreur: c.erreur ?? null, dernierEnvoi: c.dernierEnvoi ?? null }; };

