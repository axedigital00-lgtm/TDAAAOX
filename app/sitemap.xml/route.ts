// Plan du site principal (www.axsoafrica.com/sitemap.xml) : index qui référence les pages du site
// (/sitemap-pages.xml) et le plan de chaque boutique en ligne sur une adresse axsoafrica.com
// (la propriété de domaine axsoafrica.com dans Search Console couvre tous les sous-domaines).
// Les boutiques à domaine personnalisé ne sont pas listées : leur plan est annoncé par leur robots.txt.
import { prisma } from "@/lib/prisma";
import { adresse, PRODUITS_PAR_PLAN, reponseXml, xmlIndex } from "@/lib/seo-boutique";

export const dynamic = "force-dynamic";

const BASE = process.env.NEXT_PUBLIC_APP_URL || "https://www.axsoafrica.com";

export async function GET() {
  // Base indisponible : on sert au moins les pages du site.
  const [boutiques, comptes] = await Promise.all([
    prisma.tenant.findMany({ where: { statut: "active", OR: [{ customDomain: null }, { domaineActifAt: null }] }, select: { id: true, slug: true, customDomain: true, domaineActifAt: true, sousDomaineAt: true, updatedAt: true }, orderBy: { createdAt: "asc" } }).catch(() => []),
    prisma.produit.groupBy({ by: ["tenantId"], where: { actif: true, tenant: { statut: "active" } }, _count: { _all: true } }).catch(() => []),
  ]);
  const nb = new Map(comptes.map((c) => [c.tenantId, c._count._all]));
  const plans = boutiques.flatMap((b) => {
    const pages = Math.ceil((nb.get(b.id) ?? 0) / PRODUITS_PAR_PLAN);
    // Pas d'index imbriqué (non pris en charge par Google) : les grandes boutiques sont listées page par page.
    return pages > 1
      ? Array.from({ length: pages }, (_, i) => ({ loc: adresse(b, `/sitemap.xml?page=${i + 1}`), lastmod: b.updatedAt }))
      : [{ loc: adresse(b, "/sitemap.xml"), lastmod: b.updatedAt }];
  });
  return reponseXml(xmlIndex([{ loc: `${BASE}/sitemap-pages.xml` }, ...plans]));
}
