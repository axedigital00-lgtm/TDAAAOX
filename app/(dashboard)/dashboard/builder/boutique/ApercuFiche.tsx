"use client";

import { Suspense, useEffect, useState } from "react";
import type { ThemeConfig } from "@/lib/theme-config";
import { ProductPageClient, type ProductPageClientProps } from "@/components/storefront/ProductPageClient";
import { StorefrontTypography } from "@/components/storefront/StorefrontTypography";
import { ficheDuProduit } from "@/lib/fiche-produit";
import { create } from "zustand";
import { useT } from "@/components/I18nProvider";
import { lireReglagesPaiement } from "@/lib/paiement-pays";
import { useElementsApercu } from "../pages/useElementsApercu";
import { ApercuPage } from "../pages/ApercuPage";
import type { PageEditee } from "../pages/pages";
import type { ElementsPage } from "@/lib/elements-pages";

// Fiche en cours d'édition (null = template global) — partagée entre le
// panneau « Fiche produit » et cet aperçu.
// `aOuvrir` : type de section à déplier dans le panneau (résultat de recherche).
export const useFicheCible = create<{ produitId: string | null; choisir: (id: string | null) => void; aOuvrir: string | null; ouvrir: (type: string | null) => void }>((set) => ({
  produitId: null,
  choisir: (produitId) => set({ produitId }),
  aOuvrir: null,
  ouvrir: (aOuvrir) => set({ aOuvrir }),
}));

type Device = "desktop" | "tablet" | "mobile";
const LARGEUR: Record<Device, string> = { desktop: "100%", tablet: "768px", mobile: "390px" };
type Produit = ProductPageClientProps["produit"];

// Produit d'exemple quand la boutique n'en a pas encore : toutes les sections
// (variantes, avis…) restent visibles pendant le réglage.
const EXEMPLE: Produit = {
  id: "exemple", nom: "Produit d'exemple", description: "Une courte description de votre produit, affichée sous le prix.", descriptionIA: null,
  images: [], prixAffiche: 15000, prixCompareAffiche: 19000, remise: 21, stock: 12, type: "physique", fichierNom: null,
  categorie: null, marque: null, collections: [], noteMoyenne: 4.5,
  variantes: [
    { id: "t-s", nom: "Taille", valeur: "S", prix: null, stock: 5 }, { id: "t-m", nom: "Taille", valeur: "M", prix: null, stock: 5 },
    { id: "t-l", nom: "Taille", valeur: "L", prix: null, stock: 0 },
  ],
  avis: [
    { id: "a1", note: 5, titre: "Parfait", commentaire: "Très bonne qualité, livraison rapide.", verifie: true, client: { nom: "Awa" }, createdAt: new Date().toISOString() },
    { id: "a2", note: 4, titre: null, commentaire: "Conforme à la description.", verifie: false, client: { nom: "Koffi" }, createdAt: new Date().toISOString() },
  ],
};

type PropsApercu = { config: ThemeConfig; tenant: any; device: Device; version: number; onNaviguer: (page: PageEditee) => void; selection: string | null; onChoisir: (el: Element) => void };

// Aperçu de la fiche produit dans le Constructeur : la VRAIE page publiée
// (/[slug]/produits/[id]) dans un cadre, comme les autres pages sans sections.
// Seul moyen d'être fidèle : en-tête/pied du design, CSS personnalisé, prix
// commission comprise, vrais avis, vidéos, produits similaires… sont calculés
// côté serveur par la page. Rechargée à chaque enregistrement (enregistrement
// rapide automatique, comme les autres pages en cadre).
// Produit montré : celui choisi dans le panneau ; pour le modèle global, le
// premier produit en ligne qui suit ce modèle (sans fiche propre). Sans tel
// produit, repli sur l'aperçu d'exemple ci-dessous.
export function ApercuFiche(props: PropsApercu) {
  const choisi = useFicheCible(s => s.produitId);
  const perso = props.config.productPagesParProduit;
  const [candidats, setCandidats] = useState<{ id: string; type: string }[] | null>(null);
  useEffect(() => {
    fetch("/api/produits?limit=100&actif=true").then(r => r.json())
      .then(d => setCandidats((d.produits ?? []).map((p: any) => ({ id: p.id, type: p.type }))))
      .catch(() => setCandidats([]));
  }, []);
  if (!candidats) return <div className="flex-1 min-w-0 bg-[#F1F2F4]" />;
  // Ni produit hors ligne (404 sur une boutique publiée), ni événement / bootcamp (leur page publique est l'inscription) :
  // ceux-là gardent l'aperçu reconstruit ci-dessous.
  const montrables = candidats.filter(p => p.type !== "evenement" && p.type !== "bootcamp");
  const id = choisi ? montrables.find(p => p.id === choisi)?.id : montrables.find(p => !perso?.[p.id])?.id;
  if (!id) return <ApercuFicheExemple {...props} />;
  return <ApercuPage slug={props.tenant.slug} chemin={`/produits/${id}`} device={props.device} version={props.version} onNaviguer={props.onNaviguer}
    reglages={props.config.elementsPages?.produit as ElementsPage | undefined} selection={props.selection} onChoisir={props.onChoisir} />;
}

