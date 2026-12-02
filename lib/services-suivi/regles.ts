// Services qui font tourner AXSO : catalogue, paliers d'alerte et échéances. Pur (tests/services-suivi.test.ts).
export interface Service { id: string; nom: string; famille: "IA" | "Hébergement" | "Données" | "Messages" | "Paiements" | "Autres"; role: string; variables: string[]; lien: string; periode: "jour" | "mois"; unite?: string; plafond?: number; secours?: string }

export const SERVICES: Service[] = [
  { id: "claude", nom: "Claude (Anthropic)", famille: "IA", role: "Stella et textes, en premier", variables: ["ANTHROPIC_API_KEY"], lien: "https://console.anthropic.com/settings/usage", periode: "mois", unite: "appels", secours: "Gemini puis Nemotron" },
  { id: "gemini", nom: "Google Gemini", famille: "IA", role: "Stella et textes, si Claude est épuisé", variables: ["GEMINI_API_KEY"], lien: "https://aistudio.google.com/usage", periode: "jour", unite: "appels", secours: "Nemotron (NVIDIA)" },
  { id: "gemini_voix", nom: "Gemini voix", famille: "IA", role: "Voix de Stella, voix off", variables: ["GEMINI_API_KEY"], lien: "https://aistudio.google.com/usage", periode: "jour", unite: "appels" },
  { id: "cloudflare_images", nom: "Cloudflare Workers AI", famille: "IA", role: "Images des boutiques et des produits", variables: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_AI_TOKEN"], lien: "https://dash.cloudflare.com/?to=/:account/ai/workers-ai", periode: "jour", unite: "unités", plafond: 9500, secours: "Pollinations, puis Gemini images, puis images de base des designs" },
  { id: "pollinations", nom: "Pollinations", famille: "IA", role: "Relais des images si Cloudflare est épuisé", variables: [], lien: "https://auth.pollinations.ai", periode: "jour", unite: "appels" },
  { id: "gemini_images", nom: "Gemini images", famille: "IA", role: "2e relais des images", variables: ["GEMINI_API_KEY"], lien: "https://aistudio.google.com/usage", periode: "jour", unite: "appels" },
  { id: "nvidia", nom: "NVIDIA Nemotron", famille: "IA", role: "Secours des textes, vérification des images", variables: ["NVIDIA_API_KEY"], lien: "https://build.nvidia.com", periode: "jour", unite: "appels" },
  { id: "deepseek", nom: "DeepSeek", famille: "IA", role: "Secours des textes, si sa clé est présente", variables: ["DEEPSEEK_API_KEY"], lien: "https://platform.deepseek.com/usage", periode: "jour", unite: "appels" },
  { id: "openai", nom: "OpenAI", famille: "IA", role: "Visuels payés en coins", variables: ["OPENAI_API_KEY"], lien: "https://platform.openai.com/usage", periode: "mois", unite: "appels" },
  { id: "higgsfield", nom: "Higgsfield", famille: "IA", role: "Images et vidéos de la page Médias", variables: ["HIGGSFIELD_API_KEY"], lien: "https://higgsfield.ai", periode: "mois" },
  { id: "neon", nom: "Neon", famille: "Données", role: "Base de données", variables: ["NEON_API_KEY", "NEON_PROJECT_ID"], lien: "https://console.neon.tech", periode: "mois", unite: "CU-h" },
  { id: "blob", nom: "Vercel Blob", famille: "Données", role: "Images et fichiers des boutiques", variables: ["BLOB_READ_WRITE_TOKEN"], lien: "https://vercel.com/dashboard/stores", periode: "mois", unite: "Go" },
  { id: "cloudflare_workers", nom: "Cloudflare Workers", famille: "Hébergement", role: "Hébergement du site et des boutiques", variables: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_ANALYTICS_TOKEN"], lien: "https://dash.cloudflare.com/?to=/:account/workers", periode: "jour", unite: "requêtes", plafond: 100_000 },
  { id: "vercel", nom: "Vercel", famille: "Hébergement", role: "Domaines, ancien hébergement", variables: ["VERCEL_API_TOKEN"], lien: "https://vercel.com/dashboard/usage", periode: "mois" },
  { id: "domaine", nom: "Domaine axsoafrica.com", famille: "Hébergement", role: "Adresse du site et des boutiques", variables: [], lien: "https://dash.cloudflare.com", periode: "mois" },
  { id: "resend", nom: "Resend", famille: "Messages", role: "E-mails", variables: ["RESEND_API_KEY"], lien: "https://resend.com/settings/usage", periode: "jour", unite: "e-mails" },
  { id: "whatsapp", nom: "WhatsApp (Meta)", famille: "Messages", role: "Notifications, relances et codes", variables: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"], lien: "https://business.facebook.com/wa/manage", periode: "jour", unite: "messages" },
  { id: "sms", nom: "Africa's Talking", famille: "Messages", role: "SMS", variables: ["AFRICASTALKING_USERNAME", "AFRICASTALKING_KEY"], lien: "https://account.africastalking.com", periode: "mois", unite: "SMS" },
  { id: "pawapay", nom: "Mobile Money", famille: "Paiements", role: "Paiement des produits numériques et abonnements", variables: ["PAWAPAY_API_TOKEN"], lien: "https://dashboard.pawapay.io", periode: "jour", unite: "appels" },
  { id: "google_sheets", nom: "Google Sheets", famille: "Autres", role: "Commandes Releasit dans les feuilles", variables: ["GOOGLE_SHEETS_CLIENT_ID", "GOOGLE_SHEETS_CLIENT_SECRET"], lien: "https://console.cloud.google.com/apis/dashboard", periode: "jour", unite: "appels" },
  { id: "taux", nom: "Taux de change", famille: "Autres", role: "Prix dans la devise du visiteur", variables: [], lien: "https://www.exchangerate-api.com", periode: "jour", unite: "appels" },
];
export const SERVICE = Object.fromEntries(SERVICES.map((s) => [s.id, s]));

export const jourUtc = (d = new Date()) => d.toISOString().slice(0, 10);
export const periodeDe = (s: Pick<Service, "periode">, d = new Date()) => (s.periode === "jour" ? jourUtc(d) : jourUtc(d).slice(0, 7));

/** Refus « quota » ou « à payer » d'un fournisseur, distinct d'une panne passagère. */
export function estQuota(statut: number | null, message = ""): boolean {
  if (statut === 402 || statut === 429) return true;
  return /RESOURCE_EXHAUSTED|quota|payment[_ ]required|insufficient[_ ](funds|quota|balance)|credit balance|billing|daily[_ ]quota|rate limit/i.test(message) && statut !== 500 && statut !== 503;
}

export type Palier = 0 | 70 | 90 | 100;
export const palier = (consomme: number | null, plafond: number | null): Palier =>
  consomme == null || !plafond ? 0 : consomme >= plafond ? 100 : consomme >= plafond * 0.9 ? 90 : consomme >= plafond * 0.7 ? 70 : 0;

/**
 * Faut-il prévenir ? Une alerte par palier et par période ; un palier plus haut prévient encore ; une
 * nouvelle période repart de zéro et annonce le retour à la normale après un épuisement.
 */
export function decisionAlerte(avant: { niveau: number; periode: string | null }, niveau: Palier, periode: string): "alerte" | "retour" | null {
  const meme = avant.periode === periode, ancien = meme ? avant.niveau : 0;
  if (niveau > ancien) return "alerte";
  if (!meme && avant.niveau === 100 && niveau === 0) return "retour";
  return null;
}

/** Rappels avant une échéance ou l'épuisement d'un quota, en heures : 7 jours, 3 jours, 1 heure, puis à terme. */
export const RAPPELS = [0, 1, 72, 168] as const;

/** Rappel à envoyer maintenant (en heures), une seule fois chacun ; null sinon. */
export function rappelAvant(cible: Date | null, dernier: number | null, maintenant = new Date()): number | null {
  if (!cible) return null;
  const heures = (cible.getTime() - maintenant.getTime()) / 3_600_000;
  const seuil = RAPPELS.find((r) => heures <= r);
  return seuil !== undefined && (dernier === null || seuil < dernier) ? seuil : null;
}
export const libelleRappel = (heures: number) => (heures === 0 ? "maintenant" : heures === 1 ? "dans 1 heure" : `dans ${heures / 24} jours`);

/** Début et fin (recharge) de la période en cours d'un service. */
export function bornesPeriode(s: Pick<Service, "periode">, m = new Date()): { debut: Date; fin: Date } {
  return s.periode === "jour"
    ? { debut: new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate())), fin: new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate() + 1)) }
    : { debut: new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), 1)), fin: new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1)) };
}

