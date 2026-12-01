// Éditeur du formulaire Releasit COD AXSO : lecture et enregistrement du formulaire et du test A/B.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { lireFormulaire, LIBELLES_DEFAUT, MODELES, schemaFormulaire } from "@/lib/commande-express/formulaire";

const schemaAb = z.object({ actif: z.boolean(), texteB: z.string().trim().min(2).max(40) });

/** Produit physique de la boutique, pour un formulaire qui lui est propre. */
const produitDe = (tenantId: string, id: string | null) => (id ? prisma.produit.findFirst({ where: { id, tenantId }, select: { id: true } }) : null);

export async function GET(req: NextRequest) {
  const c = await contexteMarchand("lecture");
  if ("erreur" in c) return c.erreur;
  const produitId = req.nextUrl.searchParams.get("produit");
  const [propre, produits, propres] = await Promise.all([
    produitId ? prisma.formulaireProduit.findUnique({ where: { tenantId_produitId: { tenantId: c.tenantId, produitId } } }) : null,
    prisma.produit.findMany({ where: { tenantId: c.tenantId, type: { in: ["physique", "dropshipping"] } }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 300 }),
    prisma.formulaireProduit.findMany({ where: { tenantId: c.tenantId }, select: { produitId: true } }),
  ]);
  const r = await prisma.reglagesCommandeExpress.findUnique({ where: { tenantId: c.tenantId } });
  return NextResponse.json({
    formulaire: lireFormulaire(propre?.formulaire ?? r?.formulaire, r?.demanderEmail ?? false),
    propre: !!propre, produits: produits.map((p) => ({ ...p, propre: propres.some((x) => x.produitId === p.id) })),
    abTest: (r?.abTest as { actif?: boolean; texteB?: string; debut?: string } | null) ?? { actif: false, texteB: "" },
    reglages: { couleur: r?.couleur ?? "#0A1A33", texteBouton: r?.texteBouton ?? "Commander maintenant" },
    modeles: Object.entries(MODELES).map(([id, m]) => ({ id, ...m })), libellesDefaut: LIBELLES_DEFAUT,
  });
}

export async function PATCH(req: NextRequest) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const b = await req.json().catch(() => ({}));
  const data: Prisma.ReglagesCommandeExpressUpdateInput = {};
  // Formulaire d'un produit : enregistré à part, ou retiré pour revenir à celui de la boutique.
  if (typeof b.produitId === "string" && b.produitId) {
    if (!(await produitDe(c.tenantId, b.produitId))) return NextResponse.json({ error: "Produit introuvable" }, { status: 404 });
    if (b.retirer === true) {
      await prisma.formulaireProduit.deleteMany({ where: { tenantId: c.tenantId, produitId: b.produitId } });
      return NextResponse.json({ ok: true });
    }
    const f = schemaFormulaire.safeParse(b.formulaire);
    if (!f.success) return NextResponse.json({ error: f.error.issues[0]?.message ?? "Formulaire invalide" }, { status: 400 });
    const formulaire = f.data as Prisma.InputJsonValue;
    await prisma.formulaireProduit.upsert({ where: { tenantId_produitId: { tenantId: c.tenantId, produitId: b.produitId } }, create: { tenantId: c.tenantId, produitId: b.produitId, formulaire }, update: { formulaire } });
    return NextResponse.json({ ok: true });
  }
  if (b.formulaire !== undefined) {
    const f = schemaFormulaire.safeParse(b.formulaire);
    if (!f.success) return NextResponse.json({ error: f.error.issues[0]?.message ?? "Formulaire invalide" }, { status: 400 });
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
  return NextResponse.json({ formulaire: lireFormulaire(r.formulaire, r.demanderEmail), abTest: r.abTest });
}
