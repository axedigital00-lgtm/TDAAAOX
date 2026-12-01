// Services & quotas : abonnement et plafond d'un service, relevé à la demande. Super-admin seulement.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSessionPour } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { releverService } from "@/lib/services-suivi/releves";
import { SERVICE } from "@/lib/services-suivi/regles";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("relever"), service: z.string().max(40) }),
  z.object({ action: z.literal("abonnement"), service: z.string().max(40), offre: z.string().trim().max(60).nullable(), prix: z.number().min(0).max(1e8).nullable(), devise: z.enum(["USD", "EUR", "XAF", "XOF"]), echeance: z.coerce.date().nullable(), plafond: z.number().positive().max(1e12).nullable() }),
]);

export async function POST(req: NextRequest) {
  const s = await getAdminSessionPour("integrations");
  if (!s || s.role !== "admin") return NextResponse.json({ error: "Action réservée au super-admin" }, { status: 403 });
  const r = schema.safeParse(await req.json().catch(() => null));
  if (!r.success || !SERVICE[r.data.service]) return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  const d = r.data;
  if (d.action === "relever") await releverService(d.service, true);
  else {
    const { action: _a, service, ...v } = d;
    // Nouvelle échéance : les rappels repartent.
    await prisma.etatService.upsert({ where: { service }, create: { service, ...v }, update: { ...v, rappelJours: null } });
  }
  return NextResponse.json({ ok: true });
}
