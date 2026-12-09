// Achat de noms de domaine chez le registraire Name.com (API v4), pour le compte des marchands.
// Tous les appels au registraire passent par ce fichier. Identifiants : NAMECOM_USER et NAMECOM_TOKEN
// (NAMECOM_API=https://api.dev.name.com pour le bac à sable). Aucune marge AXSO pour l'instant :
// le marchand paie le prix du registraire converti en FCFA (arrondi à la centaine supérieure).
import { convertir } from "@/lib/paiements/commande-numerique";

export const registraireConfigure = () => Boolean(process.env.NAMECOM_USER && process.env.NAMECOM_TOKEN);
const base = () => (process.env.NAMECOM_API || "https://api.name.com").replace(/\/$/, "");

export class ErreurRegistraire extends Error { constructor(message: string, public status = 502) { super(message); } }

async function namecom<T>(chemin: string, init: { method?: string; corps?: unknown } = {}): Promise<T> {
  if (!registraireConfigure()) throw new ErreurRegistraire("L'achat de domaine n'est pas encore activé", 503);
  const r = await fetch(`${base()}/v4${chemin}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Basic ${btoa(`${process.env.NAMECOM_USER}:${process.env.NAMECOM_TOKEN}`)}`, "Content-Type": "application/json" },
    body: init.corps === undefined ? undefined : JSON.stringify(init.corps),
    cache: "no-store", signal: AbortSignal.timeout(20_000),
  });
  const d = await r.json().catch(() => ({})) as T & { message?: string; details?: string };
  if (!r.ok) throw new ErreurRegistraire(d.details || d.message || `Registraire indisponible (${r.status})`, r.status >= 500 ? 502 : 400);
  return d;
}

// Extensions proposées à la recherche, dans cet ordre.
export const EXTENSIONS = ["com", "shop", "store", "net", "online", "africa"];

export type OffreDomaine = { domaine: string; disponible: boolean; premium: boolean; prixUsd: number; renouvellementUsd: number; prixXaf: number; renouvellementXaf: number };

/** Prix en FCFA d'un montant du registraire (USD), arrondi à la centaine supérieure. */
export const enXaf = (usd: number, taux: Record<string, number>) => Math.ceil(convertir(usd, "USD", "XAF", taux) / 100) * 100;

/** Nom saisi → partie avant l'extension, nettoyée (« Ma Boutique.com » → « maboutique »). */
export function racineDomaine(saisie: string): string | null {
  const s = saisie.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/.]/)[0].replace(/[^a-z0-9-]/g, "").replace(/^-+|-+$/g, "");
  return s.length >= 2 && s.length <= 63 ? s : null;
}

/** Disponibilité et prix des domaines demandés (premium exclus de l'achat). */
export async function verifierDisponibilite(domaines: string[], taux: Record<string, number>): Promise<OffreDomaine[]> {
  const d = await namecom<{ results?: { domainName: string; purchasable?: boolean; premium?: boolean; purchasePrice?: number; renewalPrice?: number }[] }>("/domains:checkAvailability", { method: "POST", corps: { domainNames: domaines } });
  return (d.results ?? []).map((x) => ({
    domaine: x.domainName, disponible: !!x.purchasable && !x.premium, premium: !!x.premium,
    prixUsd: x.purchasePrice ?? 0, renouvellementUsd: x.renewalPrice ?? x.purchasePrice ?? 0,
    prixXaf: enXaf(x.purchasePrice ?? 0, taux), renouvellementXaf: enXaf(x.renewalPrice ?? x.purchasePrice ?? 0, taux),
  }));
}

export type ContactDomaine = { prenom: string; nom: string; societe?: string; adresse: string; ville: string; pays: string; telephone: string; email: string };

const contactNamecom = (c: ContactDomaine) => ({
  firstName: c.prenom, lastName: c.nom, companyName: c.societe ?? "", address1: c.adresse, city: c.ville, state: c.ville, zip: "00000",
  country: c.pays.toUpperCase(), phone: `+${c.telephone.replace(/\D/g, "").replace(/^(\d{3})/, "$1.")}`, email: c.email,
});

/** Enregistre le domaine au nom du marchand (protection Whois, sans renouvellement automatique chez le registraire). */
export async function enregistrerDomaine(domaine: string, prixUsd: number, contact: ContactDomaine, annees = 1) {
  const c = contactNamecom(contact);
  const d = await namecom<{ domain?: { domainName: string; expireDate?: string } }>("/domains", { method: "POST", corps: {
    domain: { domainName: domaine, privacyEnabled: true, autorenewEnabled: false, contacts: { registrant: c, admin: c, tech: c, billing: c } },
    purchasePrice: prixUsd, years: annees,
  } });
  return { expireLe: d.domain?.expireDate ? new Date(d.domain.expireDate) : null };
}

/** Fait pointer le domaine (racine et www) vers AXSO et ajoute la preuve de propriété _axso. */
export async function pointerVersAxso(domaine: string, cible: string, preuve: string) {
  for (const r of [{ host: "", type: "ANAME", answer: cible }, { host: "www", type: "CNAME", answer: cible }, { host: "_axso", type: "TXT", answer: preuve }]) {
    await namecom(`/domains/${encodeURIComponent(domaine)}/records`, { method: "POST", corps: { ...r, ttl: 300 } });
  }
}

export async function renouvelerDomaine(domaine: string, prixUsd: number, annees = 1) {
  const d = await namecom<{ domain?: { expireDate?: string } }>(`/domains/${encodeURIComponent(domaine)}:renew`, { method: "POST", corps: { purchasePrice: prixUsd, years: annees } });
  return { expireLe: d.domain?.expireDate ? new Date(d.domain.expireDate) : null };
}

/** Code de transfert : le marchand peut partir avec son domaine chez un autre registraire. */
export async function codeTransfert(domaine: string): Promise<string> {
  await namecom(`/domains/${encodeURIComponent(domaine)}:unlock`, { method: "POST", corps: {} }).catch(() => {});
  return (await namecom<{ authCode: string }>(`/domains/${encodeURIComponent(domaine)}:getAuthCode`)).authCode;
}
