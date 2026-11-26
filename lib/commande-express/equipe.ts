// Équipe de confirmation Releasit COD AXSO : attribution automatique des appels en tourniquet, scripts
// d'appel (par défaut et par produit), réputation partagée entre boutiques (option, comptes seulement).
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const schemaEquipe = z.object({ tourniquet: z.boolean(), agents: z.array(z.string().max(40)).max(50) });
export type Equipe = z.infer<typeof schemaEquipe> & { prochain?: number };
export const lireEquipe = (brut: unknown): Equipe => {
  const r = schemaEquipe.safeParse(brut);
  return r.success ? { ...r.data, prochain: Number((brut as { prochain?: number }).prochain) || 0 } : { tourniquet: false, agents: [], prochain: 0 };
};

/** Agent suivant du tourniquet (et l'index à garder pour le suivant). */
export function agentSuivant(e: Equipe): { agentId: string | null; prochain: number } {
  if (!e.tourniquet || !e.agents.length) return { agentId: null, prochain: e.prochain ?? 0 };
  const i = (e.prochain ?? 0) % e.agents.length;
  return { agentId: e.agents[i], prochain: (i + 1) % e.agents.length };
}

/** Attribue une commande Releasit au prochain agent (incrément atomique du pointeur). */
export async function attribuer(tenantId: string, ficheId: string) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.reglagesCommandeExpress.findUnique({ where: { tenantId }, select: { equipe: true } });
    const e = lireEquipe(r?.equipe);
    const { agentId, prochain } = agentSuivant(e);
    if (!agentId) return null;
    await tx.reglagesCommandeExpress.update({ where: { tenantId }, data: { equipe: { tourniquet: e.tourniquet, agents: e.agents, prochain } } });
    await tx.commandeExpress.update({ where: { id: ficheId }, data: { agentId } });
    return agentId;
  });
}

export const schemaScripts = z.object({ defaut: z.string().trim().max(2000).optional(), parProduit: z.record(z.string().max(40), z.string().trim().max(2000)).optional() });
export type Scripts = z.infer<typeof schemaScripts>;
export const lireScripts = (brut: unknown): Scripts => { const r = schemaScripts.safeParse(brut); return r.success ? r.data : {}; };

/** Script d'appel d'une commande : celui du premier produit qui en a un, sinon le script par défaut. */
export function scriptPour(s: Scripts, produitIds: string[]): string | null {
  for (const id of produitIds) if (s.parProduit?.[id]) return s.parProduit[id];
  return s.defaut || null;
}

/**
 * Réputation partagée : pour un numéro, combien d'AUTRES boutiques (ayant elles aussi choisi l'option)
 * l'ont signalé comme faux numéro ou ont vu la commande refusée. Ne renvoie qu'un nombre de boutiques :
 * aucune donnée d'une boutique n'est montrée à une autre.
 */
export async function signalementsAilleurs(tenantId: string, telephone: string | null): Promise<number> {
  if (!telephone) return 0;
  const participants = await prisma.reglagesCommandeExpress.findMany({ where: { reputationPartagee: true, tenantId: { not: tenantId } }, select: { tenantId: true } });
  if (!participants.length) return 0;
  const signales = await prisma.commandeExpress.findMany({
    where: { telephone, tenantId: { in: participants.map((p) => p.tenantId) }, statutConfirmation: { in: ["faux_numero", "annulee"] } },
    select: { tenantId: true }, distinct: ["tenantId"], take: 20,
  });
  return signales.length;
}
