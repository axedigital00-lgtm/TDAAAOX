// Synchro des prix/stocks fournisseurs dropshipping (CJdropshipping, flux CSV) — lancée
// toutes les 5 minutes par le worker Cloudflare (vercel.json → cloudflare/worker.mjs, si
// AXSO_CRONS_ENABLED=1), protégée par CRON_SECRET (elle touche toutes les boutiques).
// Chaque passage traite un petit lot ; la suite est reprise au passage suivant.
// Stella et la fiche fournisseur appellent directement synchroniserFournisseurs().
import { NextResponse } from "next/server";
import { synchroniserFournisseurs } from "@/lib/sync-fournisseurs";

export const maxDuration = 60;

function autorise(req: Request) {
  const secret = process.env.CRON_SECRET;
  return !!secret && (req.headers.get("x-cron-secret") === secret || req.headers.get("authorization") === `Bearer ${secret}`);
}

export async function POST(req: Request) {
  if (!autorise(req)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  return NextResponse.json(await synchroniserFournisseurs(body.tenantId));
}

export async function GET(req: Request) {
  if (!autorise(req)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  return NextResponse.json(await synchroniserFournisseurs(new URL(req.url).searchParams.get("tenantId") ?? undefined));
}
