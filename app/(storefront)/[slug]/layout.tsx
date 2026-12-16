import { Suspense } from "react";
import { cookies } from "next/headers";
import { auth } from "@/lib/auth";
import { BoutiqueNonPubliee } from "@/components/storefront/BoutiqueNonPubliee";
import { prisma } from "@/lib/prisma";
import { resolveConfigVitrine } from "@/lib/vitrine-design";
import { StorefrontTypography } from "@/components/storefront/StorefrontTypography";
import { FiltresCatalogue } from "@/components/storefront/FiltresCatalogue";
import { RechercheDesign } from "@/components/storefront/RechercheDesign";
import { MenuRailsDesign } from "@/components/storefront/MenuRailsDesign";
import { WidgetsDesign } from "@/components/storefront/WidgetsDesign";
import { DiaporamaDesign } from "@/components/storefront/DiaporamaDesign";
import { NavigationDesign } from "@/components/storefront/NavigationDesign";
import { NewsletterDesign } from "@/components/storefront/NewsletterDesign";
import { MenuVitrineProvider, PiedMenuVitrine } from "@/components/storefront/StorefrontNavbar";
import { zoneDe } from "@/lib/block-tree";
import { AnimationsDesign } from "@/components/storefront/AnimationsDesign";
import { StorefrontCustomCss } from "@/components/storefront/StorefrontCustomCss";
import { ElementsPagesVitrine } from "@/components/storefront/ElementsPagesVitrine";
import { StorefrontPopups } from "@/components/storefront/StorefrontPopups";
import { MetaPixel } from "@/components/storefront/MetaPixel";
import { listePixels } from "@/lib/pixels";
import { TikTokPixel } from "@/components/storefront/TikTokPixel";
import { SnapchatPixel } from "@/components/storefront/SnapchatPixel";
import { GoogleTagManager } from "@/components/storefront/GoogleTagManager";
import { CustomTrackingScripts } from "@/components/storefront/CustomTrackingScripts";
import { COOKIE_APERCU, lireJetonApercu } from "@/lib/builder/apercu";
import { AffiliationRefCapture } from "@/components/storefront/AffiliationRefCapture";
import { StorefrontPageView } from "@/components/storefront/StorefrontPageView";
import { DeviseVitrineProvider, PastillePaysDesign } from "@/components/storefront/DeviseVitrine";
import { deviseVisiteur, paysVisiteur } from "@/lib/devise-visiteur";
import { tauxDuJour } from "@/lib/taux-change";
import { ratioConversion } from "@/lib/devise-convert";
import { affichageVisiteur, lireMarches } from "@/lib/commerce/marches";
import { I18nProvider } from "@/components/I18nProvider";
import { getLangue, dico } from "@/lib/i18n/serveur";
import type { Metadata } from "next";
import { donneesBoutique, jsonLd } from "@/lib/seo-boutique";

// Titres des pages de boutique au nom de la boutique, sans le suffixe « | AXSO » du site.
export const metadata: Metadata = { title: { template: "%s", default: "Boutique" } };

interface Props {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}

export default async function StorefrontLayout(props: Props) {
  return (
    <I18nProvider langue={await getLangue()} dico={await dico("boutique")}>
      <ContenuVitrine {...props} />
    </I18nProvider>
  );
}

