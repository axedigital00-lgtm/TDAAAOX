// Stella reconnaît le produit (physique ou numérique) et propose son bouton d'achat et les informations
// à demander à la commande. GET ne change rien sur le produit ; seul l'accord du marchand (POST) applique.
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireNiveau } from "@/lib/permissions-server";
import { modifierProduit } from "@/lib/produits";
import { completionAuto } from "@/lib/llm-client";
import { TYPES_NUMERIQUES } from "@/lib/pricing";
import { filtrerReglages, nettoyerChamps, proposerReglages, type Reglages } from "@/lib/reglages-produit";

type Ctx = { params: Promise<{ id: string }> };
type Memo = Reglages & { decision?: "accepte" | "refuse" };

async function contexte(params: Ctx["params"]) {
  const session = await auth();
  const tenantId = (session?.user as any)?.tenantId as string | undefined;
  if (!session || !tenantId) return { refus: NextResponse.json({ error: "Non autorisé" }, { status: 401 }) };
  const refus = await requireNiveau(session, "produits", "ecriture");
  if (refus) return { refus: NextResponse.json({ error: refus.error }, { status: refus.status }) };
  const { id } = await params;
  const produit = await prisma.produit.findFirst({
    where: { id, tenantId },
    select: { id: true, nom: true, type: true, description: true, categorie: true, tags: true, texteBoutonAchat: true, champsCommande: true, variantes: { select: { nom: true } } },
  });
  if (!produit) return { refus: NextResponse.json({ error: "Produit introuvable" }, { status: 404 }) };
  return { tenantId, produit, cle: { tenantId_agentId_cle: { tenantId, agentId: "axia", cle: `reglages:${id}` } } };
}

async function reconnaitre(p: { nom: string; type: string; description: string | null; categorie: string | null; tags: string[]; variantes: { nom: string }[] }): Promise<Reglages> {
  const numerique = TYPES_NUMERIQUES.has(p.type);
  const secours = proposerReglages(p, numerique);
  try {
    const { text } = await completionAuto([
      { role: "system", content: `Tu règles la page d'achat d'un produit d'une boutique africaine. Réponds en JSON : {"bouton": string, "champs": [{"label": string, "type": "texte"|"telephone"|"choix", "requis": boolean, "options": string[]}], "raison": string}.
- bouton : texte du bouton d'achat, en français, 2 à 4 mots, adapté à CE produit, sans promesse ni prix.
- champs : 0 à 3 informations INDISPENSABLES pour préparer la commande (texte à graver, date du gâteau, modèle du téléphone, niveau…). Liste vide si rien n'est indispensable : chaque champ en trop fait perdre des ventes.
- Ne demande JAMAIS : nom, téléphone principal, e-mail, adresse, ville, quantité, paiement, mot de passe, pièce d'identité (déjà demandés ou interdits), ni ce que les variantes demandent déjà.
- raison : une phrase simple adressée au marchand (« C'est un…, donc… »).` },
      { role: "user", content: `Produit : ${p.nom}\nType : ${numerique ? `numérique (${p.type}), livré par e-mail` : "physique, livré"}\nCatégorie : ${p.categorie ?? "—"}\nMots-clés : ${p.tags.join(", ") || "—"}\nVariantes déjà demandées : ${[...new Set(p.variantes.map((v) => v.nom))].join(", ") || "aucune"}\nDescription : ${(p.description ?? "").slice(0, 800)}` },
    ], 600, true);
    const r = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const bouton = String(r.bouton ?? "").trim();
    if (!bouton || bouton.length > 32) return secours;
    return filtrerReglages({ bouton, champs: nettoyerChamps(r.champs, 3), raison: String(r.raison ?? "").trim().slice(0, 200) || secours.raison }, p);
  } catch {
    return secours; // IA indisponible : les règles suffisent
  }
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const c = await contexte(params);
  if ("refus" in c) return c.refus;
  const { tenantId, produit, cle } = c;
  // Déjà réglé par le marchand : rien à proposer.
  if (produit.texteBoutonAchat?.trim() || nettoyerChamps(produit.champsCommande).length) return NextResponse.json({ proposition: null });
  const memo = await prisma.agentMemory.findUnique({ where: cle, select: { valeur: true } });
  if (memo) {
    const m = JSON.parse(memo.valeur) as Memo;
    return NextResponse.json({ proposition: m.decision ? null : m });
  }
  const proposition = await reconnaitre(produit);
  const valeur = JSON.stringify(proposition);
  await prisma.agentMemory.upsert({ where: cle, create: { tenantId, agentId: "axia", cle: cle.tenantId_agentId_cle.cle, valeur }, update: { valeur } });
  return NextResponse.json({ proposition });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const c = await contexte(params);
  if ("refus" in c) return c.refus;
  const { tenantId, produit, cle } = c;
  const b = await req.json().catch(() => null);
  if (b?.decision !== "accepte" && b?.decision !== "refuse") return NextResponse.json({ error: "Format invalide" }, { status: 400 });
  // Ce que le marchand a vu (et parfois retouché) : jamais une proposition recalculée entre-temps.
  const bouton = String(b.bouton ?? "").trim().slice(0, 40), champs = nettoyerChamps(b.champs);
  if (b.decision === "accepte") await modifierProduit(tenantId, produit.id, { texteBoutonAchat: bouton || null, champsCommande: champs });
  const valeur = JSON.stringify({ bouton, champs, raison: "", decision: b.decision } satisfies Memo);
  await prisma.agentMemory.upsert({ where: cle, create: { tenantId, agentId: "axia", cle: cle.tenantId_agentId_cle.cle, valeur }, update: { valeur } });
  return NextResponse.json({ ok: true, bouton, champs });
}
