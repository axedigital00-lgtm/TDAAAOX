import { prisma } from "./prisma";
import { chiffreAffaires } from "./ventes";

export type TypeObjectif = "ca" | "commandes" | "clients" | "panier_moyen";

// Calcule la progression réelle d'un objectif depuis sa création jusqu'à
// maintenant — jamais stockée comme seule source de vérité (actuel n'est
// qu'un cache), toujours recalculée en direct pour éviter toute dérive.
export async function calculerProgression(params: {
  tenantId: string;
  type: string;
  depuis: Date;
}): Promise<number> {
  const { tenantId, type, depuis } = params;

  if (type === "clients") {
    return prisma.client.count({ where: { tenantId, createdAt: { gte: depuis } } });
  }

  const { ca, nb } = await chiffreAffaires({ tenantId, createdAt: { gte: depuis } });

  if (type === "commandes") return nb;
  if (type === "panier_moyen") return nb > 0 ? Math.round((ca / nb) * 100) / 100 : 0;
  // "ca" par défaut
  return ca;
}
