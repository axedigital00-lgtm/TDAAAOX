// Google Sheets de Releasit COD AXSO : compte Google relié (accès limité aux feuilles créées par AXSO),
// écriture des commandes et mise à jour des statuts. Le n° de commande sert de clé : jamais de doublon,
// et une ligne déplacée ou triée par le marchand est retrouvée. Une ligne qu'il a supprimée ne revient pas.
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { chiffrer, dechiffrer } from "@/lib/chiffrement";
import { noterAppel } from "@/lib/services-suivi/compteur";
import { STATUTS_FEUILLE, empreinteLigne, entetes, feuillesPour, lettre, ligneFeuille, lireColonnes, lireRegle, plage, type CommandeFeuille, type Regle } from "./sheets-regles";

const PORTEE = "https://www.googleapis.com/auth/drive.file openid email";
const API = "https://sheets.googleapis.com/v4/spreadsheets";
const HISTORIQUE_MS = 60 * 86_400_000;
const VERROU_MS = 2 * 60_000;

export const sheetsConfigure = () => !!(process.env.GOOGLE_SHEETS_CLIENT_ID && process.env.GOOGLE_SHEETS_CLIENT_SECRET);
const base = () => (process.env.NEXT_PUBLIC_APP_URL || "https://www.axsoafrica.com").replace(/\/$/, "");
export const urlRetourGoogle = () => `${base()}/api/commande-express/sheets/retour`;
export const urlRetourStatuts = () => `${base()}/api/commande-express/sheets/statuts`;

export function urlConnexion(etat: string) {
  const q = new URLSearchParams({ client_id: process.env.GOOGLE_SHEETS_CLIENT_ID!, redirect_uri: urlRetourGoogle(), response_type: "code", scope: PORTEE, access_type: "offline", prompt: "consent", include_granted_scopes: "false", state: etat });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export class ErreurSheets extends Error { constructor(message: string, public code: number, public reconnecter = false) { super(message); } }

async function jeton(corps: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; scope?: string; id_token?: string }> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: process.env.GOOGLE_SHEETS_CLIENT_ID!, client_secret: process.env.GOOGLE_SHEETS_CLIENT_SECRET!, ...corps }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new ErreurSheets(d.error === "invalid_grant" ? "Accès Google retiré : reconnectez votre compte" : "Google a refusé la connexion", r.status, d.error === "invalid_grant");
  return d;
}

/** Retour de Google : échange le code et enregistre le compte (jeton chiffré). */
export async function relierCompte(tenantId: string, code: string) {
  const d = await jeton({ grant_type: "authorization_code", code, redirect_uri: urlRetourGoogle() });
  if (!d.refresh_token) throw new ErreurSheets("Google n'a pas donné d'accès durable : réessayez", 400);
  if (!d.scope?.includes("drive.file")) throw new ErreurSheets("Cochez l'accès aux fichiers créés par AXSO", 400);
  let email: string | null = null;
  try { email = JSON.parse(Buffer.from(d.id_token!.split(".")[1], "base64url").toString()).email ?? null; } catch { /* affichage seulement */ }
  const secretRetour = chiffrer(randomBytes(32).toString("hex"));
  await prisma.connexionSheets.upsert({
    where: { tenantId }, create: { tenantId, jeton: chiffrer(d.refresh_token), email, secretRetour },
    update: { jeton: chiffrer(d.refresh_token), email, actif: true, erreur: null },
  });
  if (!(await prisma.feuilleReleasit.count({ where: { tenantId } }))) await creerFeuille(tenantId, { nom: "Commandes AXSO", regle: { type: "toutes", valeurs: [] } });
}

async function acces(tenantId: string) {
  const c = await prisma.connexionSheets.findUnique({ where: { tenantId } });
  if (!c?.actif) throw new ErreurSheets("Compte Google non relié", 409);
  const rafraichi = dechiffrer(c.jeton);
  if (!rafraichi) throw new ErreurSheets("Accès Google illisible : reconnectez votre compte", 409, true);
  return (await jeton({ grant_type: "refresh_token", refresh_token: rafraichi })).access_token;
}

