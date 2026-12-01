// Vérification du numéro par code WhatsApp (Releasit COD AXSO). Inactive sans les clés Meta. Si l'envoi
// échoue, la commande passe sans code : on ne perd jamais une vente pour une panne de Meta.
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { suivreFetch } from "@/lib/services-suivi/compteur";

const DUREE_MS = 10 * 60_000, ESSAIS_MAX = 5, ENVOIS_HEURE = 3;
export const codeConfigure = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_OTP_TEMPLATE);

export const empreinteCode = (tenantId: string, telephone: string, code: string) =>
  createHmac("sha256", process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "axso").update(`${tenantId}|${telephone}|${code}`).digest("hex");

async function envoyer(telephone: string, code: string): Promise<boolean> {
  try {
    const r = await suivreFetch("whatsapp", () => fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ messaging_product: "whatsapp", to: telephone.replace(/\D/g, ""), type: "template", template: {
        name: process.env.WHATSAPP_OTP_TEMPLATE, language: { code: "fr" },
        components: [{ type: "body", parameters: [{ type: "text", text: code }] }, { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] }],
      } }),
    }));
    return r.ok;
  } catch { return false; }
}

export type Verification = { suite: "passer"; verifiee: boolean } | { suite: "demander"; message: string };

/** Décide si la commande passe, ou si le formulaire doit demander le code (envoyé ici s'il le faut). */
export async function verifierNumero(p: { tenantId: string; telephone: string | null; code: unknown; renvoyer: boolean }): Promise<Verification> {
  if (!p.telephone) return { suite: "passer", verifiee: false };
  const maintenant = new Date();
  const actif = await prisma.codeCommandeWhatsapp.findFirst({ where: { tenantId: p.tenantId, telephone: p.telephone, utiliseAt: null, expireAt: { gt: maintenant } }, orderBy: { createdAt: "desc" } });
  const saisi = typeof p.code === "string" ? p.code.replace(/\D/g, "") : "";
  if (saisi && actif) {
    // L'essai est compté avant la comparaison : deux requêtes simultanées ne doublent pas les chances.
    const { count } = await prisma.codeCommandeWhatsapp.updateMany({ where: { id: actif.id, utiliseAt: null, essais: { lt: ESSAIS_MAX } }, data: { essais: { increment: 1 } } });
    if (!count) return { suite: "demander", message: "Trop d'essais : demandez un nouveau code" };
    if (timingSafeEqual(Buffer.from(empreinteCode(p.tenantId, p.telephone, saisi)), Buffer.from(actif.empreinte))) {
      await prisma.codeCommandeWhatsapp.update({ where: { id: actif.id }, data: { utiliseAt: maintenant } });
      return { suite: "passer", verifiee: true };
    }
    return { suite: "demander", message: "Code incorrect" };
  }
  if (actif && !p.renvoyer) return { suite: "demander", message: saisi ? "Code expiré" : "Entrez le code reçu sur WhatsApp" };
  const recents = await prisma.codeCommandeWhatsapp.count({ where: { tenantId: p.tenantId, telephone: p.telephone, createdAt: { gte: new Date(maintenant.getTime() - 3_600_000) } } });
  if (recents >= ENVOIS_HEURE) return { suite: "demander", message: "Trop de codes envoyés : réessayez dans une heure" };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  if (!(await envoyer(p.telephone, code))) return { suite: "passer", verifiee: false };
  await prisma.codeCommandeWhatsapp.create({ data: { tenantId: p.tenantId, telephone: p.telephone, empreinte: empreinteCode(p.tenantId, p.telephone, code), expireAt: new Date(maintenant.getTime() + DUREE_MS) } });
  return { suite: "demander", message: "Entrez le code reçu sur WhatsApp" };
}