async function ContenuVitrine({ children, params }: Props) {
  const { slug } = await params;

  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: {
      marches: true,
      id: true, nomBoutique: true, themeId: true, themeConfig: true, statut: true, devise: true,
      metaPixelId: true, tiktokPixelId: true, snapPixelId: true, gtmId: true, trackingScripts: true,
      slug: true, customDomain: true, domaineActifAt: true, sousDomaineAt: true, description: true, logoUrl: true, telephone: true, whatsappNumero: true, adresse: true, pays: true,
    },
  });

  if (!tenant) return <>{children}</>;

  // Pas encore publiée : l'équipe connectée voit un message l'invitant à
  // publier (au lieu d'un 404) ; le public reçoit le 404 de la page.
  // Aperçu du Constructeur : le propriétaire voit sa boutique telle quelle
  // (même en brouillon), sans compter de visite ni déclencher pixels/popups.
  const jar = await cookies();
  // Aperçu du Constructeur, ou aperçu d'un brouillon IA pour CETTE boutique (lib/builder/apercu.ts) :
  // aucune visite comptée, aucun pixel ni script de suivi (le navigateur de vérification du Builder non plus).
  const apercu = jar.get("axso_apercu")?.value === "1" || lireJetonApercu(jar.get(COOKIE_APERCU)?.value) === tenant.id;
  if (tenant.statut !== "active") {
    const session = await auth();
    const proprietaire = (session?.user as any)?.tenantId === tenant.id;
    if (proprietaire && !apercu) return <BoutiqueNonPubliee nomBoutique={tenant.nomBoutique} />;
  }

  const cfg = await resolveConfigVitrine(tenant.themeId, tenant.id, (tenant.themeConfig as Record<string, any>) || {});
  const accent = cfg.colors?.accent ?? "#F5A623";
  // Design importé + panneau « Boutons et navigation » modifié : favoris, mega menu, en-tête transparent.
  const navDesign = cfg.builderCss && cfg.reglagesDesign?.navigation ? cfg.navigationStyle : undefined;
  const animDesign = cfg.builderCss && cfg.reglagesDesign?.animations ? cfg.animations : undefined;
  const collectionsMega = navDesign?.type === "mega"
    ? await prisma.collection.findMany({ where: { tenantId: tenant.id, actif: true }, select: { slug: true, nom: true, imageUrl: true }, orderBy: { createdAt: "asc" }, take: 12 })
    : [];

  // Menus du socle réglés par le Builder (themeConfig.navigation). Le pied n'est pas ajouté sous un pied de page de design.
  const navigation = ((cfg as any).navigation ?? (tenant.themeConfig as any)?.navigation ?? {}) as { principal?: { libelle: string; lien: string }[]; pied?: { titre: string; liens: { libelle: string; lien: string }[] }[] };
  const piedMenu = cfg.builderTree?.some((n) => zoneDe(n) === "footer") ? [] : (navigation.pied ?? []);

  const [deviseParDefaut, pays, taux] = await Promise.all([deviseVisiteur(tenant.devise), paysVisiteur(), tauxDuJour()]);
  const affichage = affichageVisiteur({ marches: lireMarches(tenant.marches), pays, deviseBoutique: tenant.devise, deviseParDefaut, ratioVers: (d) => ratioConversion(tenant.devise, d, taux) });
  return (
    <DeviseVitrineProvider devise={affichage.devise} pays={pays} deviseBoutique={tenant.devise} ratio={affichage.ratio} arrondi={affichage.arrondi}>
      <StorefrontTypography fonts={cfg.fonts} />
      <StorefrontCustomCss css={cfg.customCss} />
      <ElementsPagesVitrine slug={slug} elementsPages={cfg.elementsPages} />
      <div className="axs-store" style={{ display: "contents" }}>
        <MenuVitrineProvider menu={navigation.principal ?? []}>{children}</MenuVitrineProvider>
        {piedMenu.length > 0 && <PiedMenuVitrine slug={slug} colonnes={piedMenu} accent={accent} fond={cfg.colors.fond} texte={cfg.colors.texte} />}
      </div>
      <Suspense fallback={null}>
        <AffiliationRefCapture />
      </Suspense>
      <Suspense fallback={null}>
        <FiltresCatalogue />
      </Suspense>
      <RechercheDesign slug={slug} />
      <WidgetsDesign slug={slug} />
      {cfg.builderCss && <PastillePaysDesign />}
      {navDesign && (
        <NavigationDesign slug={slug} type={navDesign.type} favoris={!!navDesign.showWishlist} collections={collectionsMega}
          fondEntete={navDesign.style === "dark" ? "#111111" : navDesign.style === "light" ? "#FFFFFF" : cfg.colors.fond} accent={accent} texte={navDesign.style === "dark" ? "#FFFFFF" : cfg.colors.texte} />
      )}
      {/* Après NavigationDesign : son menu « Minimal » a la priorité sur le menu mobile. */}
      {cfg.builderCss && <MenuRailsDesign />}
      {cfg.builderCss && <DiaporamaDesign />}
      {animDesign && <AnimationsDesign animations={animDesign} />}
      {tenant.statut === "active" && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(donneesBoutique(tenant)) }} />}
      {!apercu && (
        <>
          <StorefrontPageView slug={slug} />
          {cfg.builderCss && <NewsletterDesign slug={slug} />}
          <StorefrontPopups slug={slug} accentColor={accent} />
          {tenant.metaPixelId && <MetaPixel pixelIds={listePixels(tenant.metaPixelId)} />}
          {tenant.tiktokPixelId && <TikTokPixel pixelIds={listePixels(tenant.tiktokPixelId)} />}
          {tenant.snapPixelId && <SnapchatPixel pixelIds={listePixels(tenant.snapPixelId)} />}
          {tenant.gtmId && <GoogleTagManager containerId={tenant.gtmId} />}
          {tenant.trackingScripts && <CustomTrackingScripts html={tenant.trackingScripts} />}
        </>
      )}
    </DeviseVitrineProvider>
  );
}
