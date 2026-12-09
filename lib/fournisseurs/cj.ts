// Client CJdropshipping (API v2) — TOUS les appels à CJ passent par ce fichier.
// Doc officielle : https://developers.cjdropshipping.com/en/api/api2/api/auth.html et
// …/api/product.html (lue le 09/12/2026) :
// - POST authentication/getAccessToken { apiKey } → data { accessToken, accessTokenExpiryDate,
//   refreshToken, refreshTokenExpiryDate } ; 1 appel par seconde ; jetons valables 180 jours,
//   le même jeton est renvoyé pendant 24 h.
// - POST authentication/refreshAccessToken { refreshToken } → mêmes champs.
// - En-tête « CJ-Access-Token » sur les autres appels ; réponse { code: 200, result, message, data }.
// - GET product/variant/queryByVid?vid=…&features=enable_inventory → variantSellPrice (USD),
//   variantSku, variantNameEn, inventories[{ countryCode, totalInventory }].
// - GET product/query?pid= | productSku= | variantSku= → variants[{ vid, variantSku, variantSellPrice, inventories }].
// Limite : 1 requête par seconde et par compte → une pause entre deux appels.
// Pas d'accès base ici (testable avec un fetch simulé) : les jetons sont rendus à l'appelant.
import type { LecteurOffres, Offre } from "./regles";

const BASE = "https://developers.cjdropshipping.com/api2.0/v1/";
const MARGE_EXPIRATION = 3600_000; // on renouvelle une heure avant l'expiration

export interface JetonsCJ { accessToken: string; accessExp: number; refreshToken: string; refreshExp: number }
export interface VarianteCJ { vid: string; sku: string; nom: string; cout: number; stock: number | null }

export class ErreurCJ extends Error {
  status = 502;
  constructor(message: string, public code?: number) { super(`CJdropshipping : ${message}`); }
}

type Fetch = typeof fetch;
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function appel(f: Fetch, chemin: string, opts: { jeton?: string; corps?: unknown; params?: Record<string, string> } = {}) {
  const url = new URL(chemin, BASE);
  for (const [k, v] of Object.entries(opts.params ?? {})) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await f(url, {
      method: opts.corps ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(opts.jeton && { "CJ-Access-Token": opts.jeton }) },
      body: opts.corps ? JSON.stringify(opts.corps) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ErreurCJ("service injoignable, réessayez plus tard.");
  }
  const json = await res.json().catch(() => null) as { code?: number; message?: string; data?: any } | null;
  if (!res.ok || !json || json.code !== 200) throw new ErreurCJ(json?.message || `erreur HTTP ${res.status}`, json?.code);
  return json.data;
}

const date = (v: unknown, repli: number) => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? t : repli; };
function lireJetons(d: any, maintenant: number): JetonsCJ {
  if (!d?.accessToken) throw new ErreurCJ("aucun jeton d'accès reçu.");
  return {
    accessToken: d.accessToken,
    accessExp: date(d.accessTokenExpiryDate, maintenant + 86400_000),
    refreshToken: d.refreshToken ?? "",
    refreshExp: date(d.refreshTokenExpiryDate, maintenant + 86400_000),
  };
}

/** Jetons valides : ceux en main, sinon rafraîchis, sinon redemandés avec la clé API. */
export async function jetonsCJ(cle: string, actuels: JetonsCJ | null, f: Fetch = fetch, maintenant = Date.now()): Promise<JetonsCJ> {
  if (actuels && actuels.accessExp - MARGE_EXPIRATION > maintenant) return actuels;
  if (actuels?.refreshToken && actuels.refreshExp - MARGE_EXPIRATION > maintenant) {
    try { return lireJetons(await appel(f, "authentication/refreshAccessToken", { corps: { refreshToken: actuels.refreshToken } }), maintenant); }
    catch { /* jeton de rafraîchissement refusé : on repasse par la clé */ }
  }
  return lireJetons(await appel(f, "authentication/getAccessToken", { corps: { apiKey: cle } }), maintenant);
}

