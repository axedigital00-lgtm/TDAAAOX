// Code de vérification WhatsApp avant une commande Releasit COD AXSO : toujours, au-dessus d'un montant,
// ou seulement pour un risque élevé. Code à 6 chiffres haché, valable 5 minutes, 5 essais, renvoi après 60 s.
// Si WhatsApp ne peut pas l'envoyer, la commande passe sans code : jamais de commande perdue.
// Envoi : modèle « authentication » approuvé par Meta (WHATSAPP_OTP_TEMPLATE), sinon message simple.
import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { envoyerWhatsApp } from "@/lib/whatsapp";
import { suivreFetch } from "@/lib/services-suivi/compteur";

export const schemaOtp = z.object({ actif: z.boolean(), seuil: z.number().min(0).max(100_000_000).default(0), siRisque: z.boolean().default(false) });
export type ReglagesOtp = z.infer<typeof schemaOtp>;
export const lireOtp = (brut: unknown): ReglagesOtp => { const r = schemaOtp.safeParse(brut); return r.success ? r.data : { actif: false, seuil: 0, siRisque: false }; };
export const whatsappDisponible = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);

const VALIDITE = 5 * 60_000, ESSAIS = 5, RENVOI = 60_000;
const hacher = (cle: string, code: string) => createHmac("sha256", [process.env.AXSO_CLE_CHIFFREMENT, process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET].find(Boolean) ?? "axso-dev").update(`otp:${cle}:${code}`).digest("hex");

/** Faut-il un code pour cette commande ? (sans seuil ni risque coché : toujours) */
export function codeRequis(o: ReglagesOtp, montant: number, score: number): boolean {
  if (!o.actif) return false;
  if (!o.seuil && !o.siRisque) return true;
  return (o.seuil > 0 && montant >= o.seuil) || (o.siRisque && score >= 60);
}

/** Numéro masqué pour l'écran du code (« +237 6•• ••• 322 »). */
export const masquer = (tel: string) => tel.replace(/^(\+\d{3}\s?\d)\d+(\d{3})$/, (_, a, b) => `${a}•• ••• ${b}`);

async function envoyer(telephone: string, code: string, boutique: string, tenantId: string): Promise<boolean> {
  const modele = process.env.WHATSAPP_OTP_TEMPLATE, token = process.env.WHATSAPP_TOKEN, phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (modele && token && phoneId) {
    try {
      const r = await suivreFetch("whatsapp", () => fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          messaging_product: "whatsapp", to: telephone.replace(/\D/g, ""), type: "template",
          template: { name: modele, language: { code: process.env.WHATSAPP_OTP_LANGUE || "fr" }, components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
          ] },
        }),
      }));
      return r.ok;
    } catch { return false; }
  }
  return envoyerWhatsApp(telephone, `${code} est votre code de confirmation pour votre commande chez ${boutique}. Il expire dans 5 minutes. Ne le partagez avec personne.`, tenantId).catch(() => false);
}

/** Envoie (ou renvoie après 60 s) un code pour ce formulaire. Faux si WhatsApp n'a pas pu l'envoyer. */
export async function envoyerCode(p: { tenantId: string; cle: string; telephone: string; boutique: string }) {
  const existant = await prisma.otpReleasit.findUnique({ where: { cle: p.cle } });
  if (existant && existant.tenantId !== p.tenantId) return { envoye: false };
  if (existant && !existant.verifieA && Date.now() - existant.createdAt.getTime() < RENVOI && existant.expireA > new Date()) return { envoye: true, deja: true };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const data = { tenantId: p.tenantId, telephone: p.telephone, codeHash: hacher(p.cle, code), essais: 0, expireA: new Date(Date.now() + VALIDITE), verifieA: null, createdAt: new Date() };
  await prisma.otpReleasit.upsert({ where: { cle: p.cle }, create: { cle: p.cle, ...data }, update: data });
  const envoye = await envoyer(p.telephone, code, p.boutique, p.tenantId);
  if (!envoye) await prisma.otpReleasit.delete({ where: { cle: p.cle } }).catch(() => {});
  return { envoye };
}

/** Vérifie le code saisi ; renvoie ok, ou la raison du refus. */
export async function verifierCode(tenantId: string, cle: string, code: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const o = await prisma.otpReleasit.findUnique({ where: { cle } });
  if (!o || o.tenantId !== tenantId) return { ok: false, erreur: "Demandez un nouveau code" };
  if (o.verifieA) return { ok: true };
  if (o.expireA < new Date()) return { ok: false, erreur: "Code expiré : demandez-en un nouveau" };
  // L'essai est compté avant la comparaison : des envois simultanés ne multiplient pas les chances.
  const { count } = await prisma.otpReleasit.updateMany({ where: { cle, essais: { lt: ESSAIS } }, data: { essais: { increment: 1 } } });
  if (!count) return { ok: false, erreur: "Trop d'essais : demandez un nouveau code" };
  if (hacher(cle, code.replace(/\D/g, "")) !== o.codeHash) {
    return { ok: false, erreur: `Code incorrect (${ESSAIS - o.essais - 1} essai(s) restant(s))` };
  }
  await prisma.otpReleasit.update({ where: { cle }, data: { verifieA: new Date() } });
  return { ok: true };
}

export const codeDejaVerifie = async (tenantId: string, cle: string) => !!(await prisma.otpReleasit.findFirst({ where: { cle, tenantId, verifieA: { not: null } }, select: { id: true } }));
