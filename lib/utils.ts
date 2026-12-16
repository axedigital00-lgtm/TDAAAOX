// Utilitaires globaux Axso
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Formater un montant avec la devise africaine
export function formatMontant(montant: number, devise: string = "XAF"): string {
  const localeMap: Record<string, string> = {
    XAF: "fr-CM",
    XOF: "fr-SN",
    GHS: "en-GH",
    NGN: "en-NG",
    KES: "en-KE",
    MAD: "fr-MA",
    EUR: "fr-FR",
    USD: "en-US",
  };
  const locale = localeMap[devise] || "fr-FR";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: devise,
    maximumFractionDigits: 0,
  }).format(montant);
}

// Suffixe aléatoire lisible : ni 0/O ni 1/I/L, pour être dicté ou recopié sans erreur.
const ALPHABET_NUMERO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
function suffixeAleatoire(longueur: number): string {
  const octets = new Uint8Array(longueur);
  globalThis.crypto.getRandomValues(octets);
  return Array.from(octets, (o) => ALPHABET_NUMERO[o % ALPHABET_NUMERO.length]).join("");
}

// Générer un numéro de commande unique : AX-20261011-K7M2QD.
// Commande.numero est unique sur TOUTE la plateforme : 6 caractères tirés parmi
// 31 donnent ~887 millions de numéros par jour (l'ancien tirage n'en avait que
// 9 000, et se heurtait dès quelques centaines de commandes par jour). Une
// collision reste possible en théorie : la caisse rejoue alors la vente avec un
// nouveau numéro (avecRepriseCollision, lib/pos/idempotence.ts).
export function genererNumeroCommande(): string {
  const yyyymmdd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `AX-${yyyymmdd}-${suffixeAleatoire(6)}`;
}

// Numéro de facture : FAC-2026-0042-7KQ2M. `sequence` = rang de la facture dans
// la boutique (nombre de factures + 1), lisible par le marchand. Facture.numero
// étant unique sur toute la plateforme, le suffixe distingue les boutiques : sans
// lui, la facture n°1 de la deuxième boutique échouait (« Unique constraint
// failed on numero ») et la vente restait sans facture.
export function genererNumeroFacture(sequence: number): string {
  return `FAC-${new Date().getFullYear()}-${String(sequence).padStart(4, "0")}-${suffixeAleatoire(5)}`;
}

// Slugifier un texte français
/** Échappe un texte pour du HTML (contenu et attributs entre guillemets). */
export const echapperHtml = (t: string) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Minuscules sans accents (recherches tolérantes). */
export const sansAccents = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Tronquer un texte
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength) + "…";
}

// Calculer le pourcentage de remise
export function pourcentageRemise(prix: number, prixCompare: number): number {
  if (!prixCompare || prixCompare <= prix) return 0;
  return Math.round(((prixCompare - prix) / prixCompare) * 100);
}

// Formater une date en français
export function formatDate(date: Date | string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(date));
}

// Formater une date relative (il y a X jours)
export function dateRelative(date: Date | string): string {
  const now = new Date();
  const d = new Date(date);
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffH = Math.floor(diffMin / 60);
  const diffJ = Math.floor(diffH / 24);

  if (diffMin < 1) return "À l'instant";
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  if (diffH < 24) return `Il y a ${diffH}h`;
  if (diffJ < 7) return `Il y a ${diffJ}j`;
  return formatDate(date);
}

// Initiales d'un nom
export function initiales(nom: string): string {
  return nom
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

// Lien YouTube/Vimeo → adresse du lecteur intégrable (un lien « watch » ou
// « vimeo.com/123 » refuse de s'afficher dans une iframe) ; null pour un
// fichier vidéo (mp4…) à lire avec <video>.
export function urlVideoIntegree(url: string, autoplay = false): string | null {
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}${autoplay ? "?autoplay=1&mute=1" : ""}`;
  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}${autoplay ? "?autoplay=1&muted=1" : ""}`;
  return null;
}