async function google<T = any>(token: string, chemin: string, init: { method?: string; corps?: unknown } = {}): Promise<T> {
  const t0 = Date.now();
  const r = await fetch(`${API}${chemin}`, { method: init.method ?? (init.corps ? "POST" : "GET"), headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: init.corps ? JSON.stringify(init.corps) : undefined, signal: AbortSignal.timeout(20_000) });
  await noterAppel("google_sheets", { ok: r.ok, quota: r.status === 429, dureeMs: Date.now() - t0 });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErreurSheets(r.status === 404 ? "Feuille introuvable : elle a été supprimée" : r.status === 403 ? "Accès à la feuille refusé" : r.status === 429 ? "Google limite les envois : reprise automatique" : d?.error?.message?.slice(0, 160) ?? "Erreur Google", r.status);
  return d;
}

async function preparerOnglet(token: string, spreadsheetId: string, sheetId: number, onglet: string, colonnes: string[]) {
  const fin = lettre(colonnes.length - 1), iStatut = colonnes.indexOf("statut");
  await google(token, `/${spreadsheetId}/values/${encodeURIComponent(plage(onglet, `A1:${fin}1`))}?valueInputOption=RAW`, { method: "PUT", corps: { values: [entetes(colonnes)] } });
  await google(token, `/${spreadsheetId}:batchUpdate`, { corps: { requests: [
    { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold" } },
    { setDataValidation: { range: { sheetId, startRowIndex: 1, startColumnIndex: iStatut, endColumnIndex: iStatut + 1 }, rule: { condition: { type: "ONE_OF_LIST", values: Object.values(STATUTS_FEUILLE).map((v) => ({ userEnteredValue: v })) }, showCustomUi: true, strict: false } } },
  ] } });
}

export async function creerFeuille(tenantId: string, p: { nom: string; regle: Regle }) {
  const token = await acces(tenantId);
  const cnx = await prisma.connexionSheets.findUniqueOrThrow({ where: { tenantId }, select: { colonnes: true } });
  const colonnes = lireColonnes(cnx.colonnes), onglet = "Commandes";
  const d = await google(token, "", { corps: { properties: { title: p.nom }, sheets: [{ properties: { title: onglet, gridProperties: { frozenRowCount: 1 } } }] } });
  await preparerOnglet(token, d.spreadsheetId, d.sheets[0].properties.sheetId, onglet, colonnes);
  return prisma.feuilleReleasit.create({ data: { tenantId, spreadsheetId: d.spreadsheetId, url: d.spreadsheetUrl, nom: p.nom, onglet, regle: p.regle, entetes: colonnes } });
}

// Toutes les commandes en ligne de la boutique (formulaire de la fiche, panier, WhatsApp, Commande express),
// pas seulement celles passées par Commande express : sinon la feuille restait vide.
// Clé de ligne : la fiche Commande express si elle existe, sinon « c:<id de la commande> ».
async function commandesRecentes(tenantId: string) {
  const commandes = await prisma.commande.findMany({
    // Les 2000 plus récentes (et non les 2000 plus anciennes : au-delà, les nouvelles n'entraient qu'une fois
    // les anciennes sorties de la fenêtre de 60 jours, c.-à-d. le lendemain). Remises ensuite dans l'ordre d'arrivée.
    where: { tenantId, canal: { not: "pos" }, createdAt: { gte: new Date(Date.now() - HISTORIQUE_MS) } }, orderBy: { createdAt: "desc" }, take: 2000,
    select: { id: true, numero: true, createdAt: true, clientNom: true, clientTelephone: true, clientEmail: true, ville: true, adresseLivraison: true, latitudeClient: true, longitudeClient: true, montantSousTotal: true, montantLivraison: true, montantTotal: true, devise: true, statut: true, trackingToken: true, tenant: { select: { slug: true } }, lignes: { select: { produitId: true, nom: true, quantite: true, variante: true } } },
  });
  commandes.reverse();
  const fiches = new Map((await prisma.commandeExpress.findMany({ where: { tenantId, commandeId: { in: commandes.map((c) => c.id) } } })).map((f) => [f.commandeId!, f]));
  const ids = [...new Set([...fiches.values()].map((f) => f.agentId).filter((x): x is string => !!x))];
  const agents = new Map((ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  return commandes.map((c) => {
    const f = fiches.get(c.id);
    const src = (f?.source ?? {}) as Record<string, string>, champs = Array.isArray(f?.champs) ? (f!.champs as { libelle: string; valeur: string }[]) : [];
    const lat = f?.latitude ?? c.latitudeClient, lng = f?.longitude ?? c.longitudeClient;
    const ligne: CommandeFeuille = {
      numero: c.numero, creeLe: c.createdAt, statut: f?.statutConfirmation ?? "a_confirmer", nom: c.clientNom, telephone: f?.telephone ?? c.clientTelephone, email: c.clientEmail, ville: c.ville, quartier: f?.quartier ?? c.adresseLivraison ?? null, repere: f?.repere ?? null,
      position: lat != null && lng != null ? `https://www.google.com/maps?q=${lat},${lng}` : null,
      produits: c.lignes.map((l) => `${l.quantite} × ${l.nom}${l.variante ? ` (${l.variante})` : ""}`).join(", "), quantite: c.lignes.reduce((n, l) => n + l.quantite, 0),
      sousTotal: c.montantSousTotal, livraison: c.montantLivraison, total: c.montantTotal, devise: c.devise, source: src.utm_source ?? null, campagne: src.utm_campaign ?? null,
      risque: f?.scoreRisque ?? null, verifiee: f?.otpVerifie ?? false, note: f?.noteConfirmation ?? null, agent: agents.get(f?.agentId ?? "") ?? null, champs: champs.map((x) => `${x.libelle} : ${x.valeur}`).join(" | ") || null,
      statutLivraison: c.statut, suivi: c.trackingToken ? `${base()}/${c.tenant.slug}/tracking/${c.trackingToken}` : null,
    };
    return { id: f?.id ?? `c:${c.id}`, ville: c.ville, produitIds: c.lignes.map((l) => l.produitId).filter((x): x is string => !!x), ligne };
  });
}

/** Écrit les nouvelles commandes et les changements. Un seul passage à la fois par boutique. */
export async function synchroniserSheets(tenantId: string): Promise<{ ajoutees: number; modifiees: number } | null> {
  if (!sheetsConfigure()) return null;
  const { count } = await prisma.connexionSheets.updateMany({ where: { tenantId, actif: true, OR: [{ verrouAt: null }, { verrouAt: { lt: new Date(Date.now() - VERROU_MS) } }] }, data: { verrouAt: new Date() } });
  if (!count) return null;
  let ajoutees = 0, modifiees = 0, erreur: string | null = null, reconnecter = false;
  try {
    // Commande arrivée pendant le passage (verrou pris, son propre déclenchement a été refusé) : on repasse
    // tout de suite au lieu de la laisser attendre la tâche planifiée.
    for (let tour = 0; tour < 3; tour++) {
      const debut = new Date();
      const [cnx, feuilles, commandes] = await Promise.all([
        prisma.connexionSheets.findUniqueOrThrow({ where: { tenantId } }),
        prisma.feuilleReleasit.findMany({ where: { tenantId, actif: true } }),
        commandesRecentes(tenantId),
      ]);
      const colonnes = lireColonnes(cnx.colonnes), lues = feuilles.map((f) => ({ ...f, regle: lireRegle(f.regle) }));
      let token: string | null = null;
      for (const f of lues) {
        try {
          // Colonnes changées : nouvel onglet, l'ancien reste intact avec les notes du marchand.
          if (JSON.stringify(f.entetes) !== JSON.stringify(colonnes)) {
            token ??= await acces(tenantId);
            const onglet = `Commandes ${new Date().toISOString().slice(0, 19).replace("T", " ").replace(/:/g, "h")}`;
            const d = await google(token, `/${f.spreadsheetId}:batchUpdate`, { corps: { requests: [{ addSheet: { properties: { title: onglet, index: 0, gridProperties: { frozenRowCount: 1 } } } }] } });
            await preparerOnglet(token, f.spreadsheetId, d.replies[0].addSheet.properties.sheetId, onglet, colonnes);
            await prisma.$transaction([prisma.ligneSheets.deleteMany({ where: { tenantId, feuilleId: f.id } }), prisma.feuilleReleasit.update({ where: { id: f.id }, data: { onglet, entetes: colonnes } })]);
            f.onglet = onglet;
          }
          const ecrites = new Map((await prisma.ligneSheets.findMany({ where: { tenantId, feuilleId: f.id }, select: { commandeExpressId: true, empreinte: true } })).map((l) => [l.commandeExpressId, l.empreinte]));
          const aEcrire = commandes.filter((c) => feuillesPour(lues, c).includes(f) || ecrites.has(c.id)).map((c) => { const valeurs = ligneFeuille(c.ligne, colonnes); return { id: c.id, numero: c.ligne.numero, valeurs, empreinte: empreinteLigne(valeurs) }; }).filter((x) => ecrites.get(x.id) !== x.empreinte);
          if (aEcrire.length) {
            token ??= await acces(tenantId);
            const lu = await google(token, `/${f.spreadsheetId}/values/${encodeURIComponent(plage(f.onglet, "A:A"))}`);
            const rang = new Map<string, number>((lu.values ?? []).map((v: unknown[], i: number) => [String(v[0] ?? ""), i + 1]));
            const fin = lettre(colonnes.length - 1);
            const maj = aEcrire.filter((x) => rang.has(x.numero)), neuves = aEcrire.filter((x) => !rang.has(x.numero) && !ecrites.has(x.id)), supprimees = aEcrire.filter((x) => !rang.has(x.numero) && ecrites.has(x.id));
            if (maj.length) await google(token, `/${f.spreadsheetId}/values:batchUpdate`, { corps: { valueInputOption: "RAW", data: maj.map((x) => ({ range: plage(f.onglet, `A${rang.get(x.numero)}:${fin}${rang.get(x.numero)}`), values: [x.valeurs] })) } });
            if (neuves.length) await google(token, `/${f.spreadsheetId}/values/${encodeURIComponent(plage(f.onglet, `A1:${fin}1`))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { corps: { values: neuves.map((x) => x.valeurs) } });
            for (const x of [...maj, ...neuves, ...supprimees]) await prisma.ligneSheets.upsert({ where: { feuilleId_commandeExpressId: { feuilleId: f.id, commandeExpressId: x.id } }, create: { tenantId, feuilleId: f.id, commandeExpressId: x.id, empreinte: x.empreinte }, update: { empreinte: x.empreinte } });
            ajoutees += neuves.length; modifiees += maj.length;
          }
          if (f.erreur) await prisma.feuilleReleasit.update({ where: { id: f.id }, data: { erreur: null } });
        } catch (e) {
          if (e instanceof ErreurSheets && e.reconnecter) throw e;
          await prisma.feuilleReleasit.update({ where: { id: f.id }, data: { erreur: (e instanceof Error ? e.message : "Erreur").slice(0, 200) } });
        }
      }
      if (!(await prisma.commande.count({ where: { tenantId, canal: { not: "pos" }, createdAt: { gte: debut } } }))) break;
    }
  } catch (e) {
    erreur = (e instanceof Error ? e.message : "Erreur").slice(0, 200);
    reconnecter = e instanceof ErreurSheets && e.reconnecter;
  } finally {
    await prisma.connexionSheets.updateMany({ where: { tenantId }, data: { verrouAt: null, erreur, ...(erreur ? {} : { synchroAt: new Date() }), ...(reconnecter && { actif: false }) } });
  }
  return { ajoutees, modifiees };
}

/** Tâche planifiée : toutes les boutiques reliées. */
export async function passeSheets() {
  if (!sheetsConfigure()) return { boutiques: 0 };
  const liste = await prisma.connexionSheets.findMany({ where: { actif: true }, select: { tenantId: true }, orderBy: { synchroAt: { sort: "asc", nulls: "first" } }, take: 40 });
  const fin = Date.now() + 25_000;
  let boutiques = 0;
  for (const c of liste) { if (Date.now() > fin) break; await synchroniserSheets(c.tenantId).catch(() => null); boutiques++; }
  return { boutiques };
}

export async function delierCompte(tenantId: string) {
  const c = await prisma.connexionSheets.findUnique({ where: { tenantId } });
  const r = c && dechiffrer(c.jeton);
  if (r) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: r }), signal: AbortSignal.timeout(8000) }).catch(() => null);
  // Les feuilles restent chez le marchand ; AXSO oublie l'accès et le suivi des lignes.
  await prisma.$transaction([prisma.ligneSheets.deleteMany({ where: { tenantId } }), prisma.feuilleReleasit.deleteMany({ where: { tenantId } }), prisma.connexionSheets.deleteMany({ where: { tenantId } })]);
}
