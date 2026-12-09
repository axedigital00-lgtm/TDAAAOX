// Pages du site AXSO (référencées par l'index /sitemap.xml).
import { DOSSIERS } from "@/lib/dossiers-fonctionnalites";
import { ARTICLES, GUIDES } from "@/lib/contenu-site";
import { reponseXml, xmlUrlset } from "@/lib/seo-boutique";

const BASE = process.env.NEXT_PUBLIC_APP_URL || "https://www.axsoafrica.com";

const PAGES = [
  "", "/fonctionnalites", "/themes", "/temoignages", "/affiliation", "/about", "/contact", "/boutiques",
  ...DOSSIERS.map(d => `/fonctionnalites/${d.slug}`),
  ...ARTICLES.map(a => `/blog/${a.slug}`),
  ...GUIDES.map(g => `/docs/${g.slug}`),
  "/inscription", "/inscription/livreur", "/tarifs", "/outils", "/transporteurs", "/entreprises", "/nouveautes", "/migration",
  "/blog", "/docs", "/tutorials", "/community", "/press", "/jobs",
  "/legal/cgu", "/legal/privacy", "/legal/cookies", "/legal/abonnements", "/legal/politique-prix",
];

export function GET() {
  return reponseXml(xmlUrlset(PAGES.map((p) => ({ loc: `${BASE}${p}` }))));
}
