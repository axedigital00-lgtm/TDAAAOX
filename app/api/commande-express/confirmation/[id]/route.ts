// Enregistre le résultat d'un appel de confirmation et répercute la décision sur la commande
// (confirmée ou annulée) par le cycle de livraison habituel : stock, notifications, WhatsApp.
import { NextRequest, NextResponse, after } from "next/server";
import { contexteMarchand } from "@/lib/commande-express/acces";
import { enregistrerAppel } from "@/lib/commande-express/appel";
import { schemaAppel } from "@/lib/commande-express/confirmation";
import { envoyerAchatCommande } from "@/lib/commande-express/pixels-serveur";
import { synchroniserSheets } from "@/lib/commande-express/sheets";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await contexteMarchand("ecriture");
  if ("erreur" in c) return c.erreur;
  const { id } = await params;
  const lu = schemaAppel.safeParse(await req.json().catch(() => ({})));
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  const r = await enregistrerAppel({ tenantId: c.tenantId, ficheId: id, appel: lu.data, agent: { id: c.userId, nom: c.nom } });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  after(async () => {
    // Mode « Purchase à la confirmation » : la publicité n'apprend que des commandes réellement confirmées.
    if (lu.data.resultat === "confirmee") await envoyerAchatCommande(c.tenantId, r.ficheId, "confirmation").catch(() => null);
    await synchroniserSheets(c.tenantId).catch(() => null);
  });
  return NextResponse.json({ ok: true, statutConfirmation: r.statutConfirmation, tentatives: r.tentatives, statutCommande: r.statutCommande, avertissement: r.avertissement });
}