/**
 * Moment où le quota sera épuisé au rythme actuel ; null s'il se recharge avant, si rien n'est consommé
 * ou si c'est trop tôt pour juger (première heure, moins de 5 % utilisés).
 */
export function epuisementEstime(p: { consomme: number | null; plafond: number | null; debut: Date; fin: Date }, maintenant = new Date()): Date | null {
  const ecoule = maintenant.getTime() - p.debut.getTime();
  if (p.consomme == null || !p.plafond || ecoule < 3_600_000 || p.consomme < p.plafond * 0.05) return null;
  if (p.consomme >= p.plafond) return maintenant;
  const fin = maintenant.getTime() + ((p.plafond - p.consomme) / p.consomme) * ecoule;
  return fin < p.fin.getTime() ? new Date(fin) : null;
}

export type Feu = "vert" | "orange" | "rouge" | "gris";
/** Gris : pas configuré ou jamais utilisé. Rouge : épuisé, ou échecs majoritaires. */
export function feu(p: { configure: boolean; niveau: number; epuise: boolean; appels: number; echecs: number; erreur: string | null; echeanceJours: number | null }): Feu {
  if (p.epuise || p.niveau >= 100 || (p.echeanceJours !== null && p.echeanceJours <= 0)) return "rouge";
  if (p.appels >= 5 && p.echecs / p.appels > 0.5) return "rouge";
  if (!p.configure) return "gris";
  if (p.niveau >= 70 || p.erreur || (p.appels >= 5 && p.echecs / p.appels > 0.2) || (p.echeanceJours !== null && p.echeanceJours <= 7)) return "orange";
  return "vert";
}

export const enXaf = (prix: number | null, devise: string, tauxUsd: number) => (prix == null ? null : devise === "XAF" || devise === "XOF" ? prix : devise === "EUR" ? prix * 655.957 : prix * tauxUsd);