// Aperçu d'exemple (boutique sans produit en ligne) : même composant que la
// boutique, alimenté par la config en cours d'édition.
function ApercuFicheExemple({ config, tenant, device, selection, onChoisir }: PropsApercu) {
  // Chaque élément de la fiche se sélectionne d'un clic (réglages de config.elementsPages.produit).
  const [zone, setZone] = useState<HTMLDivElement | null>(null);
  useElementsApercu(zone, config.elementsPages?.produit as ElementsPage | undefined, selection, onChoisir);
  const t = useT();
  const [produit, setProduit] = useState<Produit>(EXEMPLE);
  const produitId = useFicheCible(s => s.produitId);

  // Produit choisi dans le panneau, sinon le premier de la boutique.
  useEffect(() => {
    (async () => {
      const id = produitId ?? (await fetch("/api/produits?limit=1").then(r => r.json())).produits?.[0]?.id;
      if (!id) return;
      const { produit: p } = await fetch(`/api/produits/${id}`).then(r => r.json());
      if (!p) return;
      setProduit({
        ...EXEMPLE, id: p.id, nom: p.nom, description: p.description, descriptionIA: p.descriptionIA ?? null,
        images: p.images ?? [], prixAffiche: p.prix, prixCompareAffiche: p.prixCompare ?? null, remise: 0, stock: p.stock, type: p.type,
        // Variantes d'exemple seulement pour un produit physique qui n'en a pas (pour voir leur style) ;
        // jamais de tailles sur un ebook ou une formation.
        variantes: p.variantes?.length ? p.variantes.map((v: any) => ({ id: v.id, nom: v.nom, valeur: v.valeur, prix: v.prix, stock: v.stock }))
          : p.type === "physique" ? EXEMPLE.variantes : [],
      });
    })().catch(() => {});
  }, [produitId]);

  const c = config.colors;
  return (
    <div className="isolate flex-1 min-w-0 overflow-y-auto bg-[#F1F2F4] p-4 lg:p-5">
      <div ref={setZone} className="relative mx-auto rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.08)] overflow-hidden transition-[width] duration-300"
        style={{ width: LARGEUR[device], maxWidth: "100%" }}
        // Aperçu : on ne quitte jamais le Constructeur — liens (fil d'Ariane, WhatsApp…) et boutons
        // qui naviguent (« Commander », marqués data-navigue) bloqués ; formulaires (avis, achat) jamais envoyés.
        onClickCapture={(e) => { if ((e.target as HTMLElement).closest("a, [data-navigue]")) { e.preventDefault(); e.stopPropagation(); } }}
        onSubmitCapture={(e) => { e.preventDefault(); e.stopPropagation(); }}>
        <p className="px-4 py-2 text-[12px] text-[#8A6D1F] bg-[#FFF8E6] border-b border-[#F5E6BF]">
          {t("Aperçu avec")}{" "}{produit.id === "exemple" ? t("un produit d'exemple") : `« ${produit.nom} »`}{" "}{t("— les avis")}{produit.id === "exemple" ? t(" et variantes") : ""}{" "}{t("affichés sont des exemples pour visualiser le style.")}
        </p>
        <StorefrontTypography fonts={config.fonts} />
        <div className="axs-store pointer-events-auto">
          <Suspense>
            <ProductPageClient
              produit={produit}
              produitsSimilaires={[]}
              sansPied
              tenant={{
                id: tenant?.id ?? "", slug: tenant?.slug ?? "", nomBoutique: tenant?.nomBoutique ?? "", devise: tenant?.devise ?? "XAF",
                certifie: !!tenant?.certifie, accent: c.accent, fond: c.fond, texte: c.texte, surface: c.surface, radius: config.radius,
                whatsapp: tenant?.whatsapp ?? null, whatsappNumero: tenant?.whatsappNumero ?? null,
                commandeWhatsApp: lireReglagesPaiement(tenant?.parametresPaiement).whatsapp, creeLe: tenant?.createdAt ?? null,
                productPage: (produitId ? ficheDuProduit(config, produitId) : config.productPage) ?? null, layout: config.layout ?? null, boutons: config.boutons ?? null,
                boutiqueDigitale: config.modeBoutique === "digital",
                commandeExpress: true, // aperçu : la section suit le choix du panneau, qui applique déjà la règle D1
              }}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
