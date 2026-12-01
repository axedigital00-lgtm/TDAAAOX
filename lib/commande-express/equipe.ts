// Centre de confirmation : tourniquet (chaque commande attribuée à un agent, à tour de rôle) et scripts d'appel.
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const schemaEquipe = z.object({
  tourniquet: z.object({ actif: z.boolean(), agents: z.array(z.string().max(40)).max(30) }).default({ actif: false, agents: [] }),
  scripts: z.array(z.object({ titre: z.string().trim().min(1).max(60), texte: z.string().trim().min(5).max(1500) })).max(8).default([]),
});
export type Equipe = z.infer<typeof schemaEquipe>;
export const SCRIPT_DEFAUT = { titre: "Confirmation", texte: "Bonjour {client}, ici {boutique}. Vous avez commandé {produits} pour {total}, à payer à la livraison à {ville}. C'est bien pour vous ? Quel jour vous arrange pour la livraison ?" };
export const lireEquipe = (brut: unknown): Equipe => { const r = schemaEquipe.safeParse(brut ?? {}); return r.success ? r.data : schemaEquipe.parse({}); };
export const remplirScript = (texte: string, v: Record<"client" | "boutique" | "produits" | "total" | "ville" | "numero", string>) => texte.replace(/\{(client|boutique|produits|total|ville|numero)\}/g, (_, k: keyof typeof v) => v[k] ?? "");

/** Agent suivant. `tour` est incrémenté en base : deux commandes simultanées ne tombent pas sur le même. */
export const agentDuTour = (agents: string[], tour: number): string | null => (agents.length ? agents[((tour % agents.length) + agents.length) % agents.length] : null);

/** Comptes qui peuvent confirmer des commandes : propriétaires et membres actifs. */
export async function agentsPossibles(tenantId: string) {
  const [p, m] = await Promise.all([
    prisma.proprietaireBoutique.findMany({ where: { tenantId }, select: { user: { select: { id: true, name: true, email: true } } } }),
    prisma.membreEquipe.findMany({ where: { tenantId, statut: "actif", userId: { not: null } }, select: { userId: true, nom: true } }),
  ]);
  const l = [...p.map((x) => ({ id: x.user.id, nom: x.user.name || x.user.email || "Propriétaire" })), ...m.map((x) => ({ id: x.userId!, nom: x.nom }))];
  return [...new Map(l.map((a) => [a.id, a])).values()];
}

export async function attribuer(tenantId: string, ficheId: string) {
  const r = await prisma.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { confirmation: true } });
  const e = lireEquipe(r?.confirmation);
  if (!e.tourniquet.actif) return;
  const presents = new Set((await agentsPossibles(tenantId)).map((a) => a.id));
  const agents = e.tourniquet.agents.filter((a) => presents.has(a)); // un membre suspendu ne reçoit plus rien
  if (!agents.length) return;
  const { tour } = await prisma.reglagesCommandeExpress.update({ where: { tenantId }, data: { tour: { increment: 1 } }, select: { tour: true } });
  await prisma.commandeExpress.updateMany({ where: { id: ficheId, tenantId }, data: { assigneA: agentDuTour(agents, tour - 1) } });
}