/** Erreur qui arrête tout le passage : réseau, ou jeton / clé refusés (codes 1600xxx). */
const bloquante = (e: unknown) => { const c = (e as ErreurCJ).code; return c === undefined || (c >= 1600000 && c < 1601000); };

const somme = (inv: unknown): number | null =>
  Array.isArray(inv) && inv.length ? inv.reduce((t, i) => t + (Number(i?.totalInventory) || 0), 0) : null;

function variante(v: any): VarianteCJ {
  return { vid: String(v.vid), sku: String(v.variantSku ?? ""), nom: String(v.variantNameEn ?? v.variantKey ?? v.variantSku ?? v.vid), cout: Number(v.variantSellPrice), stock: somme(v.inventories) };
}

/**
 * Connecteur CJ d'un marchand. `surJetons` reçoit les jetons à enregistrer quand ils changent.
 * Un jeton refusé en cours de route (codes 1600xxx) est redemandé une fois.
 */
export function connecteurCJ(cle: string, jetons: JetonsCJ | null, opts: { surJetons?: (j: JetonsCJ) => Promise<void> | void; fetch?: Fetch; pauseMs?: number } = {}) {
  const f = opts.fetch ?? fetch;
  const pause = opts.pauseMs ?? 1100;
  let courants = jetons;
  let premier = true;

  async function lire(chemin: string, params: Record<string, string>, reessai = true): Promise<any> {
    if (!premier) await attendre(pause);
    premier = false;
    const avant = courants;
    courants = await jetonsCJ(cle, courants, f);
    if (courants !== avant) await opts.surJetons?.(courants);
    try {
      return await appel(f, chemin, { jeton: courants.accessToken, params });
    } catch (e) {
      const code = (e as ErreurCJ).code ?? 0;
      if (reessai && code >= 1600000 && code < 1601000) { courants = null; return lire(chemin, params, false); }
      throw e;
    }
  }

  const lecteur: LecteurOffres & { chercher(saisie: string): Promise<VarianteCJ[]> } = {
    /** Coût (USD) et stock de chaque variante CJ (ref = vid). Une variante introuvable est ignorée. */
    async lireOffres(refs: string[]): Promise<Offre[]> {
      const offres: Offre[] = [];
      for (const vid of refs) {
        let d: any;
        try { d = await lire("product/variant/queryByVid", { vid, features: "enable_inventory" }); }
        catch (e) { if (bloquante(e)) throw e; continue; } // variante retirée chez CJ : on passe à la suivante
        const v = d && variante(d);
        if (v && v.cout > 0) offres.push({ ref: vid, cout: v.cout, devise: "USD", stock: v.stock });
      }
      return offres;
    },

    /** Variantes CJ d'une saisie du marchand : lien produit CJ, SKU produit, SKU variante ou vid. */
    async chercher(saisie: string): Promise<VarianteCJ[]> {
      const s = saisie.trim();
      const pid = s.match(/-p-([\w-]+)\.html/i)?.[1];
      const essais: Record<string, string>[] = pid ? [{ pid }] : [{ variantSku: s }, { productSku: s }, { pid: s }];
      for (const params of essais) {
        const d = await lire("product/query", params).catch((e) => { if ((e as ErreurCJ).code === undefined) throw e; return null; });
        const vs = Array.isArray(d?.variants) ? d.variants.map(variante).filter((v: VarianteCJ) => v.cout > 0) : [];
        if (vs.length) return params.variantSku ? vs.filter((v: VarianteCJ) => v.sku === s).concat(vs.filter((v: VarianteCJ) => v.sku !== s)) : vs;
      }
      if (pid) return [];
      // Dernier essai : la saisie est peut-être directement un vid.
      const d = await lire("product/variant/queryByVid", { vid: s, features: "enable_inventory" }).catch(() => null);
      return d?.vid ? [variante(d)] : [];
    },
  };
  return lecteur;
}
