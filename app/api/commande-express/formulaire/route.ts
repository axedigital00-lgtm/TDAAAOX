// Éditeur du formulaire Releasit COD AXSO : formulaire de la boutique (et test A/B), ou formulaire propre
// à un produit (?produitId=…) qui remplace celui de la boutique sur sa fiche. DELETE ?produitId : retour au défaut.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { lireFormulaire, LIBELLES_DEFAUT, MODELES, schemaFormulaire } from "@/lib/commande-express/formulaire";

const schemaAb = z.object({ actif: z.boolean(), texteB: z.string().trim().min(2).max(40) });

async function produitDeLaBoutique(tenantId: string, id: string | null) {
  if (!id) return null;
  return prisma.produit.findFirst({ where: { id, tenantId }, select: { id: true, nom: true } });
}

export async function GET(req: NextRequest) {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  const produit = await produitDeLaBoutique(c.tenantId, req.nextUrl.searchParams.get("produitId"));
  const [r, propre, produits, propres] = await Promise.all([
    prisma.reglagesCommandeExpress.findUnique({ where: { tenantId: c.tenantId } }),
    produit ? prisma.formulaireProduitReleasit.findUnique({ where: { tenantId_produitId: { tenantId: c.tenantId, produitId: produit.id } } }) : null,
    prisma.produit.findMany({ where: { tenantId: c.tenantId, actif: true, type: { in: ["physique", "dropshipping"] } }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 300 }),
    prisma.formulaireProduitReleasit.findMany({ where: { tenantId: c.tenantId }, select: { produitId: true } }),
  ]);
  return NextResponse.json({
    produit, propre: !!propre,
    formulaire: lireFormulaire(propre?.formulaire ?? r?.formulaire, r?.demanderEmail ?? false),
    abTest: (r?.abTest as { actif?: boolean; texteB?: string; debut?: string } | null) ?? { actif: false, texteB: "" },
    reglages: { couleur: r?.couleur ?? "#0A1A33", texteBouton: r?.texteBouton ?? "Commander maintenant" },
    modeles: Object.entries(MODELES).map(([id, m]) => ({ id, ...m })), libellesDefaut: LIBELLES_DEFAUT,
    produits: produits.map((p) => ({ ...p, propre: propres.some((x) => x.produitId === p.id) })),
  });
}

export async function PATCH(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const b = await req.json().catch(() => ({}));
  const produit = await produitDeLaBoutique(c.tenantId, typeof b.produitId === "string" ? b.produitId : null);
  if (b.produitId && !produit) return NextResponse.json({ error: "Produit introuvable" }, { status: 404 });
  const f = b.formulaire !== undefined ? schemaFormulaire.safeParse(b.formulaire) : null;
  if (f && !f.success) return NextResponse.json({ error: f.error.issues[0]?.message ?? "Formulaire invalide" }, { status: 400 });

  if (produit) {
    if (!f) return NextResponse.json({ error: "Formulaire manquant" }, { status: 400 });
    await prisma.formulaireProduitReleasit.upsert({
      where: { tenantId_produitId: { tenantId: c.tenantId, produitId: produit.id } },
      create: { tenantId: c.tenantId, produitId: produit.id, formulaire: f.data as Prisma.InputJsonValue }, update: { formulaire: f.data as Prisma.InputJsonValue },
    });
    return NextResponse.json({ formulaire: lireFormulaire(f.data), propre: true });
  }

  const data: Prisma.ReglagesCommandeExpressUpdateInput = {};
  if (f?.success) {
    data.formulaire = f.data as Prisma.InputJsonValue;
    // Compatibilité : le champ e-mail du formulaire pilote aussi l'ancien réglage « Demander l'e-mail ».
    const email = f.data.champs.find((x) => x.cle === "email");
    if (email) data.demanderEmail = email.visible !== false;
  }
  if (b.abTest !== undefined) {
    const a = schemaAb.safeParse(b.abTest);
    if (!a.success) return NextResponse.json({ error: "Indiquez le texte du bouton B" }, { status: 400 });
    const avant = await prisma.reglagesCommandeExpress.findUnique({ where: { tenantId: c.tenantId }, select: { abTest: true } });
    const ancien = (avant?.abTest ?? {}) as { actif?: boolean; texteB?: string; debut?: string };
    // Un nouveau test (activation ou nouveau texte B) repart de zéro pour comparer à armes égales.
    const nouveau = a.data.actif && (!ancien.actif || ancien.texteB !== a.data.texteB);
    data.abTest = { ...a.data, debut: nouveau ? new Date().toISOString().slice(0, 10) : ancien.debut ?? new Date().toISOString().slice(0, 10) };
  }
  const r = await prisma.reglagesCommandeExpress.upsert({ where: { tenantId: c.tenantId }, create: { ...(data as Omit<Prisma.ReglagesCommandeExpressCreateInput, "tenantId">), tenantId: c.tenantId }, update: data });
  return NextResponse.json({ formulaire: lireFormulaire(r.formulaire, r.demanderEmail), abTest: r.abTest, propre: false });
}

export async function DELETE(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const produitId = req.nextUrl.searchParams.get("produitId") ?? "";
  await prisma.formulaireProduitReleasit.deleteMany({ where: { tenantId: c.tenantId, produitId } });
  return NextResponse.json({ ok: true });
}