// Lien d'un bloc, d'un bouton ou d'un élément → adresse réelle dans la vitrine. Comme Shopify,
// le lien garde une destination de la boutique (« / » pour l'accueil, « /contact »,
// « /collections/ete » ; ancien format sans « / » : « contact ») qui suit le slug. Rendue en
// /nom/… : marche partout (en local, sur axsoafrica.com/nom, et sur nom.axsoafrica.com où
// proxy.ts la ramène à /…). Normalisé au rendu, sans toucher aux données : un ancien lien
// « /nom/contact » ou « https://axsoafrica.com/nom/contact » (ou nom.axsoafrica.com/contact)
// mène au même endroit. Autre site, ancre, mailto:, tel: restent tels quels.
export function hrefBoutique(slug: string, lien?: string | null): string | undefined {
  let l = lien?.trim();
  if (!l) return undefined;
  const absolu = /^https?:\/\/([^/?#]+)(.*)$/i.exec(l);
  if (absolu) {
    const hote = absolu[1].toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
    const axso = new Set(["axsoafrica.com", "localhost", DOMAINE_AXSO.split(":")[0]].filter(Boolean));
    const chemin = absolu[2] || "/";
    if ([...axso].some((d) => hote === `${slug}.${d}`)) l = chemin; // sous-domaine de la boutique
    else if (axso.has(hote) && new RegExp(`^/${slug}(?:[/?#]|$)`).test(chemin)) return chemin; // ancien format axsoafrica.com/nom/…
    else return l;
  }
  if (/^([a-z][a-z0-9+.-]*:|#|\/\/|\/(api|_next)\/)/i.test(l)) return l;
  const reste = l.replace(/^\//, "");
  if (new RegExp(`^${slug}(?:[/?#]|$)`).test(reste)) return `/${reste}`; // déjà /nom/…
  return `/${slug}${reste && !/^[?#]/.test(reste) ? "/" : ""}${reste}`;
}

// ── Adresse des boutiques : sous-domaine (modèle Shopify) — nom.axsoafrica.com ──
// Sur demande seulement (NEXT_PUBLIC_SOUS_DOMAINES=1), une fois le DNS générique *.domaine
// branché (Cloudflare + domaine générique dans Vercel). Sans lui, nom.axsoafrica.com ne
// répond pas : les liens et QR codes partaient dans le vide. Par défaut : domaine/nom.
const DOMAINE_AXSO = process.env.NEXT_PUBLIC_AXSO_DOMAIN || "";

/** Adresse publique du site (axsoafrica.com redirige vers www) ; l'adresse locale en développement. */
export const SITE_AXSO = "https://www.axsoafrica.com";
export const adresseSite = () => {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  return env?.includes("localhost") ? env.replace(/\/$/, "") : SITE_AXSO;
};
export const SOUS_DOMAINES_ACTIFS = process.env.NEXT_PUBLIC_SOUS_DOMAINES === "1" && !!DOMAINE_AXSO && !DOMAINE_AXSO.endsWith(".vercel.app") && !DOMAINE_AXSO.endsWith(".workers.dev");

/** "https://nom.axsoafrica.com" ; null quand les sous-domaines ne sont pas actifs. */
export function adresseBoutique(slug: string): string | null {
  if (!SOUS_DOMAINES_ACTIFS) return null;
  return `${DOMAINE_AXSO.startsWith("localhost") ? "http" : "https"}://${slug}.${DOMAINE_AXSO}`;
}

/**
 * Adresse publique d'une boutique (+ `chemin` « /produits/… » ou vide) — la référence pour tout lien
 * affiché, copié, partagé ou mis en QR code : domaine personnalisé actif, sinon nom.axsoafrica.com
 * une fois accepté par Vercel (Tenant.sousDomaineAt), sinon `origine`/nom (origine vide : lien
 * relatif, ex. en local). Côté serveur, lienBoutique() (lib/origine-site.ts) la remplit depuis la base.
 */
export function urlBoutique(
  t: { slug: string; sousDomaineAt?: unknown; customDomain?: string | null; domaineActifAt?: unknown },
  chemin = "",
  origine = "",
): string {
  if (t.customDomain && t.domaineActifAt) return `https://${t.customDomain}${chemin}`;
  const sousDomaine = t.sousDomaineAt ? adresseBoutique(t.slug) : null;
  return sousDomaine ? `${sousDomaine}${chemin}` : `${origine}/${t.slug}${chemin}`;
}

// Noms qu'une boutique ne peut pas prendre : sous-domaines techniques et premières
// pages du site (une boutique « blog » serait masquée par /blog).
export const SLUGS_RESERVES = new Set([
  "www", "app", "api", "admin", "dashboard", "mail", "smtp", "ftp", "cdn", "static", "assets", "status", "support", "help", "aide",
  "docs", "blog", "shop", "store", "boutique", "axso", "axsoafrica", "login", "register", "auth", "connexion", "inscription",
  "about", "affiliation", "affilie", "community", "contact", "entreprises", "fonctionnalites", "migration", "nouveautes", "jobs", "legal", "mon-espace-affilie", "press",
  "rejoindre", "suivi", "tarifs", "outils", "transporteur", "transporteurs", "r", "p", "temoignages", "themes", "tutorials", "livreur", "test", "dev", "staging", "preview",
  "oauth", // écran d'autorisation des IA externes (app/oauth)
  "scanner", // interface du téléphone-scanner de la caisse (app/scanner)
  "depot", // dépôt de fichiers d'un import IA (app/depot)
  "agence", // espace des agences de livraison (app/agence)
  "boutiques", // annuaire public des boutiques (app/boutiques)
]);

/** Un slug doit être une étiquette DNS valide (3 à 63 caractères) et ne pas être réservé. */
export function slugBoutiqueValide(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug) && !SLUGS_RESERVES.has(slug);
}

/** Boutique visée par nom.axsoafrica.com. Le DNS générique envoie tout ici : admin, api ou a.b ne sont jamais des boutiques. */
export function slugDeSousDomaine(hote: string, domaine: string): string | null {
  const h = hote.split(":")[0].toLowerCase(), d = domaine.split(":")[0].toLowerCase();
  if (!h.endsWith(`.${d}`)) return null;
  const slug = h.slice(0, -(d.length + 1));
  return slugBoutiqueValide(slug) ? slug : null;
}
