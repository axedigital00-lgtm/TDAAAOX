// Annuaire public des boutiques en ligne sur AXSO : relie les boutiques entre elles pour les moteurs
// (liens HTML réels) et les visiteurs. Seules les boutiques en ligne dont le marchand n'est pas sorti
// de l'annuaire (Tenant.annuaire, Ma boutique › Référencement) y figurent.
import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { seoPage, SITE_SEO } from "@/lib/seo";
import { adresse, texteSeo, imageAbsolue } from "@/lib/seo-boutique";
import { detectCategory, type CategoryType } from "@/lib/generate-store-config";
import { LIBELLES_CATEGORIES } from "@/lib/builder/operations/design";
import { AppelFinal, HeroPage, PageAxm, Section } from "@/components/marketing/site/Blocs";
import { getT } from "@/lib/i18n/serveur";

export const dynamic = "force-dynamic";

const PAR_PAGE = 24;
type Filtres = { secteur?: string; page?: string };

const lire = (f: Filtres) => ({
  secteur: f.secteur && f.secteur in LIBELLES_CATEGORIES ? (f.secteur as CategoryType) : null,
  page: Math.max(1, Number.parseInt(f.page ?? "1", 10) || 1),
});
const lien = (secteur: CategoryType | null, page = 1) => {
  const q = new URLSearchParams({ ...(secteur && { secteur }), ...(page > 1 && { page: String(page) }) }).toString();
  return `/boutiques${q ? `?${q}` : ""}`;
};

// Chaque page filtrée ou paginée est sa propre adresse canonique (contenu différent).
export async function generateMetadata({ searchParams }: { searchParams: Promise<Filtres> }): Promise<Metadata> {
  const { secteur, page } = lire(await searchParams);
  const base = seoPage("/boutiques");
  return { ...base, alternates: { canonical: `${SITE_SEO}${lien(secteur, page)}` } };
}

export default async function AnnuaireBoutiques({ searchParams }: { searchParams: Promise<Filtres> }) {
  const t = await getT();
  const { secteur, page } = lire(await searchParams);
  // ponytail: secteur déduit du texte libre Tenant.categorie, filtré en mémoire ; colonne indexée si l'annuaire dépasse quelques milliers de boutiques.
  const toutes = (await prisma.tenant.findMany({
    where: { statut: "active", annuaire: true },
    select: { slug: true, nomBoutique: true, description: true, metaDescription: true, logoUrl: true, categorie: true, adresse: true, pays: true, customDomain: true, domaineActifAt: true, sousDomaineAt: true },
    orderBy: { createdAt: "asc" },
  }).catch(() => [])).map((b) => ({ ...b, secteur: detectCategory(b.categorie || "") }));
  const secteurs = [...new Set(toutes.map((b) => b.secteur))].sort((a, b) => LIBELLES_CATEGORIES[a].localeCompare(LIBELLES_CATEGORIES[b], "fr"));
  const liste = secteur ? toutes.filter((b) => b.secteur === secteur) : toutes;
  const pages = Math.max(1, Math.ceil(liste.length / PAR_PAGE));
  const affichees = liste.slice((page - 1) * PAR_PAGE, page * PAR_PAGE);
  const puce = (actif: boolean) => ({ padding: "8px 16px", borderRadius: 999, fontSize: 14, textDecoration: "none", color: actif ? "#000" : "#fff", background: actif ? "#fff" : "#111", boxShadow: "inset 0 0 0 1px var(--m-line)" });

  return <PageAxm>
    <HeroPage surtitre={t("Annuaire")} titre={t("Les boutiques en ligne créées avec AXSO.")} lead={t("Des commerçants de toute l'Afrique vendent ici : découvrez leurs boutiques et commandez directement chez eux.")} principal={{ label: t("Créer ma boutique"), href: "/inscription" }} />
    <Section serre>
      {secteurs.length > 1 && <nav aria-label={t("Secteurs")} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}>
        <Link href={lien(null)} style={puce(!secteur)}>{t("Toutes")}</Link>
        {secteurs.map((s) => <Link key={s} href={lien(s)} style={puce(secteur === s)}>{t(LIBELLES_CATEGORIES[s])}</Link>)}
      </nav>}
      {affichees.length === 0 ? <div className="axm-card"><h2 className="axm-h4">{t("Aucune boutique ici pour l'instant.")}</h2></div> : <div className="axx-index">
        {affichees.map((b) => {
          const resume = texteSeo(b.metaDescription || b.description, 140);
          return <a key={b.slug} href={adresse(b)} className="axx-lien" style={{ minHeight: 200 }}>
            {b.logoUrl && <img src={imageAbsolue(b.logoUrl)} alt="" loading="lazy" width={48} height={48} style={{ width: 48, height: 48, objectFit: "contain", borderRadius: 10, background: "#fff" }} />}
            <b>{b.nomBoutique}</b>
            <small>{t(LIBELLES_CATEGORIES[b.secteur])}{b.adresse && b.adresse.length <= 40 ? ` · ${b.adresse}` : ""}</small>
            {resume && <span>{resume}</span>}
            <em>{t("Visiter la boutique")} →</em>
          </a>;
        })}
      </div>}
      {pages > 1 && <nav aria-label={t("Pages")} style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 28 }}>
        {page > 1 && <Link href={lien(secteur, page - 1)} rel="prev" style={puce(false)}>← {t("Précédente")}</Link>}
        <span style={{ ...puce(true), background: "transparent", color: "#fff" }}>{page} / {pages}</span>
        {page < pages && <Link href={lien(secteur, page + 1)} rel="next" style={puce(false)}>{t("Suivante")} →</Link>}
      </nav>}
    </Section>
    <AppelFinal titre={t("Votre boutique ici, gratuitement.")} lead={t("Créez votre boutique en quelques minutes : elle rejoint cet annuaire dès sa mise en ligne.")} principal={{ label: t("Créer ma boutique"), href: "/inscription" }} secondaire={{ label: t("Voir les tarifs"), href: "/tarifs" }} />
  </PageAxm>;
}
