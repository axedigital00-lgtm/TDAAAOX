// Changements de coût fournisseur : nouveaux prix en attente d'accord et historique.
// GET  ?fournisseurId= → { enAttente, historique }
// POST { action: "appliquer" | "ignorer", ids: string[] | "tous" } — l'accord du marchand.
import { NextResponse } from "next/server";
import { z } from "zod";
import { accesSourcing, erreur, journaliser, reponseErreur } from "@/lib/sourcing/acces";
import { appliquerChangements, ignorerChangements, listerChangements } from "@/lib/sync-fournisseurs";

export async function GET(req: Request) {
  const acces = await accesSourcing();
  if (acces instanceof NextResponse) return acces;
  return NextResponse.json(await listerChangements(acces.tenantId, new URL(req.url).searchParams.get("fournisseurId") ?? undefined));
}

const schema = z.object({ action: z.enum(["appliquer", "ignorer"]), ids: z.union([z.literal("tous"), z.array(z.string().min(1)).min(1).max(500)]) });

export async function POST(req: Request) {
  const acces = await accesSourcing();
  if (acces instanceof NextResponse) return acces;
  try {
    const { action, ids } = schema.parse(await req.json().catch(() => ({})));
    const r = action === "appliquer" ? await appliquerChangements(acces.tenantId, ids) : await ignorerChangements(acces.tenantId, ids);
    await journaliser(acces, `changements_prix_${action}`, undefined, { ids, ...r });
    return NextResponse.json(r);
  } catch (e) {
    if ((e as Error)?.name === "ZodError") return erreur("Demande invalide");
    return reponseErreur(e);
  }
}
