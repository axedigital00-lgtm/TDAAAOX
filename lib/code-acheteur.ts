// Code à 6 chiffres par e-mail de l'espace client d'une boutique (acheteur, sans mot de passe).
// Partagé par la connexion de « Mon compte » (app/api/clients-acheteurs/connexion) et
// l'inscription newsletter des designs (app/api/storefront/[slug]/newsletter), qui confirme
// l'e-mail et connecte le client dans la foulée.
// Codes stockés dans CodeVerification, préfixés par boutique pour ne jamais se
// mélanger aux codes de double authentification des marchands.
import { NextResponse } from "next/server";
import { createHash, randomBytes, randomInt } from "crypto";
import { prisma } from "@/lib/prisma";
import { envoyerCodeAcheteur, hasResend } from "@/lib/email";

const DUREE_CODE_MS = 10 * 60 * 1000;
const MAX_ESSAIS = 5;
const MAX_CODES_PAR_HEURE = 5;

const empreinte = (code: string) => createHash("sha256").update(code + process.env.NEXTAUTH_SECRET).digest("hex");
// Colonne `code` = "<empreinte>:<essais ratés>" : le compteur limite les essais sans changer le schéma.
const lire = (v: string) => { const [h, n] = v.split(":"); return { h, essais: Number(n) || 0 }; };

export const INDISPONIBLE = "L'envoi du code par email n'est pas encore disponible. Ouvrez le lien de suivi reçu sur WhatsApp après votre commande pour la retrouver.";
const INDISPONIBLE_NEWSLETTER = "L'envoi du code par email n'est pas disponible pour le moment. Réessayez plus tard.";

export const emailValide = (s: unknown) => { const e = String(s ?? "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null; };

type Boutique = { id: string; nomBoutique: string };

/** Envoie un nouveau code (l'ancien n'est plus valable). Même réponse que l'e-mail ait des achats ou non. */
export async function demanderCode(tenant: Boutique, email: string, newsletter = false) {
  const indispo = newsletter ? INDISPONIBLE_NEWSLETTER : INDISPONIBLE;
  // Sans service d'envoi, ne pas annoncer un code qui n'arrivera jamais.
  if (!hasResend()) return NextResponse.json({ error: indispo, code: "envoi_indisponible" }, { status: 503 });
  const id = `acheteur:${tenant.id}:${email}`;
  const recents = await prisma.codeVerification.count({ where: { email: id, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
  if (recents >= MAX_CODES_PAR_HEURE) return NextResponse.json({ error: "Trop de demandes, réessayez dans une heure" }, { status: 429 });
  const nouveau = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await prisma.codeVerification.updateMany({ where: { email: id, utilise: false }, data: { utilise: true } });
  await prisma.codeVerification.create({ data: { email: id, code: `${empreinte(nouveau)}:0`, expireAt: new Date(Date.now() + DUREE_CODE_MS) } });
  if (!(await envoyerCodeAcheteur(email, nouveau, tenant.nomBoutique, newsletter).then(() => true, () => false))) {
    return NextResponse.json({ error: indispo, code: "envoi_indisponible" }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}

/**
 * Vérifie le code puis ouvre la session de l'espace client (token 30 jours, gardé par le
 * navigateur dans localStorage `axso_buyer_token_<slug>`). `newsletter` : l'e-mail, ainsi
 * prouvé, rejoint les clients du marchand (« Abonné newsletter » s'il n'y était pas).
 */
export async function verifierCode(tenant: Boutique, email: string, code: unknown, newsletter = false) {
  const id = `acheteur:${tenant.id}:${email}`;
  const enCours = await prisma.codeVerification.findFirst({ where: { email: id, utilise: false, expireAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!enCours) return NextResponse.json({ error: "Code expiré, demandez-en un nouveau" }, { status: 401 });
  const { h, essais } = lire(enCours.code);
  if (h !== empreinte(String(code).trim())) {
    const restants = MAX_ESSAIS - essais - 1;
    await prisma.codeVerification.update({ where: { id: enCours.id }, data: restants > 0 ? { code: `${h}:${essais + 1}` } : { utilise: true } });
    return NextResponse.json({ error: restants > 0 ? "Code incorrect" : "Trop d'essais, demandez un nouveau code" }, { status: 401 });
  }
  await prisma.codeVerification.update({ where: { id: enCours.id }, data: { utilise: true } });

  if (newsletter) await prisma.client.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email } },
    create: { tenantId: tenant.id, email, nom: "Abonné newsletter" },
    update: {}, // déjà client : rien à changer
  });
  const token = randomBytes(32).toString("hex"), tokenExpire = new Date(Date.now() + 30 * 24 * 3600_000);
  const [derniere, client] = await Promise.all([
    prisma.commande.findFirst({ where: { tenantId: tenant.id, clientEmail: email }, orderBy: { createdAt: "desc" }, select: { clientNom: true, clientTelephone: true } }),
    prisma.client.findFirst({ where: { tenantId: tenant.id, email }, select: { id: true } }),
  ]);
  const compte = await prisma.compteAcheteur.upsert({
    where: { tenantId_email: { tenantId: tenant.id, email } },
    update: { token, tokenExpire, ...(client ? { clientId: client.id } : {}) },
    create: { tenantId: tenant.id, email, nom: derniere?.clientNom || email.split("@")[0], telephone: derniere?.clientTelephone ?? null, token, tokenExpire, clientId: client?.id ?? null },
  });
  return NextResponse.json({ ok: true, token, compte: { id: compte.id, email: compte.email, nom: compte.nom } });
}
