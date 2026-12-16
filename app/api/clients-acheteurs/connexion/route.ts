import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { demanderCode, emailValide, verifierCode } from "@/lib/code-acheteur";

// Espace client sans mot de passe, deux portes :
//  - lien personnel : le lien de suivi reçu après la commande (jeton secret) ouvre
//    CETTE commande seulement — rien à envoyer, marche sans service ;
//  - email : code à 6 chiffres reçu par email (lib/code-acheteur.ts).
// Un compte ne voit que les commandes de l'identifiant prouvé — jamais email +
// téléphone mêlés (sinon commander avec son email et le numéro d'un autre
// suffirait à voir les commandes de cet autre).

// POST /api/clients-acheteurs/connexion
// { slug, lien }         → lien personnel (jeton du lien de suivi) : ouvre la session directement
// { slug, email }        → envoie un code par email
// { slug, email, code }  → vérifie le code, ouvre la session (token 30 jours)
export async function POST(req: Request) {
  const { slug, email: brut, code, lien } = await req.json().catch(() => ({}));
  if (!slug) return NextResponse.json({ error: "Boutique introuvable" }, { status: 400 });

  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, nomBoutique: true } });
  if (!tenant) return NextResponse.json({ error: "Boutique introuvable" }, { status: 404 });

  if (lien) {
    // Jeton de 40 caractères aléatoires, connu du seul client (et du marchand) ; le livreur
    // ne le reçoit jamais (voir /api/commandes/[id]). Il n'ouvre QUE sa commande : un même
    // numéro de téléphone ne prouve rien (n'importe qui peut commander en COD avec le
    // numéro d'un autre) — l'historique complet passe par le code email.
    const commande = await prisma.commande.findFirst({ where: { tenantId: tenant.id, trackingToken: String(lien) }, select: { clientNom: true } });
    if (!commande) return NextResponse.json({ error: "Lien invalide ou expiré" }, { status: 404 });
    return NextResponse.json({ ok: true, token: `lien:${String(lien)}`, compte: { id: null, email: null, nom: commande.clientNom || "Client" } });
  }

  const email = emailValide(brut);
  if (!email) return NextResponse.json({ error: "Email invalide" }, { status: 400 });
  return code ? verifierCode(tenant, email, code) : demanderCode(tenant, email);
}
