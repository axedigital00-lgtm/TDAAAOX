// Partenaires Axso (Admin › Affiliés) : liens d'invitation Partenaire (créer, révoquer) et retrait du statut.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession, estAdminComplet } from "@/lib/admin-auth";
import { journaliser } from "@/lib/command-center/serveur";
import { CLE_LIENS_PARTENAIRE, liensPartenaire, nouveauCodePartenaire, type LienPartenaire } from "@/lib/parrainage";
import { prisma } from "@/lib/prisma";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("creer"), libelle: z.string().trim().max(80).default(""), usageUnique: z.boolean().default(false) }),
  z.object({ action: z.literal("revoquer"), code: z.string() }),
  z.object({ action: z.literal("retirer"), userId: z.string() }),
]);

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  if (!estAdminComplet(session)) return NextResponse.json({ error: "Lecture seule — réservé au super-admin" }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const d = p.data;

  if (d.action === "retirer") {
    const r = await prisma.codeParrain.updateMany({ where: { userId: d.userId, partenaire: true }, data: { partenaire: false } });
    if (!r.count) return NextResponse.json({ error: "Ce compte n'est pas Partenaire" }, { status: 404 });
    await journaliser(session, "partenaire.retirer", "CodeParrain", d.userId, { partenaire: true }, { partenaire: false });
    return NextResponse.json({ success: true });
  }

  const liens = await liensPartenaire();
  let lien: LienPartenaire | undefined;
  if (d.action === "creer") {
    lien = { code: nouveauCodePartenaire(), libelle: d.libelle, usageUnique: d.usageUnique, revoque: false, creeLe: new Date().toISOString() };
    liens.unshift(lien);
  } else {
    lien = liens.find((l) => l.code === d.code);
    if (!lien) return NextResponse.json({ error: "Lien introuvable" }, { status: 404 });
    lien.revoque = true;
  }
  await prisma.reglageAdmin.upsert({ where: { cle: CLE_LIENS_PARTENAIRE }, create: { cle: CLE_LIENS_PARTENAIRE, valeur: liens, majPar: session.email }, update: { valeur: liens, majPar: session.email } });
  await journaliser(session, `lien_partenaire.${d.action}`, "ReglageAdmin", lien.code, null, lien);
  return NextResponse.json({ success: true, lien });
}
