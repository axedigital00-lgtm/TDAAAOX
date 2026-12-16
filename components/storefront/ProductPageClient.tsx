"use client";
import { boutonDuType } from "@/lib/reglages-produit";
import { TYPES_NUMERIQUES } from "@/lib/pricing";
import { grilleAffichage, prixPourQuantite, type VenteGros } from "@/lib/commerce/gros";
import React, { useState, useEffect, useRef, useContext, createContext } from "react";
import Link from "next/link";
import { urlVideoIntegree, adresseSite } from "@/lib/utils";
import { usePrix } from "@/components/storefront/DeviseVitrine";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { WishlistHeartButton } from "./WishlistHeartButton";
import { SECTIONS_FICHE, whatsappFicheActif, sectionRemplie, elementsRemplis, plein } from "@/lib/fiche-produit";
import { pourcentageRemise } from "@/lib/utils";
import { TexteRiche, texteBrut, lienSur, classeAlignement } from "./TexteRiche";
import { IconeAvantage } from "./IconeAvantage";
import {
  Package, AlertTriangle, Lock, RotateCcw, Check, ChevronLeft,
  Star, Minus, Plus, Truck, ZoomIn,
  MessageCircle, ChevronRight, ShoppingBag, Loader2,
  ChevronDown, Share2, PlayCircle, Headphones, FileText,
} from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { CoordonneesPied } from "@/components/storefront/CoordonneesPied";

// ─── Types ────────────────────────────────────────────────────────────────────
type Variante = { id: string; nom: string; valeur: string; prix: number | null; stock: number };
type Avis = {
  id: string; note: number; titre: string | null; commentaire: string | null;
  verifie: boolean; client: { nom: string } | null; createdAt: string;
};
type SectionStyle = { bgColor?: string; textColor?: string; paddingY?: string; marginY?: string; maxWidth?: string; align?: string; fontScale?: string };
type ProdSection = { id: string; type: string; actif: boolean; config: Record<string, any>; style?: SectionStyle };

/** Config d'une section complétée par ses valeurs par défaut (sections enregistrées avant l'ajout d'une option). */
const cfgDe = (sec?: ProdSection): Record<string, any> => ({ ...(sec ? SECTIONS_FICHE[sec.type]?.defaut() : {}), ...(sec?.config ?? {}) });

const DEFAULT_SECTIONS: ProdSection[] = [
  { id: "gallery",     type: "gallery",     actif: true, config: { style: "vertical-thumbs", zoom: true, sticky: true } },
  { id: "info",        type: "info",        actif: true, config: { breadcrumbs: true, badges: true, stock: true } },
  { id: "variants",    type: "variants",    actif: true, config: {} },
  { id: "quantity",    type: "quantity",    actif: true, config: {} },
  { id: "trust",       type: "trust",       actif: true, config: {} },
  { id: "description", type: "description", actif: true, config: { ai: true } },
  { id: "reviews",     type: "reviews",     actif: true, config: {} },
  { id: "similar",     type: "similar",     actif: true, config: { count: 4, titre: "Vous aimerez aussi" } },
];

// "addToCart" (ancien bloc « Ajouter au panier ») n'est plus rendu : il n'y a pas de panier.
const RIGHT_COL = new Set(["info", "variants", "quantity", "trust"]);
// Textes qui parlent de livraison physique : hors sujet sur un produit numérique (badges, points forts).
const PARLE_LIVRAISON = /livr|exp[ée]di|retour|delivery|shipping/i;
// Sections de contenu qui peuvent rappeler le bouton « Commander » (C2).
const CONTENU = new Set(["richtext", "imageTexte", "multiligne", "multicolonne", "reductible"]);
const BELOW_TYPES = new Set(["description","reviews","similar","richtext","features","howto","banner","video","faq","specs","ingredients","testimonials","sizeguide","guarantee","bundle","comparison","social","imageTexte","multiligne","multicolonne","reductible"]);

export interface ProductPageClientProps {
  produit: {
    id: string; nom: string; description: string | null; descriptionIA: string | null;
    images: string[]; videos?: string[]; prixAffiche: number; prixCompareAffiche: number | null;
    remise: number; stock: number; type: string;
    /** false = quantité non suivie (case « Suivre le stock » décochée) : toujours en vente. Absent = suivi. */
    suivreStock?: boolean;
    /** Numérique : format, accès et réception, lus en base. */
    recevez?: { nom: string; valeur: string }[];
    /** Boutique digitale : type affiché au-dessus du nom, contenu de l'onglet (fichiers, étapes, produits inclus…). */
    typeLibelle?: string | null;
    contenu?: { titre: string; lignes: { nom: string; detail?: string }[] } | null;
    fichierNom: string | null; categorie: string | null; marque: string | null;
    variantes: Variante[]; avis: Avis[];
    collections: { nom: string; slug: string }[]; noteMoyenne: number;
    masquerVentes?: boolean;
    texteBoutonAchat?: string | null;
    /** Vente en gros (produits physiques) : paliers dégressifs et règles de quantité — lib/commerce/gros.ts. */
    gros?: VenteGros | null;
    lienPartage?: string; // lien public absolu de la fiche (https://<slug>.axsoafrica.com/produits/<id>)
    faq?: { question: string; reponse: string; image?: string }[];
    formationCurriculum?: {
      chapitres: {
        id: string; titre: string;
        lecons: { id: string; titre: string; type: string; duree: number | null; gratuite: boolean; contenu: string | null; videoType: string | null; videoUrl: string | null; audioUrl: string | null }[];
      }[];
    } | null;
  };
  tenant: {
    id: string; slug: string; nomBoutique: string; devise: string; certifie: boolean;
    accent: string; fond: string; texte: string; surface: string; radius: string;
    whatsapp: string | null; whatsappNumero: string | null; commandeWhatsApp?: boolean; creeLe?: string | null;
    adresse?: string | null; telephone?: string | null;
    productPage?: { layout?: string; sections?: ProdSection[] } | null;
    layout?: { largeurContainer?: string } | null;
    boutons?: { style?: string; taille?: string; hover?: string } | null;
    peutDevenirAffilie?: boolean;
    boutiqueDigitale?: boolean; // pas de panier : achat direct
    /** D1 : la Commande express (Releasit COD) offre son bouton fixe sur CETTE fiche. Sinon « Quantité & achat » s'affiche même masquée. */
    commandeExpress?: boolean;
    /** La Commande express affiche déjà son bouton fixe sur cette fiche : pas de seconde barre d'achat (C1). */
    expressCollant?: boolean;
  };
  produitsSimilaires: { id: string; nom: string; images: string[]; prixAffiche: number }[];
}

// ─── Images des sections (C7 vitesse, C8 texte alternatif) ───────────────────
// Chargées en différé (toutes sous la ligne de flottaison) et décodées hors du fil principal ;
// texte alternatif automatique « nom du produit — titre ». Pas de srcset : les images (stockage
// Blob) ne sont redimensionnées par aucun service (images.unoptimized sur Cloudflare Workers).
const NomProduit = createContext("");
function Photo({ src, legende, className, style }: { src: string; legende?: string; className?: string; style?: React.CSSProperties }) {
  const tx = useT();
  const nom = useContext(NomProduit);
  const alt = [nom, plein(legende) ? texteBrut(tx(legende)) : ""].filter(Boolean).join(" — ");
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={className} style={style} />;
}

// ─── Stars ────────────────────────────────────────────────────────────────────
function Stars({ note, size = 14, accent }: { note: number; size?: number; accent: string }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={size} strokeWidth={1.5} style={{ color: accent }}
          fill={i <= Math.floor(note) ? accent : "none"} opacity={i <= Math.ceil(note) ? 1 : 0.2} />
      ))}
    </div>
  );
}

// ─── AvisForm ─────────────────────────────────────────────────────────────────
function AvisForm({ tenantId, produitId, accent, surface, radius }: {
  tenantId: string; produitId: string; accent: string; surface: string; radius: string;
}) {
  const tx = useT();
  const [note, setNote]         = useState(0);
  const [hover, setHover]       = useState(0);
  const [nom, setNom]           = useState("");
  const [email, setEmail]       = useState("");
  const [titre, setTitre]       = useState("");
  const [commentaire, setComment] = useState("");
  const [loading, setLoading]   = useState(false);
  const [done, setDone]         = useState(false);
  const [err, setErr]           = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!note) { setErr("Veuillez sélectionner une note."); return; }
    if (!nom.trim() || !email.trim()) { setErr("Nom et email requis."); return; }
    setLoading(true); setErr("");
    try {
      const res = await fetch("/api/avis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId, produitId, clientNom: nom, clientEmail: email, note, titre, commentaire }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Erreur lors de l'envoi."); }
      else { setDone(true); }
    } catch { setErr("Erreur réseau. Réessayez."); }
    finally { setLoading(false); }
  }

  const rad = radius === "none" ? "0" : radius === "sm" ? "8px" : radius === "full" ? "20px" : "14px";

  if (done) return (
    <div className="text-center py-8 rounded-2xl" style={{ background: surface, border: `1px solid ${accent}15` }}>
      <div className="text-3xl mb-3">⭐</div>
      <p className="font-semibold text-sm mb-1">{tx("Merci pour votre avis !")}</p>
      <p className="text-xs opacity-40">{tx("Il sera visible après modération.")}</p>
    </div>
  );

  return (
    <form onSubmit={submit} className="rounded-2xl p-6 space-y-4" style={{ background: surface, border: `1px solid ${accent}15` }}>
      <h3 className="font-bold text-sm">{tx("Laisser un avis")}</h3>

      {/* Star picker */}
      <div className="flex items-center gap-1">
        {[1,2,3,4,5].map(i => (
          <button key={i} type="button"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(0)}
            onClick={() => setNote(i)}
            style={{ background: "none", border: "none", padding: 9, cursor: "pointer" }}>
            <Star size={26} strokeWidth={1.5} style={{ color: accent }}
              fill={(hover || note) >= i ? accent : "none"}
              opacity={(hover || note) >= i ? 1 : 0.2} />
          </button>
        ))}
        {note > 0 && <span className="text-xs ml-2 opacity-40">{tx(["","Décevant","Moyen","Bien","Très bien","Excellent"][note])}</span>}
      </div>

      {/* Fields */}
      <div className="grid @min-[640px]:grid-cols-2 gap-3">
        <input value={nom} onChange={e => setNom(e.target.value)} placeholder={tx("Votre nom *")}
          className="w-full px-3 py-2.5 text-base @min-[640px]:text-sm outline-none transition-all"
          style={{ borderRadius: rad, border: `1px solid ${accent}20`, background: "transparent" }} />
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={tx("Votre email *")}
          className="w-full px-3 py-2.5 text-base @min-[640px]:text-sm outline-none transition-all"
          style={{ borderRadius: rad, border: `1px solid ${accent}20`, background: "transparent" }} />
      </div>
      <input value={titre} onChange={e => setTitre(e.target.value)} placeholder={tx("Titre (optionnel)")}
        className="w-full px-3 py-2.5 text-base @min-[640px]:text-sm outline-none"
        style={{ borderRadius: rad, border: `1px solid ${accent}20`, background: "transparent" }} />
      <textarea value={commentaire} onChange={e => setComment(e.target.value)} placeholder={tx("Votre commentaire…")} rows={3}
        className="w-full px-3 py-2.5 text-base @min-[640px]:text-sm outline-none resize-none"
        style={{ borderRadius: rad, border: `1px solid ${accent}20`, background: "transparent" }} />

      {err && <p className="text-xs text-red-500">{tx(err)}</p>}

      <button type="submit" disabled={loading}
        className="flex items-center gap-2 px-5 py-2.5 text-sm font-semibold transition-all disabled:opacity-50"
        style={{ background: accent, color: "white", borderRadius: rad, border: "none", cursor: loading ? "default" : "pointer" }}>
        {loading ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" /> : <Star size={14} fill="white" stroke="none" />}
        {loading ? tx("Envoi…") : tx("Soumettre l'avis")}
      </button>
    </form>
  );
}

// ─── Rating Breakdown ─────────────────────────────────────────────────────────
function RatingBreakdown({ avis, accent, moyenne }: { avis: Avis[]; accent: string; moyenne: number }) {
  const tx = useT();
  const total = avis.length;
  const counts = [5, 4, 3, 2, 1].map(n => ({ stars: n, count: avis.filter(a => Math.round(a.note) === n).length }));
  return (
    <div className="flex items-center gap-8 flex-wrap">
      <div className="text-center flex-shrink-0">
        <div className="text-5xl font-black tabular-nums">{moyenne.toFixed(1)}</div>
        <div className="flex justify-center my-1.5"><Stars note={moyenne} size={13} accent={accent} /></div>
        <div className="text-xs opacity-40">{total} avis</div>
      </div>
      <div className="flex-1 min-w-[140px] space-y-1.5">
        {counts.map(({ stars, count }) => (
          <div key={stars} className="flex items-center gap-2">
            <span className="text-xs w-2 opacity-50 tabular-nums">{tx(stars)}</span>
            <Star size={9} fill={accent} style={{ color: accent }} />
            <div className="flex-1 rounded-full h-1.5 overflow-hidden" style={{ background: "rgba(0,0,0,0.08)" }}>
              <div className="h-full rounded-full transition-all duration-700"
                style={{ width: `${total > 0 ? (count / total) * 100 : 0}%`, background: accent }} />
            </div>
            <span className="text-xs opacity-40 w-3 tabular-nums">{count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Diaporama (galerie + bannière pleine largeur) ───────────────────────────
// Flèches, clavier, glissement du doigt, défilement automatique (4 s, en pause
// au survol / au toucher, coupé si l'utilisateur réduit les animations).
function useDiaporama(n: number, autoplay: boolean) {
  const [selected, setSelected] = useState(0);
  const [pause, setPause] = useState(false);
  const toucheX = React.useRef<number | null>(null);
  const aller = (i: number) => setSelected(((i % n) + n) % n);
  useEffect(() => {
    if (!autoplay || pause || n < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setSelected((s) => (s + 1) % n), 4000);
    return () => clearInterval(id);
  }, [autoplay, pause, n]);
  const props = n > 1 ? {
    role: "region", "aria-roledescription": "diaporama", tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "ArrowRight") aller(selected + 1); if (e.key === "ArrowLeft") aller(selected - 1); },
    onTouchStart: (e: React.TouchEvent) => { toucheX.current = e.touches[0].clientX; setPause(true); },
    onTouchEnd: (e: React.TouchEvent) => { const d = toucheX.current == null ? 0 : e.changedTouches[0].clientX - toucheX.current; if (Math.abs(d) > 40) aller(selected + (d < 0 ? 1 : -1)); toucheX.current = null; },
  } : {};
  return { selected, setSelected, aller, setPause, props };
}

function FlechesDiaporama({ n, selected, aller, toujoursVisibles = false }: { n: number; selected: number; aller: (i: number) => void; toujoursVisibles?: boolean }) {
  const tx = useT();
  if (n < 2) return null;
  return (
    <>
      {[-1, 1].map((sens) => (
        <button key={sens} type="button" onClick={(e) => { e.stopPropagation(); aller(selected + sens); }} aria-label={sens < 0 ? tx("Image précédente") : tx("Image suivante")}
          className={`absolute top-1/2 -translate-y-1/2 ${sens < 0 ? "left-2" : "right-2"} z-10 w-11 h-11 rounded-full flex items-center justify-center bg-white/90 text-[#111111] shadow-md transition-opacity ${toujoursVisibles ? "" : "@min-[640px]:opacity-0 @min-[640px]:group-hover:opacity-100"} focus-visible:opacity-100`}>
          {sens < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
        </button>
      ))}
      <span className="absolute top-3 left-3 z-10 text-[11px] font-semibold px-2 py-1 rounded-full bg-black/55 text-white pointer-events-none tabular-nums">{selected + 1} / {n}</span>
    </>
  );
}

function PisteImages({ images, nom, selected }: { images: string[]; nom: string; selected: number }) {
  const tx = useT();
  const n = images.length;
  return (
    <div className="flex h-full transition-transform duration-500 ease-out" style={{ transform: `translateX(-${selected * 100}%)` }}>
      {images.map((img, i) => (
        <img key={i} src={img} alt={n > 1 ? tx("{0} — image {1} sur {2}", nom, i + 1, n) : nom} loading={i === 0 ? "eager" : "lazy"}
          fetchPriority={i === 0 ? "high" : "low"} decoding={i === 0 ? "auto" : "async"}
          className="w-full h-full object-cover flex-shrink-0" draggable={false} aria-hidden={i !== selected} />
      ))}
    </div>
  );
}

// Mise en page « Pleine largeur » : bannière plein écran, elle aussi en diaporama.
function BanniereDiaporama({ images, nom, autoplay, sectionId }: { images: string[]; nom: string; autoplay: boolean; sectionId?: string }) {
  const tx = useT();
  const { selected, aller, setPause, props } = useDiaporama(images.length, autoplay);
  return (
    <div data-axs-id={sectionId} className="relative w-full overflow-hidden group outline-none" style={{ height: "60vh", minHeight: 380 }}
      {...props} aria-label={images.length > 1 ? tx("Images de {0}", nom) : undefined}
      onMouseEnter={() => setPause(true)} onMouseLeave={() => setPause(false)}>
      <PisteImages images={images} nom={nom} selected={selected} />
      <div className="absolute inset-0 pointer-events-none" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.05) 0%, rgba(0,0,0,0.6) 100%)" }} />
      <FlechesDiaporama n={images.length} selected={selected} aller={aller} />
    </div>
  );
}

// ─── Image Gallery ────────────────────────────────────────────────────────────
function ImageGallery({ images, nom, accent, radius, zoomEnabled = true, sticky = true, style = "vertical-thumbs", autoplay = false, sectionId }: {
  sectionId?: string;
  images: string[]; nom: string; accent: string; radius: string; zoomEnabled?: boolean; sticky?: boolean;
  style?: "vertical-thumbs" | "horizontal-thumbs" | "dots"; // miniatures retirées : seul « dots » ajoute des points sous la photo
  autoplay?: boolean; // diaporama automatique (toutes les 4 s, en pause au survol / au toucher)
}) {
  const tx = useT();
  const n = images.length;
  const { selected, setSelected, aller, setPause, props: diaporama } = useDiaporama(n, autoplay);
  const [zoomData, setZoomData] = useState<{ x: number; y: number; panelLeft: number; panelTop: number } | null>(null);
  const current = images[selected] ?? null;
  const showDots = style === "dots" && images.length > 1;

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!zoomEnabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    const panelLeft = Math.min(rect.right + 12, (typeof window !== "undefined" ? window.innerWidth : 1400) - 420);
    setZoomData({ x, y, panelLeft, panelTop: Math.max(8, rect.top) });
  }

  return (
    <>
      <div data-axs-id={sectionId} className={`flex gap-3 ${sticky ? "@min-[1024px]:sticky @min-[1024px]:top-6" : ""}`}>
        <div className="flex-1 group">
          <div className="relative aspect-square overflow-hidden select-none outline-none focus-visible:ring-2"
            {...diaporama} aria-label={n > 1 ? tx("Images de {0}", nom) : undefined}
            onMouseEnter={() => setPause(true)}
            style={{ borderRadius: radius, background: "#F6F6F6", cursor: zoomData ? "crosshair" : zoomEnabled ? "zoom-in" : "default" }}
            onMouseMove={handleMouseMove} onMouseLeave={() => { setZoomData(null); setPause(false); }}>
            {n > 0
              ? <PisteImages images={images} nom={nom} selected={selected} />
              : <div className="w-full h-full flex items-center justify-center"><Package size={64} className="opacity-20" /></div>}
            <FlechesDiaporama n={n} selected={selected} aller={aller} />
            {zoomEnabled && !zoomData && current && (
              <div className="absolute bottom-3 right-3 flex items-center gap-1 text-[10px] font-medium px-2.5 py-1.5 rounded-lg pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                style={{ background: "rgba(0,0,0,0.55)", color: "#fff" }}>
                <ZoomIn size={10} />{" "}{tx("Survolez pour zoomer")}
              </div>
            )}
          </div>
          {/* Points de pagination : présentation épurée, sans miniatures */}
          {showDots && (
            <div className="flex items-center justify-center gap-0.5 mt-1">
              {images.map((_, i) => (
                // Zone de toucher de 44 px autour du point de 6 px.
                <button key={i} onClick={() => setSelected(i)} aria-label={tx("Image {0}", i + 1)} className="h-11 px-1 flex items-center">
                  <span className="block rounded-full transition-all duration-200"
                    style={{ width: i === selected ? 18 : 6, height: 6, background: i === selected ? accent : `${accent}30` }} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {zoomData && current && (
        <div className="fixed z-[200] pointer-events-none hidden @min-[1024px]:block"
          style={{ left: zoomData.panelLeft, top: zoomData.panelTop, width: 400, height: 400, borderRadius: radius,
            backgroundImage: `url(${current})`, backgroundSize: "300%",
            backgroundPosition: `${zoomData.x}% ${zoomData.y}%`,
            boxShadow: "0 25px 60px rgba(0,0,0,0.2), 0 0 0 1px rgba(0,0,0,0.06)" }} />
      )}
    </>
  );
}

// ─── Variant Selector ─────────────────────────────────────────────────────────
function VariantSelector({ variantes, accent, radius, selected, onSelect, cfg, suivreStock }: {
  variantes: Variante[]; accent: string; radius: string;
  selected: Variante | null; onSelect: (v: Variante | null) => void; cfg: Record<string, any>;
  suivreStock: boolean; // stock suivi (physique) : une variante à 0 est épuisée ; sinon toujours disponible
}) {
  const tx = useT();
  const TAILLE: Record<string, string> = { sm: "px-3 py-1.5 text-sm", md: "px-4 py-2.5 text-[15px]", lg: "px-5 py-3 text-base" };
  const GAP: Record<string, string> = { serre: "gap-1.5", normal: "gap-2.5", large: "gap-4" };
  const rayon = cfg.style === "pastilles" ? "999px" : radius;
  const grouped = variantes.reduce<Record<string, Variante[]>>((acc, v) => {
    (acc[v.nom] ??= []).push(v);
    return acc;
  }, {});
  return (
    <div className="space-y-4">
      {Object.entries(grouped).map(([nom, variants]) => {
        const current = variants.find(v => v.id === selected?.id);
        return (
          <div key={nom}>
            {cfg.afficherLibelle !== false && (
              <p className="text-[15px] font-medium mb-2.5">
                <span className="opacity-60">{tx(nom)} :</span>{" "}
                {current && <span className="font-bold" style={{ color: accent }}>{tx(current.valeur)}</span>}
              </p>
            )}
            {cfg.style === "liste" ? (
              <select value={current?.id ?? ""} onChange={e => onSelect(variants.find(v => v.id === e.target.value) ?? null)}
                className={`w-full ${TAILLE[cfg.taille] ?? TAILLE.md} @max-[640px]:text-base bg-transparent outline-none`}
                style={{ borderRadius: radius, border: `2px solid ${current ? accent : "rgba(0,0,0,0.12)"}` }}>
                <option value="">{tx("Choisir")}{" "}{nom.toLowerCase()}…</option>
                {variants.map(v => <option key={v.id} value={v.id} disabled={suivreStock && v.stock === 0}>{tx(v.valeur)}{suivreStock && v.stock === 0 ? tx(" (épuisé)") : ""}</option>)}
              </select>
            ) : (
            <div className={`flex flex-wrap ${GAP[cfg.espacement] ?? GAP.normal}`}>
              {variants.map(v => {
                const isSelected = selected?.id === v.id;
                const isOut = suivreStock && v.stock === 0;
                return (
                  <button key={v.id} onClick={() => onSelect(isSelected ? null : v)} disabled={isOut}
                    className={`relative ${TAILLE[cfg.taille] ?? TAILLE.md} @max-[640px]:min-h-11 font-medium transition-all duration-150`}
                    style={{ borderRadius: rayon, border: `2px solid ${isSelected ? accent : "rgba(0,0,0,0.12)"}`, background: isSelected ? `${accent}12` : "transparent", color: isSelected ? accent : "inherit", opacity: isOut ? 0.3 : 1 }}>
                    {tx(v.valeur)}
                    {isOut && <span className="absolute inset-0 flex items-center justify-center pointer-events-none"><span className="w-[130%] h-px bg-current opacity-50 rotate-[-15deg] absolute" /></span>}
                  </button>
                );
              })}
            </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Wrapper de style par section (fond, texte, espacement, largeur, alignement) ─
// `id` : posé en data-axs-id pour que le Constructeur relie l'aperçu à la section du panneau.
// Sans style : simple bloc (empty:hidden — une section qui n'affiche rien ne crée pas d'espace).
// `bloc` : section sous la fiche (pleine largeur de la page) — avec un fond, celui-ci va d'un bord à l'autre
// de l'écran (data-axs-bloc, voir pleineLargeur dans lib/element-styles.ts) ; le contenu ne bouge pas.
function StyledSection({ id, style, bloc, children }: { id?: string; style?: SectionStyle; bloc?: boolean; children: React.ReactNode }) {
  if (!style) return <div data-axs-id={id} data-axs-bloc={bloc || undefined} className="empty:hidden">{children}</div>;
  const paddingMap: Record<string, string> = { none: "0", sm: "24px", md: "48px", lg: "72px", xl: "96px" };
  const margeMap: Record<string, string> = { none: "0", sm: "16px", md: "32px", lg: "56px" };
  const maxWidthMap: Record<string, string> = { full: "100%", medium: "896px", narrow: "640px" };
  // zoom : agrandit tout le contenu (textes Tailwind en rem compris) sans toucher au reste de la page.
  const zoomMap: Record<string, number> = { sm: 0.92, md: 1, lg: 1.1, xl: 1.2 };
  const py = paddingMap[style.paddingY || "none"];
  const my = style.marginY ? margeMap[style.marginY] : style.bgColor ? "32px" : undefined;
  const pleine = bloc && !!style.bgColor;
  return (
    <div data-axs-id={id} data-axs-bloc={bloc || undefined} style={{
      background: style.bgColor || undefined,
      color: style.textColor || undefined,
      padding: style.bgColor ? `${py} ${pleine ? "calc(50cqw - 50% + 24px)" : "24px"}` : (py !== "0" ? `${py} 0` : undefined),
      marginLeft: pleine ? "calc(50% - 50cqw)" : undefined, marginRight: pleine ? "calc(50% - 50cqw)" : undefined,
      borderRadius: style.bgColor && !pleine ? "24px" : undefined,
      marginTop: my, marginBottom: style.marginY ? my : undefined,
      zoom: style.fontScale && style.fontScale !== "md" ? zoomMap[style.fontScale] : undefined,
    }}>
      <div style={{ maxWidth: maxWidthMap[style.maxWidth || "full"], margin: style.align === "center" ? "0 auto" : undefined, textAlign: style.align as any }}>
        {children}
      </div>
    </div>
  );
}

// ─── Countdown (affiché juste sous le prix) ───────────────────────────────────
function CountdownSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  // null avant le montage : pas d'écart de rendu serveur/client sur l'heure.
  const [reste, setReste] = useState<number | null>(null);
  useEffect(() => {
    const end = new Date(config.dateFin || "").getTime();
    const tick = () => setReste(Math.max(0, (end || 0) - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [config.dateFin]);
  if (!reste) return null; // pas monté, date invalide ou offre terminée

  const unites = [
    { v: Math.floor(reste / 86400000), l: "Jours" }, { v: Math.floor((reste % 86400000) / 3600000), l: "Heures" },
    { v: Math.floor((reste % 3600000) / 60000), l: "Min" }, { v: Math.floor((reste % 60000) / 1000), l: "Sec" },
  ];
  return (
    <div className="rounded-2xl px-4 py-3.5" style={{ background: `${accent}0D`, border: `1px solid ${accent}30` }}>
      {config.titre && <p className="text-sm font-bold leading-snug" style={{ color: accent }}>{tx(config.titre)}</p>}
      {config.texte && <p className="text-[13px] leading-snug opacity-60 mt-0.5">{tx(config.texte)}</p>}
      <div className={`flex items-start gap-1.5 ${config.titre || config.texte ? "mt-2.5" : ""}`}>
        {unites.map((u, i) => (
          <div key={u.l} className="flex items-start gap-1.5">
            {i > 0 && <span className="text-lg font-black opacity-30 leading-[2.5rem]">:</span>}
            <div className="text-center">
              <div className="text-xl font-black tabular-nums w-12 h-10 flex items-center justify-center rounded-xl" style={{ background: surface, color: accent }}>{String(u.v).padStart(2, "0")}</div>
              <p className="text-[10px] uppercase tracking-wide opacity-45 mt-1">{tx(u.l)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── FAQ Section ──────────────────────────────────────────────────────────────
function FaqSection({ config, accent, surface, digital }: { config: Record<string, any>; accent: string; surface: string; digital?: boolean }) {
  const tx = useT();
  const [open, setOpen] = useState<number | null>(null);
  // Produit numérique : pas de questions sur la livraison ou les retours d'un colis.
  const items: { question: string; reponse: string; image?: string }[] = elementsRemplis("faq", config).filter((it: { question?: string }) => !digital || !PARLE_LIVRAISON.test(it.question ?? ""));
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <div className="grid gap-2 items-start @min-[900px]:grid-cols-2">
        {items.map((item, i) => (
          <div key={i} className="rounded-2xl overflow-hidden" style={{ background: surface }}>
            <button onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center justify-between p-5 text-left">
              <span className="font-semibold text-[15px] pr-4">{tx(item.question)}</span>
              <ChevronDown size={16} className="flex-shrink-0 transition-transform duration-200" style={{ transform: open === i ? "rotate(180deg)" : "", color: accent }} />
            </button>
            {open === i && (
              <div className="px-5 pb-5 text-[15px] leading-relaxed">
                <p className="opacity-70">{tx(item.reponse)}</p>
                {item.image && <Photo src={item.image} legende={item.question} className="mt-4 w-full max-h-96 object-cover rounded-xl" />}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Specs Section ────────────────────────────────────────────────────────────
function SpecsSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  const rows: { cle: string; valeur: string }[] = elementsRemplis("specs", config);
  if (!rows.length) return null;
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <div className="max-w-3xl overflow-x-auto">
        <table className="w-full text-sm">
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} style={{ background: i % 2 === 0 ? surface : "transparent" }}>
                <td className="py-3 px-4 font-semibold" style={{ color: accent, width: "40%" }}>{tx(row.cle)}</td>
                <td className="py-3 px-4 opacity-70">{tx(row.valeur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Video Section ────────────────────────────────────────────────────────────
function VideoSection({ config, accent, radius }: { config: Record<string, any>; accent: string; radius: string }) {
  const tx = useT();
  const url = config.videoUrl || "";
  if (!url) return null;
  const integree = urlVideoIntegree(url, !!config.autoplay);
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <div className="relative w-full overflow-hidden" style={{ borderRadius: radius, paddingBottom: "56.25%", background: "#000" }}>
        {integree
          ? <iframe src={integree} title={config.titre || tx("Vidéo")} className="absolute inset-0 w-full h-full border-0" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
          : <video src={url} controls autoPlay={config.autoplay} muted={!!config.autoplay} playsInline className="absolute inset-0 w-full h-full object-cover" />}
      </div>
    </div>
  );
}

// ─── Social Section ───────────────────────────────────────────────────────────
function SocialSection({ accent, nom, lien }: { accent: string; nom: string; lien?: string }) {
  const tx = useT();
  const [copied, setCopied] = useState(false);
  // Lien public calculé par le serveur (sous-domaine de la boutique, cf. lienBoutique) ;
  // à défaut (aperçu du Constructeur), l'URL de la page, lue après le montage (pas d'erreur d'hydratation).
  const [url, setUrl] = useState(lien ?? "");
  useEffect(() => { if (!lien) setUrl(window.location.href); }, [lien]);
  const msg = encodeURIComponent(`Découvrez ${nom} !`);
  const shares = [
    { label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, bg: "#1877F2" },
    { label: "WhatsApp", href: `https://wa.me/?text=${msg}%20${encodeURIComponent(url)}`, bg: "#25D366" },
    { label: "Twitter/X", href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${msg}`, bg: "#000" },
  ];
  const copyLink = (e: React.MouseEvent) => {
    e.preventDefault();
    navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  };
  return (
    <div className="py-8 border-t flex items-center gap-3 flex-wrap" style={{ borderColor: `${accent}10` }}>
      <span className="text-sm font-semibold flex items-center gap-2"><Share2 size={14} />{" "}{tx("Partager")}</span>
      {shares.map(s => (
        <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center min-h-11 px-4 rounded-xl text-xs font-bold text-white transition-opacity hover:opacity-90"
          style={{ background: s.bg }}>{tx(s.label)}</a>
      ))}
      <button onClick={copyLink} className="min-h-11 px-4 rounded-xl text-xs font-bold text-white transition-opacity hover:opacity-90"
        style={{ background: accent }}>{copied ? tx("Copié !") : tx("Copier le lien")}</button>
    </div>
  );
}

// ─── Banner Section ───────────────────────────────────────────────────────────
function BannerSection({ config, accent, radius, slug }: { config: Record<string, any>; accent: string; radius: string; slug: string }) {
  const tx = useT();
  return (
    <div className="py-8 border-t" style={{ borderColor: `${accent}10` }}>
      <div className="relative overflow-hidden" style={{ borderRadius: radius, minHeight: 200, background: config.imageUrl ? `url(${config.imageUrl}) center/cover` : accent }}>
        <div className="absolute inset-0" style={{ background: "rgba(0,0,0,0.45)" }} />
        <div className="relative z-10 flex flex-col items-center justify-center text-center p-10 min-h-[200px]">
          {plein(config.titre) && <h3 className="text-2xl font-black text-white mb-2">{tx(config.titre)}</h3>}
          {config.texte && <p className="text-white/70 mb-6 text-sm max-w-lg">{tx(config.texte)}</p>}
          {config.ctaTexte && (
            <Link href={`/${slug}/produits`} className="inline-block px-8 py-3 rounded-xl font-bold text-sm"
              style={{ background: accent, color: "#fff" }}>{tx(config.ctaTexte)}</Link>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Sections de contenu (texte enrichi, image avec texte, multiligne, multicolonne, réductible) ─
// Textes en TexteRiche ; images téléversées depuis le Constructeur ; bouton facultatif
// (lien vide = catalogue). Éléments vides ignorés (A11).
function BoutonSection({ texte, lien, slug, accent }: { texte?: string; lien?: string; slug: string; accent: string }) {
  const tx = useT();
  if (!texte?.trim()) return null;
  return (
    <Link href={lienSur(lien) || `/${slug}/produits`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-sm"
      style={{ background: accent, color: "#fff" }}>{tx(texte)}</Link>
  );
}

function RichtextSection({ config, accent, radius, slug }: { config: Record<string, any>; accent: string; radius: string; slug: string }) {
  const tx = useT();
  const centre = config.alignement === "centre" ? "mx-auto" : config.alignement === "droite" ? "ml-auto" : "";
  return (
    <div className={`py-12 border-t ${config.image ? "@max-[640px]:pt-0 @max-[640px]:border-t-0" : ""}`} style={{ borderColor: `${accent}10` }}>
      <div className={`max-w-3xl space-y-5 ${centre} ${classeAlignement(config.alignement)}`}>
        {/* Mobile : l'image commence en haut du bloc (pas d'espace au-dessus) et va bord à bord (100cqw = largeur de la fiche, décalée des marges de la page et du bloc), le texte garde ses marges. */}
        {config.image && <Photo src={config.image} legende={config.titre} className="w-full h-auto @max-[640px]:w-[100cqw] @max-[640px]:max-w-none @max-[640px]:ml-[calc(50%-50cqw)] @max-[640px]:rounded-none!" style={{ borderRadius: radius }} />}
        {config.titre && <h3 className="text-2xl font-bold">{tx(config.titre)}</h3>}
        {plein(config.texte) && <TexteRiche texte={tx(config.texte)} alignement={config.alignement} className="text-[17px] leading-relaxed opacity-80" />}
        <BoutonSection texte={config.ctaTexte} lien={config.ctaLien} slug={slug} accent={accent} />
      </div>
    </div>
  );
}

const HAUTEUR_IMAGE: Record<string, string> = { adapter: "h-auto", petit: "h-56 object-cover", moyen: "h-80 object-cover", grand: "h-[28rem] object-cover" };
// Part de l'image sur ordinateur (petit = 1/3, moyen = 1/2, grand = 2/3), selon qu'elle est à gauche ou à droite.
const COLONNES_IMAGE: Record<string, [string, string]> = {
  petit: ["@min-[768px]:grid-cols-[1fr_2fr]", "@min-[768px]:grid-cols-[2fr_1fr]"],
  moyen: ["@min-[768px]:grid-cols-2", "@min-[768px]:grid-cols-2"],
  grand: ["@min-[768px]:grid-cols-[2fr_1fr]", "@min-[768px]:grid-cols-[1fr_2fr]"],
};

/** Image à côté du texte (empilés sur mobile, image en premier). Sert à « Image avec texte » et à chaque ligne de « Multiligne ». */
function ImageEtTexte({ el, hauteur, largeur, droite, accent, radius, slug, rappel }: {
  el: { image?: string; legende?: string; titre?: string; texte?: string; ctaTexte?: string; ctaLien?: string }; hauteur?: string; largeur?: string; droite: boolean; accent: string; radius: string; slug: string;
  rappel?: React.ReactNode; // C2 : bouton « Commander », dans la colonne du texte
}) {
  const tx = useT();
  const cols = COLONNES_IMAGE[largeur ?? "moyen"] ?? COLONNES_IMAGE.moyen;
  return (
    <div className={`grid gap-6 @min-[768px]:gap-10 items-center ${el.image ? cols[droite ? 1 : 0] : ""}`}>
      {el.image && <Photo src={el.image} legende={el.titre} className={`w-full ${HAUTEUR_IMAGE[hauteur ?? "adapter"] ?? HAUTEUR_IMAGE.adapter} ${droite ? "@min-[768px]:order-2" : ""}`} style={{ borderRadius: radius }} />}
      <div className="space-y-4 min-w-0">
        {el.legende && <p className="text-[13px] font-semibold uppercase tracking-wider" style={{ color: accent }}>{tx(el.legende)}</p>}
        {el.titre && <h3 className="text-2xl font-bold">{tx(el.titre)}</h3>}
        {el.texte && <TexteRiche texte={tx(el.texte)} className="text-[17px] leading-relaxed opacity-80" />}
        <BoutonSection texte={el.ctaTexte} lien={el.ctaLien} slug={slug} accent={accent} />
        {rappel}
      </div>
    </div>
  );
}

// Cadre commun des sections de contenu (le fond se règle dans Arrière-plan, lib/element-styles.ts).
function FondSection({ accent, children }: { accent: string; children: React.ReactNode }) {
  return <div data-axs-bloc className="py-12 border-t" style={{ borderColor: `${accent}10` }}>{children}</div>;
}

function ImageTexteSection({ config, accent, radius, slug, rappel }: { config: Record<string, any>; accent: string; radius: string; slug: string; rappel?: React.ReactNode }) {
  return (
    <FondSection accent={accent}>
      <ImageEtTexte el={config} hauteur={config.hauteur} largeur={config.largeur} droite={config.position === "droite"} accent={accent} radius={radius} slug={slug} rappel={rappel} />
    </FondSection>
  );
}

function MultiligneSection({ config, accent, radius, slug }: { config: Record<string, any>; accent: string; radius: string; slug: string }) {
  const tx = useT();
  const lignes: any[] = elementsRemplis("multiligne", config);
  return (
    <FondSection accent={accent}>
      <div className="space-y-12">
        {config.titre && <h2 className="text-2xl font-bold">{tx(config.titre)}</h2>}
        {lignes.map((el, i) => (
          <ImageEtTexte key={i} el={el} hauteur={config.hauteurImage} droite={config.zigzag !== false && i % 2 === 1} accent={accent} radius={radius} slug={slug} />
        ))}
      </div>
    </FondSection>
  );
}

// Rangée de cartes en carrousel : défilement natif (doigt, pavé, clavier) aimanté, flèches sur PC,
// points sous la piste. Sans débordement (peu de cartes), c'est une simple rangée.
// PC : 2,6 cartes visibles, la suivante dépasse dès la 3e (on voit que ça défile).
const LARGEUR_CARTE = "w-[82%] @min-[640px]:w-[calc((100%-1rem)/1.6)] @min-[1024px]:w-[calc((100%-2rem)/2.6)]";
function Carrousel({ children, accent, largeur = LARGEUR_CARTE }: { children: React.ReactNode; accent: string; largeur?: string }) {
  const tx = useT();
  const piste = useRef<HTMLDivElement>(null);
  const cartes = React.Children.toArray(children);
  const [etat, setEtat] = useState({ debut: true, fin: true, actif: 0 });
  const maj = () => {
    const p = piste.current;
    if (!p) return;
    const pas = (p.firstElementChild as HTMLElement | null)?.offsetWidth ?? p.clientWidth;
    const fin = p.scrollLeft + p.clientWidth >= p.scrollWidth - 4;
    setEtat({ debut: p.scrollLeft <= 4, fin, actif: fin ? cartes.length - 1 : Math.round(p.scrollLeft / (pas + 16)) });
  };
  useEffect(() => {
    maj();
    const p = piste.current;
    if (!p || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(maj);
    ro.observe(p);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartes.length]);
  const defiler = (sens: number) => { const p = piste.current; if (p) p.scrollBy({ left: sens * p.clientWidth * 0.85, behavior: "smooth" }); };
  const aller = (i: number) => { const p = piste.current; const c = p?.children[i] as HTMLElement | undefined; if (p && c) p.scrollTo({ left: c.offsetLeft - p.offsetLeft, behavior: "smooth" }); };
  const deborde = !(etat.debut && etat.fin);
  return (
    <div className="relative" role="region" aria-roledescription="carrousel">
      <div ref={piste} onScroll={maj} tabIndex={deborde ? 0 : undefined}
        className="relative flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {cartes.map((c, i) => <div key={i} className={`snap-start shrink-0 flex ${largeur}`}>{c}</div>)}
      </div>
      {deborde && [-1, 1].map((sens) => (
        <button key={sens} type="button" onClick={() => defiler(sens)} disabled={sens < 0 ? etat.debut : etat.fin}
          aria-label={sens < 0 ? tx("Précédent") : tx("Suivant")}
          className={`hidden @min-[640px]:flex absolute top-1/2 -translate-y-1/2 ${sens < 0 ? "-left-4" : "-right-4"} z-10 w-11 h-11 rounded-full items-center justify-center bg-white text-[#111111] shadow-lg transition-opacity disabled:opacity-0 disabled:pointer-events-none`}>
          {sens < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
        </button>
      ))}
      {deborde && (
        <div className="flex justify-center gap-1.5 mt-4">
          {cartes.map((_, i) => (
            <button key={i} type="button" onClick={() => aller(i)} aria-label={`${i + 1} / ${cartes.length}`}
              className="h-2 rounded-full transition-all" style={{ width: i === etat.actif ? 22 : 8, background: i === etat.actif ? accent : `${accent}30` }} />
          ))}
        </div>
      )}
    </div>
  );
}

// Image d'une carte multicolonne (comme Shopify) : largeur dans la colonne et format.
// « adapte » montre l'image entière (capture, témoignage) ; sans réglage : paysage 4:3, comme avant.
function imageCarte(config: Record<string, any>) {
  const largeur = config.largeurImage === "tiers" ? "w-1/3" : config.largeurImage === "moitie" ? "w-1/2" : "w-full";
  const format = { adapte: "h-auto", portrait: "aspect-[3/4] object-cover", carre: "aspect-square object-cover", cercle: "aspect-square object-cover" }[config.rapportImage as string] ?? "aspect-[4/3] object-cover";
  const centre = config.alignement === "centre" && largeur !== "w-full" ? " mx-auto" : "";
  return `${largeur} ${format}${centre}`;
}

function MulticolonneSection({ config, accent, surface, radius }: { config: Record<string, any>; accent: string; surface: string; radius: string }) {
  const tx = useT();
  const cartes: any[] = elementsRemplis("multicolonne", config);
  const cols = Math.min(4, Math.max(2, Math.min(Number(config.colonnes) || 3, cartes.length))); // jamais de colonne vide à droite
  const colsMobile = Number(config.colonnesMobile) === 2 ? 2 : 1;
  return (
    <FondSection accent={accent}><div className={classeAlignement(config.alignement)}>
      {config.titre && <h2 className="text-2xl font-bold mb-8">{tx(config.titre)}</h2>}
      <Carrousel accent={accent} largeur={`${colsMobile === 2 ? "w-[46%]" : "w-[82%]"} ${cols === 2 ? "@min-[640px]:w-[calc((100%-1rem)/1.6)]" : cols === 4 ? "@min-[640px]:w-[calc((100%-1rem)/2.3)] @min-[1024px]:w-[calc((100%-3rem)/3.6)]" : "@min-[640px]:w-[calc((100%-1rem)/1.6)] @min-[1024px]:w-[calc((100%-2rem)/2.6)]"}`}>
        {cartes.map((c, i) => {
          const lien = lienSur(c.lien);
          return (
            <div key={i} className={`w-full flex flex-col gap-3 ${c.image ? "" : "p-5 rounded-2xl"}`} style={c.image ? undefined : { background: surface }}>
              {c.image && <Photo src={c.image} legende={c.titre || config.titre} className={imageCarte(config)} style={{ borderRadius: config.rapportImage === "cercle" ? "9999px" : radius, background: surface }} />}
              {c.titre && <h3 className="text-lg font-bold">{tx(c.titre)}</h3>}
              {c.texte && <TexteRiche texte={tx(c.texte)} alignement={config.alignement} className="text-[15px] leading-relaxed opacity-75" />}
              {lien && c.lienTexte && <a href={lien} className="text-sm font-semibold underline underline-offset-4" style={{ color: accent }}>{tx(c.lienTexte)}</a>}
            </div>
          );
        })}
      </Carrousel>
    </div></FondSection>
  );
}

function ReductibleSection({ config, accent, radius }: { config: Record<string, any>; accent: string; radius: string }) {
  const tx = useT();
  const rangees: any[] = elementsRemplis("reductible", config);
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h2 className="text-2xl font-bold mb-6">{tx(config.titre)}</h2>}
      <div className="max-w-3xl border-y divide-y" style={{ borderColor: `${accent}15` }}>
        {rangees.map((r, i) => (
          <details key={i} open={config.premiereOuverte !== false && i === 0} className="group py-4" style={{ borderColor: `${accent}15` }}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
              {tx(r.titre)}<ChevronDown size={18} className="flex-shrink-0 transition-transform group-open:rotate-180" style={{ color: accent }} />
            </summary>
            <div className="pt-4 space-y-4">
              {r.image && <Photo src={r.image} legende={r.titre} className="w-full h-auto" style={{ borderRadius: radius }} />}
              {r.contenu && <TexteRiche texte={tx(r.contenu)} className="text-[16px] leading-relaxed opacity-80" />}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

// ─── Features Section ─────────────────────────────────────────────────────────
function FeaturesSection({ config, accent, surface, digital }: { config: Record<string, any>; accent: string; surface: string; radius: string; digital?: boolean }) {
  const tx = useT();
  const items: { icone: string; titre: string; texte: string }[] = elementsRemplis("features", config).filter((it: { titre?: string; texte?: string }) => !digital || !PARLE_LIVRAISON.test(`${it.titre ?? ""} ${it.texte ?? ""}`));
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <Carrousel accent={accent}>
        {items.map((item, i) => (
          <div key={i} className="w-full flex gap-4 p-5 rounded-2xl" style={{ background: surface }}>
            <div className="text-2xl flex-shrink-0 w-10 h-10 flex items-center justify-center rounded-xl" style={{ background: `${accent}15` }}><IconeAvantage icone={item.icone} couleur={accent} /></div>
            <div>
              {plein(item.titre) && <p className="font-bold text-sm mb-1">{tx(item.titre)}</p>}
              {plein(item.texte) && <p className="text-[15px] opacity-70 leading-relaxed">{tx(item.texte)}</p>}
            </div>
          </div>
        ))}
      </Carrousel>
    </div>
  );
}

// ─── Howto Section ────────────────────────────────────────────────────────────
function HowtoSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  const steps: { num: string; titre: string; texte: string; image?: string }[] = elementsRemplis("howto", config).map((st: any) => ({ ...st, titre: plein(st.titre) ? st.titre : "", texte: plein(st.texte) ? st.texte : "" }));
  const [open, setOpen] = useState<number | null>(0);
  // Carte d'une étape (carrousel / colonnes) : image en tête, puis numéro, titre, texte.
  const carte = (step: (typeof steps)[number], i: number, classe = "") => (
    <div key={i} className={`w-full rounded-2xl overflow-hidden flex flex-col ${classe}`} style={{ background: surface }}>
      {step.image && <Photo src={step.image} legende={step.titre || config.titre} className="w-full aspect-[4/3] object-cover" />}
      <div className="p-5">
        <span className="font-black text-sm" style={{ color: accent }}>{tx(step.num)}</span>
        <p className="font-bold text-base mt-1 mb-1">{tx(step.titre)}</p>
        {step.texte && <p className="text-[15px] opacity-70 leading-relaxed">{tx(step.texte)}</p>}
      </div>
    </div>
  );
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      {config.style === "carrousel" || config.style === "colonnes" ? (
        <Carrousel accent={accent}>{steps.map((step, i) => carte(step, i))}</Carrousel>
      ) : config.style === "accordeon" ? (
        <div className="space-y-2 max-w-3xl">
          {steps.map((step, i) => (
            <div key={i} className="rounded-2xl overflow-hidden" style={{ background: surface }}>
              <button onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center gap-4 p-5 text-left">
                <span className="font-black text-sm" style={{ color: accent }}>{tx(step.num)}</span>
                <span className="flex-1 font-semibold text-[15px]">{tx(step.titre)}</span>
                <ChevronDown size={16} className="flex-shrink-0 transition-transform duration-200" style={{ transform: open === i ? "rotate(180deg)" : "", color: accent }} />
              </button>
              {open === i && (
                <div className="px-5 pb-5 text-[15px] leading-relaxed">
                  <p className="opacity-70">{tx(step.texte)}</p>
                  {step.image && <Photo src={step.image} legende={step.titre || config.titre} className="mt-4 w-full max-h-80 object-cover rounded-xl" />}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <Carrousel accent={accent}>
          {steps.map((step, i) => (
            <div key={i} className="w-full flex flex-col gap-3 items-start p-5 rounded-2xl" style={{ background: surface }}>
              <div className="w-11 h-11 rounded-2xl font-black text-sm flex items-center justify-center flex-shrink-0" style={{ background: `${accent}15`, color: accent }}>{tx(step.num)}</div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-base mb-1">{tx(step.titre)}</p>
                <p className="text-[15px] opacity-70 leading-relaxed">{tx(step.texte)}</p>
                {step.image && <Photo src={step.image} legende={step.titre || config.titre} className="mt-3 w-full max-h-72 object-cover rounded-xl" />}
              </div>
            </div>
          ))}
        </Carrousel>
      )}
    </div>
  );
}

// ─── Avis clients (même rendu dans l'onglet Description et en section seule) ─
function ReviewsBlock({ cfg, avis, moyenne, accent, surface, radius, tenantId, produitId }: {
  cfg: Record<string, any>; avis: Avis[]; moyenne: number; accent: string; surface: string; radius: string; tenantId: string; produitId: string;
}) {
  const tx = useT();
  const etoiles = cfg.couleurEtoiles || accent;
  const liste = avis.slice(0, Number(cfg.max) || 20);
  return (
    <div className="space-y-8">
      {liste.length > 0 ? (
        <>
          {cfg.afficherResume !== false && <RatingBreakdown avis={avis} accent={etoiles} moyenne={moyenne} />}
          {cfg.afficherResume !== false && <div className="h-px" style={{ background: `${accent}12` }} />}
          <div className={cfg.disposition === "liste" ? "space-y-3" : "grid gap-4 @min-[640px]:grid-cols-2"}>
            {liste.map(a => (
              <div key={a.id} className="p-5 rounded-2xl" style={{ background: surface, border: `1px solid ${accent}10` }}>
                <div className="flex items-center justify-between mb-2">
                  <Stars note={a.note} size={14} accent={etoiles} />
                  {cfg.afficherVerifie !== false && a.verifie && <span className="text-[11px] text-emerald-500 font-bold flex items-center gap-0.5"><Check size={10} />{" "}{tx("Achat vérifié")}</span>}
                </div>
                {a.titre && <p className="font-semibold text-[15px] mb-1">{tx(a.titre)}</p>}
                {a.commentaire && <p className="text-[15px] leading-relaxed" style={{ opacity: 0.7 }}>{tx(a.commentaire)}</p>}
                <p className="text-xs mt-3 font-semibold" style={{ opacity: 0.4 }}>— {tx(a.client?.nom) || tx("Client")}</p>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="text-center py-10">
          <Star size={32} className="mx-auto mb-3" style={{ opacity: 0.12, color: etoiles }} />
          <p className="font-medium text-[15px]" style={{ opacity: 0.4 }}>{tx("Soyez le premier à laisser un avis.")}</p>
        </div>
      )}
      {cfg.afficherFormulaire !== false && <AvisForm tenantId={tenantId} produitId={produitId} accent={accent} surface={surface} radius={radius} />}
    </div>
  );
}

// ─── Testimonials Section ─────────────────────────────────────────────────────
function TestimonialsSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  const items: { nom: string; note: number; texte: string; avatar?: string; photo?: string }[] = elementsRemplis("testimonials", config);
  if (!items.length) return null;
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <div className="grid @min-[640px]:grid-cols-2 gap-4 max-w-3xl">
        {items.map((item, i) => (
          <div key={i} className="p-6 rounded-2xl" style={{ background: surface }}>
            {/* Photo du client avec le produit ou capture de l'avis (C5) */}
            {item.photo && <Photo src={item.photo} legende={item.nom ? tx("avis de {0}", item.nom) : config.titre} className="w-full h-auto max-h-96 object-contain rounded-xl mb-4" />}
            {Number(item.note) > 0 && <Stars note={Number(item.note)} size={14} accent={accent} />}
            {plein(item.texte) && <p className="text-[15px] leading-relaxed opacity-75 mt-4 italic">"{tx(item.texte)}"</p>}
            {(item.nom || item.avatar) && (
              <div className="flex items-center gap-2 mt-4">
                {item.avatar ? (
                  <img src={item.avatar} alt={item.nom} loading="lazy" decoding="async" className="w-8 h-8 rounded-full object-cover" />
                ) : (
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: `${accent}25`, color: accent }}>{tx(item.nom[0])}</div>
                )}
                <p className="text-sm font-semibold">{tx(item.nom)}</p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Ingredients Section ──────────────────────────────────────────────────────
function IngredientsSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  // Chaque élément : image et/ou texte (titre, détail) — l'un ou l'autre suffit.
  const items: { nom?: string; desc?: string; image?: string }[] = elementsRemplis("ingredients", config).map((it: any) => ({ ...it, nom: plein(it.nom) ? it.nom : "" }));
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-4">{tx(config.titre)}</h3>}
      {config.texte && <p className="text-sm opacity-60 mb-8 max-w-2xl leading-relaxed">{tx(config.texte)}</p>}
      <div className="grid @min-[640px]:grid-cols-2 gap-3 max-w-3xl">
        {items.map((item, i) => (
          <div key={i} className="rounded-xl overflow-hidden" style={{ background: surface }}>
            {item.image && <Photo src={item.image} legende={item.nom || config.titre} className="w-full aspect-[4/3] object-cover" />}
            {(item.nom || item.desc) && (
              <div className="flex items-start gap-3 p-4">
                {!item.image && <div className="w-1.5 h-1.5 rounded-full mt-2 flex-shrink-0" style={{ background: accent }} />}
                <div>
                  {item.nom && <p className="text-sm font-semibold">{tx(item.nom)}</p>}
                  {item.desc && <p className="text-xs opacity-50 mt-0.5 leading-relaxed whitespace-pre-line">{tx(item.desc)}</p>}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Size Guide Section ───────────────────────────────────────────────────────
function SizeGuideSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  const headers: string[] = config.headers || [];
  const rows: { cells: string[] }[] = config.rows || [];
  if (!rows.length) return null;
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <div className="overflow-x-auto max-w-3xl">
        <table className="w-full text-sm min-w-[400px]">
          <thead>
            <tr style={{ background: accent }}>
              {headers.map((h, i) => (
                <th key={i} className="py-3 px-4 text-left font-bold text-white text-xs">{tx(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} style={{ background: i % 2 === 0 ? surface : "transparent" }}>
                {row.cells.map((cell, j) => (
                  <td key={j} className="py-3 px-4" style={{ fontWeight: j === 0 ? 700 : 400, color: j === 0 ? accent : "inherit", opacity: j === 0 ? 1 : 0.7 }}>{tx(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Guarantee Section ────────────────────────────────────────────────────────
function GuaranteeSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  const items: { icone: string; titre: string; texte: string }[] = elementsRemplis("guarantee", config);
  if (!items.length) return null;
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <Carrousel accent={accent}>
        {items.map((item, i) => (
          <div key={i} className="w-full flex items-start gap-4 p-5 @min-[900px]:p-6 rounded-2xl" style={{ background: surface }}>
            <span className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: `${accent}15` }}><IconeAvantage icone={item.icone} taille={24} couleur={accent} /></span>
            <div className="min-w-0">
              <p className="font-bold text-[15px] mb-1">{tx(item.titre)}</p>
              <p className="text-sm opacity-65 leading-relaxed">{tx(item.texte)}</p>
            </div>
          </div>
        ))}
      </Carrousel>
    </div>
  );
}

// ─── Bundle Section ───────────────────────────────────────────────────────────
function BundleSection({ config, accent, surface, slug }: { config: Record<string, any>; accent: string; surface: string; radius: string; slug: string }) {
  const tx = useT();
  const items: { nom: string; imageUrl: string; prix: string }[] = elementsRemplis("bundle", config).map((it: any) => ({ ...it, nom: plein(it.nom) ? it.nom : "" }));
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-6">{tx(config.titre)}</h3>}
      <div className="flex flex-wrap gap-4 items-center mb-6">
        {items.map((item, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span className="text-2xl opacity-30 font-bold">+</span>}
            <div className="flex items-center gap-3 p-3 rounded-2xl" style={{ background: surface }}>
              {item.imageUrl
                ? <Photo src={item.imageUrl} legende={item.nom || config.titre} className="w-12 h-12 rounded-xl object-cover" />
                : <div className="w-12 h-12 rounded-xl" style={{ background: `${accent}15` }} />}
              <div>
                <p className="text-sm font-semibold">{tx(item.nom)}</p>
                {item.prix && <p className="text-xs font-bold" style={{ color: accent }}>{item.prix}</p>}
              </div>
            </div>
          </React.Fragment>
        ))}
      </div>
      {config.ctaTexte && (
        <Link href={`/${slug}/produits`} className="inline-flex items-center gap-2 px-8 py-3 rounded-2xl font-bold text-sm"
          style={{ background: accent, color: "#fff" }}>{tx(config.ctaTexte)}</Link>
      )}
    </div>
  );
}

// ─── Comparison Section ───────────────────────────────────────────────────────
function ComparisonSection({ config, accent, surface }: { config: Record<string, any>; accent: string; surface: string }) {
  const tx = useT();
  const headers: string[] = config.headers || [];
  const rows: { cells: string[] }[] = elementsRemplis("comparison", config);
  const images: string[] = config.images || [];
  return (
    <div className="py-12 border-t" style={{ borderColor: `${accent}10` }}>
      {config.titre && <h3 className="text-2xl font-bold mb-8">{tx(config.titre)}</h3>}
      <div className="overflow-x-auto">
        {images.some(Boolean) && (
          <div className="grid gap-2 mb-2 min-w-[360px]" style={{ gridTemplateColumns: `repeat(${headers.length}, minmax(0,1fr))` }}>
            {headers.map((_, k) => images[k]
              ? <Photo key={k} src={images[k]} legende={headers[k]} className="w-full aspect-square object-cover rounded-xl" />
              : <div key={k} />)}
          </div>
        )}
        <div className="rounded-2xl border overflow-hidden min-w-[360px]" style={{ borderColor: `${accent}18` }}>
        <table className="w-full text-sm @min-[900px]:text-[15px]">
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={i} className="py-3 px-4 @min-[900px]:py-4 @min-[900px]:px-6 text-left text-xs @min-[900px]:text-sm font-bold"
                  style={{ background: i === 1 ? accent : surface, color: i === 1 ? "#fff" : "inherit", width: i === 0 ? "28%" : undefined }}>
                  {tx(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.cells.map((cell, j) => (
                  <td key={j} className="py-3 px-4 @min-[900px]:py-4 @min-[900px]:px-6 border-t"
                    style={{ borderColor: `${accent}10`, fontWeight: j === 1 ? 700 : 400, color: j === 1 ? accent : "inherit", opacity: j === 0 ? 0.65 : 1, background: j === 1 ? `${accent}08` : undefined }}>{plein(cell) ? tx(cell) : ""}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

// ─── Produit digital ─────────────────────────────────────────────────────────
// Il se paie en ligne : pas de paiement en ligne pour l'instant, l'achat n'est pas possible.
// ─── FAQ produit (questions spécifiques au produit, définies par le marchand) ──
function ProduitFaqSection({ faq, accent, surface }: { faq: { question: string; reponse: string; image?: string }[]; accent: string; surface: string }) {
  const tx = useT();
  const [open, setOpen] = React.useState<number | null>(null);
  return (
    <section className="max-w-3xl mx-auto px-4 py-10">
      <h2 className="text-xl font-bold mb-6" style={{ color: accent }}>{tx("Questions fréquentes")}</h2>
      <div className="space-y-3">
        {faq.map((item, idx) => (
          <div key={idx} className="rounded-2xl overflow-hidden border" style={{ borderColor: `${accent}18`, background: surface }}>
            <button
              onClick={() => setOpen(open === idx ? null : idx)}
              className="w-full flex items-center justify-between gap-4 p-5 text-left"
            >
              <span className="font-semibold text-sm leading-snug">{tx(item.question)}</span>
              <ChevronDown size={16} style={{ color: accent, flexShrink: 0, transform: open === idx ? "rotate(180deg)" : "none", transition: "transform .2s" }} />
            </button>
            {open === idx && (
              <div className="px-5 pb-5 text-sm leading-relaxed border-t" style={{ borderColor: `${accent}10` }}>
                <p className="opacity-80 pt-4">{tx(item.reponse)}</p>
                {item.image && <Photo src={item.image} legende={item.question} className="mt-4 w-full max-h-96 object-cover rounded-xl" />}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Programme de la formation (aperçu avant achat) ──────────────────────────
function embedVideoLecon(l: { videoType: string | null; videoUrl: string | null }): string | null {
  if (!l.videoUrl) return null;
  if (l.videoType === "youtube") {
    const m = l.videoUrl.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/);
    return m ? `https://www.youtube.com/embed/${m[1]}` : l.videoUrl;
  }
  if (l.videoType === "vimeo") {
    const m = l.videoUrl.match(/vimeo\.com\/(\d+)/);
    return m ? `https://player.vimeo.com/video/${m[1]}` : l.videoUrl;
  }
  return l.videoUrl;
}

function FormationCurriculumSection({ chapitres, accent, surface }: {
  chapitres: NonNullable<ProductPageClientProps["produit"]["formationCurriculum"]>["chapitres"];
  accent: string; texte: string; surface: string;
}) {
  const tx = useT();
  const toutesLecons = chapitres.flatMap(c => c.lecons);
  const totalDuree = toutesLecons.reduce((s, l) => s + (l.duree ?? 0), 0);
  const [apercuId, setApercuId] = useState<string | null>(null);
  const apercu = toutesLecons.find(l => l.id === apercuId) ?? null;
  const embed = apercu ? embedVideoLecon(apercu) : null;

  return (
    <section className="max-w-3xl mx-auto px-4 py-10">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-2">
        <h2 className="text-xl font-bold" style={{ color: accent }}>{tx("Programme de la formation")}</h2>
        <p className="text-xs opacity-50">
          {chapitres.length} chapitre{chapitres.length > 1 ? "s" : ""} · {toutesLecons.length}{" "}{tx("leçon")}{toutesLecons.length > 1 ? "s" : ""}
          {totalDuree > 0 && tx(" · {0} min", Math.round(totalDuree / 60))}
        </p>
      </div>

      {apercu && (
        <div className="mb-6 rounded-2xl overflow-hidden" style={{ border: `1px solid ${accent}25` }}>
          <div className="px-4 py-2.5 flex items-center justify-between" style={{ background: `${accent}10` }}>
            <span className="text-xs font-bold" style={{ color: accent }}>{tx("Aperçu gratuit —")}{" "}{tx(apercu.titre)}</span>
            <button onClick={() => setApercuId(null)} className="text-xs opacity-50 hover:opacity-80">{tx("Fermer ✕")}</button>
          </div>
          {apercu.type === "video" && embed && (
            <div className="relative w-full" style={{ paddingBottom: "56.25%", background: "#000" }}>
              {apercu.videoType === "upload"
                ? <video src={embed} controls className="absolute inset-0 w-full h-full object-cover" />
                : <iframe src={embed} className="absolute inset-0 w-full h-full border-0" allowFullScreen />}
            </div>
          )}
          {apercu.type === "audio" && apercu.audioUrl && <audio src={apercu.audioUrl} controls className="w-full p-4" />}
          {apercu.contenu && <div className="p-4 text-sm leading-relaxed" style={{ opacity: 0.8, whiteSpace: "pre-line" }}>{tx(apercu.contenu)}</div>}
        </div>
      )}

      <div className="space-y-4">
        {chapitres.map((ch, ci) => (
          <div key={ch.id} className="rounded-2xl overflow-hidden" style={{ background: surface }}>
            <p className="text-xs font-bold uppercase tracking-widest px-4 pt-4 pb-2 opacity-50">{tx("Chapitre")}{" "}{ci + 1} · {tx(ch.titre)}</p>
            <div className="pb-2">
              {ch.lecons.map(l => {
                const Icon = l.type === "video" ? PlayCircle : l.type === "audio" ? Headphones : FileText;
                return (
                  <div key={l.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon size={14} style={{ opacity: 0.35, flexShrink: 0 }} />
                      <span className="text-sm truncate" style={{ opacity: l.gratuite ? 1 : 0.6 }}>{tx(l.titre)}</span>
                      {l.duree ? <span className="text-[10px] opacity-35 flex-shrink-0">{Math.round(l.duree / 60)} min</span> : null}
                    </div>
                    {l.gratuite ? (
                      <button onClick={() => setApercuId(l.id)}
                        className="text-[10px] font-bold px-2.5 py-1 rounded-full flex-shrink-0"
                        style={{ background: `${accent}15`, color: accent }}>
                        {tx("Aperçu gratuit")}
                      </button>
                    ) : (
                      <Lock size={12} style={{ opacity: 0.25, flexShrink: 0 }} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Lien d'affiliation (marchand Axso connecté qui veut recommander ce produit) ────
// Le lien se prend dans son espace affilié, sur le site Axso (la vitrine peut être sur un sous-domaine).
function AffiliateLinkButton({ nom, accent, surface }: { nom: string; accent: string; surface: string }) {
  const tx = useT();
  return (
    <div className="rounded-xl p-4" style={{ background: surface }}>
      <p className="text-xs font-bold flex items-center gap-1.5 mb-1" style={{ color: accent }}>
        <Share2 size={12} />{" "}{tx("Recommandez ce produit")}
      </p>
      <p className="text-xs opacity-55 mb-2.5">{tx("Touchez une commission sur chaque vente payée en ligne grâce à votre lien, versée par Axso.")}</p>
      <a href={`${adresseSite()}/affilie/catalogue?q=${encodeURIComponent(nom)}`} target="_blank" rel="noopener noreferrer"
        className="inline-block text-xs font-bold px-4 py-2 rounded-xl" style={{ background: accent, color: "#fff" }}>
        {tx("Obtenir mon lien d'affiliation")}
      </a>
    </div>
  );
}

// ─── Boutique digitale ───────────────────────────────────────────────────────
// Sections reprises dans les onglets de la fiche digitale, jamais répétées dessous.
const DANS_ONGLETS = new Set(["description", "reviews", "faq"]);

function OngletsDigitaux({ onglets, accent, surface }: { onglets: { id: string; titre: string; contenu: React.ReactNode }[]; accent: string; surface: string }) {
  const tx = useT();
  const [actif, setActif] = useState(onglets[0]?.id);
  if (!onglets.length) return null;
  const courant = onglets.find(o => o.id === actif) ?? onglets[0];
  return (
    <section className="mt-12 px-4 @min-[640px]:px-10 pt-5 pb-10 rounded-[20px]" style={{ background: surface }}>
      <div role="tablist" className="flex gap-1.5 overflow-x-auto pb-7">
        {onglets.map((o, i) => (
          <button key={o.id} type="button" role="tab" aria-selected={o === courant} onClick={() => setActif(o.id)}
            className={`px-4 h-11 rounded-[10px] text-[15px] font-medium whitespace-nowrap flex-shrink-0 transition-colors ${i === 0 ? "ml-auto" : ""} ${i === onglets.length - 1 ? "mr-auto" : ""}`}
            style={o === courant ? { background: accent, color: "#fff" } : { opacity: 0.65 }}>{tx(o.titre)}</button>
        ))}
      </div>
      <div role="tabpanel" className="max-w-3xl mx-auto [&_section]:!py-0 [&_section]:!px-0">{courant.contenu}</div>
    </section>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export function ProductPageClient({ produit, tenant, produitsSimilaires, sansPied }: ProductPageClientProps & { sansPied?: boolean }) {
  const tx = useT();
  const { fmt } = usePrix();
  const { slug, devise, accent, fond, texte, surface, radius, whatsapp, whatsappNumero, nomBoutique, certifie } = tenant;

  // ─── Layout + Boutons (config globale du builder, comme sur la page d'accueil) ──
  const layoutCfg = tenant.layout ?? {};
  // Largeur libre choisie par le marchand : une classe max-w-[…] construite à l'exécution n'est jamais générée par Tailwind.
  // Boutique digitale : une seule présentation (image + achat, puis onglets), jamais celle du physique.
  const vitrineDigitale = !!tenant.boutiqueDigitale && TYPES_NUMERIQUES.has(produit.type);
  // Boutique digitale : même largeur que l'en-tête et l'accueil de son thème (1160 px + marges).
  const largeurMax = vitrineDigitale ? 1208 : (layoutCfg.largeurContainer || "1440px");

  const boutonsCfg = tenant.boutons ?? {};
  const btnStyle = boutonsCfg.style || "filled";
  const btnRempli = !["outlined", "ghost"].includes(btnStyle);
  const btnRadiusPx = btnStyle === "pill" ? "999px" : btnStyle === "square" ? "0px" : radius;
  const TAILLE_MAP: Record<string, { padY: string; text: string }> = {
    sm: { padY: "10px", text: "13px" },
    md: { padY: "14px", text: "15px" },
    lg: { padY: "16px", text: "16px" },
    xl: { padY: "20px", text: "18px" },
  };
  const btnTaille = TAILLE_MAP[boutonsCfg.taille || "lg"];
  const HOVER_CLASS: Record<string, string> = {
    lighten: "hover:brightness-110",
    darken: "hover:brightness-90",
    scale: "hover:scale-[1.02] active:scale-[0.98]",
    glow: "axs-btn-glow",
    slide: "hover:translate-x-0.5",
  };
  const btnHoverClass = `transition-all ${HOVER_CLASS[boutonsCfg.hover || "scale"] ?? HOVER_CLASS.scale}`;
  const btnAchatSizing: React.CSSProperties = {
    borderRadius: btnRadiusPx,
    padding: `${btnTaille.padY} 24px`,
    fontSize: btnTaille.text,
  };

  // Sections resolution
  const pp = tenant.productPage;
  const sections: ProdSection[] = pp?.sections?.length ? pp.sections : DEFAULT_SECTIONS;
  const getSec = (type: string) => sections.find(s => s.type === type);
  const isOn   = (type: string) => getSec(type)?.actif !== false;

  // Mise en page globale de la fiche produit — 4 arrangements possibles
  const layoutMode: "amazon" | "classic" | "minimal" | "fullwidth" | "digital" = vitrineDigitale ? "digital" : (pp?.layout as any) || "amazon";

  // Derived config
  const galCfg     = cfgDe(getSec("gallery"));
  const infoCfg    = cfgDe(getSec("info"));
  const descCfg    = cfgDe(getSec("description"));
  const simCfg     = cfgDe(getSec("similar"));
  const avisCfg    = cfgDe(getSec("reviews"));

  const zoomEnabled    = galCfg.zoom !== false;
  const stickyGallery  = galCfg.sticky !== false;
  const galleryStyle: "vertical-thumbs" | "horizontal-thumbs" | "dots" = galCfg.style || "vertical-thumbs";
  const showBreadcrumbs = isOn("info") && infoCfg.breadcrumbs !== false;
  const showBadges      = isOn("info") && infoCfg.badges !== false;
  // Produits digitaux : pas de stock, de quantité ni de livraison physique.
  const estDigital      = TYPES_NUMERIQUES.has(produit.type);
  // Stock suivi seulement pour le physique (dropshipping : stock chez le fournisseur ; packs : pas de stock)
  // et si le marchand l'a demandé (case « Suivre le stock »).
  const stockSuivi      = produit.type === "physique" && produit.suivreStock !== false;
  const showStock       = isOn("info") && infoCfg.stock !== false && stockSuivi;
  const showAiDesc      = descCfg.ai !== false;
  const benefices: string[] = Array.isArray(infoCfg.benefices) ? infoCfg.benefices.filter(plein).slice(0, 5) : [];
  const similarTitre    = simCfg.titre || "Vous aimerez aussi";

  // Tailles strictement optionnelles : sans variante « Taille / Pointure / Size », ni sélecteur ni guide des tailles.
  // Produit numérique : jamais de tailles (ni sélecteur ni guide), les autres variantes (format, formule…) restent.
  const variantes     = estDigital ? produit.variantes.filter(v => !/taille|pointure|size/i.test(v.nom)) : produit.variantes;
  const aDesTailles   = variantes.some(v => /taille|pointure|size/i.test(v.nom));
  // « Quantité & achat » masquée seulement si la Commande express prend le relais sur cette fiche (D1) : jamais de fiche sans bouton pour commander.
  const rightSections = sections.filter(s => RIGHT_COL.has(s.type) && (s.actif || (s.type === "quantity" && !tenant.commandeExpress)) && (s.type !== "variants" || variantes.length > 0));
  const countdownSec  = sections.find(s => s.type === "countdown" && s.actif);
  // Section ajoutée mais jamais remplie : pas affichée (A11).
  const belowSections = sections.filter(s => !(vitrineDigitale && DANS_ONGLETS.has(s.type)) && BELOW_TYPES.has(s.type) && s.actif && sectionRemplie(s) && (s.type !== "sizeguide" || aDesTailles));
  const descEnAccordeon = descCfg.accordeon === true;

  // State
  const [selectedVariante, setSelectedVariante] = useState<Variante | null>(null);
  const gros = produit.gros ?? null;
  const pasQte = gros?.multiple && gros.multiple > 1 ? gros.multiple : 1;
  const qteMin = Math.max(gros?.min ?? 1, pasQte);
  const [quantite, setQuantite] = useState(qteMin);
  const [tab, setTab] = useState<"description" | "livraison" | "avis">("description");
  const router = useRouter();

  // Variante payée à son prix (le serveur la refacture à la commande).
  const prixBaseEffectif = selectedVariante?.prix || produit.prixAffiche;
  const prixEffectif = prixPourQuantite(prixBaseEffectif, gros, quantite);
  const grilleGros = grilleAffichage(prixBaseEffectif, gros);
  const stockEffectif = selectedVariante !== null ? selectedVariante.stock : produit.stock;
  const enRupture     = stockSuivi && stockEffectif <= 0;
  // Remise (C3) calculée sur le prix réellement affiché (variante, palier) : jamais de « -X % » sans prix barré.
  const remise = produit.prixCompareAffiche ? pourcentageRemise(prixEffectif, produit.prixCompareAffiche) : 0;
  const qteMax = stockSuivi ? Math.max(qteMin, stockEffectif) : gros ? (gros.max ?? 9999) : 10;
  const qtePossible = (q: number) => Math.min(Math.ceil(Math.max(qteMin, q) / pasQte) * pasQte, gros?.max ?? Infinity);

  // Bloc d'achat (bouton Commander) : repère de la barre fixe mobile (C1) et des rappels « Commander » (C2).
  const achatRef = useRef<HTMLDivElement>(null);
  const [achatDepasse, setAchatDepasse] = useState(false);
  useEffect(() => {
    const el = achatRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    // Barre affichée une fois le bouton passé au-dessus de l'écran (pas avant de l'avoir vu).
    const io = new IntersectionObserver(([e]) => setAchatDepasse(!e.isIntersecting && (layoutMode === "digital" || e.boundingClientRect.top < 0)));
    io.observe(el);
    return () => io.disconnect();
  }, [layoutMode]);
  const qteSec = rightSections.find(s => s.type === "quantity");
  const qteCfg = cfgDe(qteSec);
  const peutCommander = !!qteSec;
  const barreFixe = peutCommander && qteCfg.barreFixe !== false && !tenant.expressCollant && achatDepasse;
  // Clic sur « Commander » pris en compte tout de suite : enfoncement (APPUI) puis indicateur rotatif
  // jusqu'à la page de commande ; second clic ignoré. Retour arrière (bfcache, historique) : bouton rendu.
  const [enCommande, setEnCommande] = useState<"" | "site" | "whatsapp">("");
  useEffect(() => {
    const rendre = () => setEnCommande("");
    window.addEventListener("pageshow", rendre);
    window.addEventListener("popstate", rendre);
    return () => { window.removeEventListener("pageshow", rendre); window.removeEventListener("popstate", rendre); };
  }, []);
  const APPUI = "motion-safe:active:scale-[0.97] motion-safe:duration-100";
  const texteCommander = enRupture ? tx("Indisponible") : (tx(qteCfg.texteBouton) || tx(produit.texteBoutonAchat) || tx((vitrineDigitale && boutonDuType(produit.type)) || (estDigital ? "Acheter maintenant" : "Commander")));
  // C2 : rappel « Commander » des sections de contenu : ramène au bloc d'achat ; si la Commande express
  // le remplace (« Quantité & achat » masquée), ouvre directement son formulaire (data-axso-commande).
  const rappelCommander = (sec: ProdSection) => CONTENU.has(sec.type) && sec.config?.boutonCommander === true && (peutCommander || tenant.commandeExpress) ? (
    <button type="button" data-axso-commande={peutCommander ? undefined : ""} onClick={peutCommander ? allerAuBlocAchat : undefined} disabled={enRupture}
      className={`inline-flex items-center gap-2 font-bold disabled:opacity-40 ${btnHoverClass} ${APPUI}`}
      style={{ ...btnAchatSizing, background: qteCfg.couleurBouton || accent, color: qteCfg.couleurTexteBouton || "#fff" }}>
      <ShoppingBag size={17} />{peutCommander ? texteCommander : tx("Commander")}
    </button>
  ) : null;
  const allerAuBlocAchat = () => {
    const el = achatRef.current;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.querySelector<HTMLButtonElement>("button[data-navigue]")?.focus({ preventScroll: true });
  };

  // Pas de panier : on commande ce produit directement — formulaire de commande
  // puis WhatsApp du marchand ou paiement à la livraison (physique).
  function commander(canal?: "whatsapp") {
    if (enRupture || enCommande) return;
    setEnCommande(canal ?? "site");
    const q = new URLSearchParams({ produit: produit.id, quantite: String(quantite) });
    if (canal) q.set("canal", canal); // le formulaire WhatsApp s'ouvre directement
    if (selectedVariante) q.set("variante", `${selectedVariante.nom}: ${selectedVariante.valeur}`);
    router.push(`/${slug}/checkout?${q}`);
  }

  const waNum = (whatsappNumero || whatsapp || "").replace(/\D/g, "");
  const waMsg = encodeURIComponent(`Bonjour, je suis intéressé par : ${produit.nom}`);

  // ─── Rendus réutilisés entre les 4 mises en page ("amazon" / "classic" /
  // "minimal" / "fullwidth") — évite de dupliquer la galerie, l'en-tête produit
  // et les sections de la colonne droite dans chaque branche de layout.
  const renderGallery = (opts?: { forceStyle?: "vertical-thumbs" | "horizontal-thumbs" | "dots"; forceZoom?: boolean; forceSticky?: boolean }) => (
    isOn("gallery") && (
      <ImageGallery images={produit.images} nom={produit.nom} accent={accent} radius={radius}
        zoomEnabled={opts?.forceZoom ?? zoomEnabled} sticky={opts?.forceSticky ?? stickyGallery}
        style={opts?.forceStyle ?? galleryStyle} autoplay={galCfg.diaporamaAuto === true} sectionId={getSec("gallery")?.id} />
    )
  );

  const renderCountdown = () => countdownSec && (
    <StyledSection id={countdownSec.id} style={countdownSec.style}>
      <CountdownSection config={cfgDe(countdownSec)} accent={accent} surface={surface} />
    </StyledSection>
  );

  const renderInfoHeader = () => (
    <>
      {isOn("info") && (
        <div data-axs-id={getSec("info")?.id} className="space-y-5">
          {produit.collections.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {produit.collections.map(col => (
                <Link key={col.slug} href={`/${slug}/collections/${col.slug}`}>
                  <span className="text-xs px-3 py-1 rounded-full border transition-all hover:opacity-100"
                    style={{ borderColor: `${accent}40`, color: accent, opacity: 0.8 }}>{tx(col.nom)}</span>
                </Link>
              ))}
            </div>
          )}
          {produit.marque && (
            <p className="text-xs font-semibold" style={{ color: accent }}>
              {tx("Marque :")}{" "}<span style={{ opacity: 0.6, fontWeight: 400 }}>{tx(produit.marque)}</span>
            </p>
          )}
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 break-words text-2xl @min-[640px]:text-4xl font-bold leading-tight">{tx(produit.nom)}</h1>
            <WishlistHeartButton produitId={produit.id} accent={accent} fond={surface} size={17} className="flex-shrink-0 w-10 h-10 rounded-full mt-0.5" />
          </div>
          {produit.avis.length > 0 && (
            <button onClick={() => setTab("avis")} className="flex items-center gap-2 group">
              <Stars note={produit.noteMoyenne} size={15} accent={accent} />
              <span className="text-sm font-semibold" style={{ color: accent }}>{produit.noteMoyenne.toFixed(1)}</span>
              <span className="text-sm opacity-50 group-hover:opacity-80 underline transition-opacity">{tx("{0} avis", produit.avis.length)}</span>
            </button>
          )}
          <div className="h-px" style={{ background: `${accent}12` }} />
          {showBadges && remise > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-black px-2.5 py-1 rounded-lg" style={{ background: "#EF4444", color: "#fff" }}>
                -{remise}%
              </span>
            </div>
          )}
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="text-3xl @min-[640px]:text-4xl font-black" style={{ color: accent }}>{fmt(prixEffectif, devise)}</span>
            {produit.prixCompareAffiche && produit.prixCompareAffiche > prixEffectif && (
              <span className="text-lg opacity-35 line-through">
                {fmt(produit.prixCompareAffiche, devise)}
              </span>
            )}
          </div>
          {grilleGros.length > 0 && (
            <div className="rounded-xl border px-4 py-3 text-[14px]" style={{ borderColor: `${accent}25` }}>
              <p className="font-semibold mb-1.5">{tx("Prix dégressifs")}</p>
              {/* C4 : chaque palier se choisit d'un toucher (la quantité part au formulaire de commande, où le serveur
                  applique le même palier : prix affiché = prix encaissé). Palier actif = celui de la quantité choisie. */}
              <ul className="space-y-1">
                {[...(qteMin === 1 ? [{ min: 1, prix: prixBaseEffectif, remisePct: 0 }] : []), ...grilleGros].map((p, i, t) => {
                  const actif = quantite >= p.min && !(t[i + 1] && quantite >= t[i + 1].min);
                  const q = qtePossible(p.min);
                  return (
                    <li key={p.min}>
                      <button type="button" onClick={() => setQuantite(q)} disabled={enRupture || q > qteMax} aria-pressed={actif}
                        className="w-full flex justify-between gap-4 rounded-lg px-2 py-1.5 -mx-2 text-left disabled:opacity-40"
                        style={{ fontWeight: actif ? 700 : 400, background: actif ? `${accent}14` : undefined }}>
                        <span>{p.min === 1 ? tx("1 unité") : tx("À partir de {0} unités").replace("{0}", String(p.min))}</span>
                        <span className="tabular-nums">{fmt(p.prix, devise)}{p.remisePct > 0 && <span className="opacity-50"> (−{p.remisePct}%)</span>}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {(gros?.min || pasQte > 1) && (
                <p className="mt-1.5 text-[13px] opacity-60">
                  {[gros?.min ? tx("Minimum {0} unités").replace("{0}", String(gros.min)) : null, pasQte > 1 ? tx("par multiples de {0}").replace("{0}", String(pasQte)) : null].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          )}
          {renderCountdown()}
          {showStock && (
            <div className="flex items-center gap-2 text-sm">
              {enRupture ? (
                <><div className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" /><span className="text-red-500 font-semibold">{tx("Rupture de stock")}</span></>
              ) : stockEffectif <= 10 ? (
                <><div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse flex-shrink-0" /><span className="font-medium flex items-center gap-1"><AlertTriangle size={13} className="text-amber-400" />{tx("Plus que")}{" "}<strong>{tx(stockEffectif)}</strong>{" "}{tx("en stock")}</span></>
              ) : (
                <><div className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0" /><span className="text-emerald-600 font-semibold">{tx("En stock")}</span></>
              )}
            </div>
          )}
          {/* Fiche complète : accroche + 3 bénéfices clés (au-dessus du bouton) ; sinon l'extrait de la description. */}
          {plein(infoCfg.accroche) || benefices.length > 0 ? (
            <div className="space-y-3">
              {plein(infoCfg.accroche) && <p className="text-[16px] leading-relaxed font-medium" style={{ opacity: 0.85 }}>{tx(infoCfg.accroche)}</p>}
              {benefices.length > 0 && (
                <ul className="space-y-2">
                  {benefices.map((b, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-[15px] leading-snug">
                      <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white" style={{ background: accent }}>✓</span>
                      <span>{tx(b)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : produit.description && (
            <p className="text-[15px] leading-relaxed" style={{ opacity: 0.7, paddingLeft: "12px", borderLeft: `3px solid ${accent}30` }}>
              {(() => { const d = texteBrut(tx(produit.description)); return d.length > 220 ? d.slice(0, 220) + "…" : d; })()}
            </p>
          )}
          <div className="h-px" style={{ background: `${accent}12` }} />
        </div>
      )}
    </>
  );

  const renderRightSections = (types?: string[]) => (
    <>
      {!types && !isOn("info") && renderCountdown()}
      {rightSections.filter(s => !types || types.includes(s.type)).map(sec => {
        const cfg = cfgDe(sec);
        const btnFond = cfg.couleurBouton || accent;
        const btnTexte = cfg.couleurTexteBouton || "#fff";
        // Badges de confiance : sur un produit numérique, ceux qui parlent de livraison/retours deviennent « Accès immédiat ».
        const badges = ((cfg.items ?? []) as { icone: string; texte: string }[])
          .map(b => estDigital && PARLE_LIVRAISON.test(b.texte ?? "") ? { icone: "⚡", texte: "Accès immédiat" } : b)
          .filter((b, i, t) => t.findIndex(x => x.texte === b.texte) === i);
        return (
        <StyledSection key={sec.id} id={sec.id} style={sec.style}>
          {sec.type === "variants" && variantes.length > 0 && (
            <VariantSelector variantes={variantes} accent={accent} radius={radius} cfg={cfg} suivreStock={stockSuivi}
              selected={selectedVariante} onSelect={setSelectedVariante} />
          )}
          {sec.type === "quantity" && (
            <div className="space-y-4">
              {cfg.afficherQuantite !== false && !estDigital && (
                <div className="flex items-center gap-4">
                  <span className="text-[15px] font-medium opacity-60">{tx("Quantité")}</span>
                  <div className="flex items-center border rounded-xl overflow-hidden" style={{ borderColor: `${accent}25` }}>
                    <button onClick={() => setQuantite(q => Math.max(qteMin, q - pasQte))} aria-label={tx("Diminuer la quantité")} className="w-11 h-11 flex items-center justify-center hover:opacity-80" style={{ color: accent }}><Minus size={15} /></button>
                    <span className="w-10 text-center text-base font-bold tabular-nums">{quantite}</span>
                    <button onClick={() => setQuantite(q => Math.min(qteMax, gros?.max ?? Infinity, q + pasQte))} disabled={enRupture} aria-label={tx("Augmenter la quantité")} className="w-11 h-11 flex items-center justify-center hover:opacity-80" style={{ color: accent }}><Plus size={15} /></button>
                  </div>
                </div>
              )}
              {/* Produit numérique : même bouton, le checkout le fait payer en Mobile Money (CheckoutNumerique). */}
              <div ref={achatRef} className="space-y-2.5">
                <button data-navigue onClick={() => commander()} disabled={enRupture} aria-busy={enCommande === "site"}
                  className={`w-full font-bold disabled:opacity-35 flex items-center justify-center gap-3 ${btnHoverClass} ${APPUI} ${enCommande ? "cursor-wait" : ""}`}
                  style={{
                    ...btnAchatSizing,
                    background: enRupture ? "#E0E0E0" : (btnRempli ? btnFond : "transparent"),
                    color: enRupture ? "#999" : (btnRempli ? btnTexte : btnFond),
                    border: !btnRempli ? `2px solid ${btnFond}` : "none",
                    textDecoration: btnStyle === "ghost" ? "underline" : "none",
                    boxShadow: enRupture || !btnRempli ? "none" : `0 6px 24px ${btnFond}40`,
                    ["--ax-accent-glow" as any]: `${btnFond}80`,
                  }}>
                  {enCommande === "site" ? <Loader2 size={18} className="animate-spin" /> : <ShoppingBag size={18} />}
                  {texteCommander}
                </button>
                {/* Option « Commander via WhatsApp » de la section (désactivée par défaut, à activer dans le Constructeur ;
                    l'ancien réglage afficherWhatsApp est ignoré) : vraie commande si la boutique accepte la commande
                    WhatsApp (Paramètres → Moyens de paiement), sinon simple « Contacter via WhatsApp ». */}
                {whatsappFicheActif(cfg, tenant.creeLe) && waNum && (tenant.commandeWhatsApp && produit.type === "physique" ? (
                  <button data-navigue onClick={() => commander("whatsapp")} disabled={enRupture} aria-busy={enCommande === "whatsapp"}
                    className={`flex items-center justify-center gap-2 w-full py-3.5 rounded-2xl font-semibold text-[15px] transition-all hover:opacity-90 disabled:opacity-35 ${APPUI} ${enCommande ? "cursor-wait" : ""}`}
                    style={{ background: "#25D366", color: "#fff" }}>
                    {enCommande === "whatsapp" ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}{" "}{tx("Commander via WhatsApp")}
                  </button>
                ) : (
                  <a href={`https://wa.me/${waNum}?text=${waMsg}`} target="_blank" rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 w-full py-3.5 rounded-2xl font-semibold text-[15px] border-2 transition-all hover:opacity-80"
                    style={{ borderColor: "rgba(37,211,102,0.35)", color: "#25D366", background: "rgba(37,211,102,0.05)" }}>
                    <MessageCircle size={16} />{" "}{tx("Contacter via WhatsApp")}
                  </a>
                ))}
              </div>
            </div>
          )}
          {sec.type === "trust" && (
            <div className="space-y-3">
              {showBadges && badges.length > 0 && (
                <div className={cfg.disposition === "liste" ? "space-y-2" : "grid gap-2 grid-cols-[repeat(var(--cols-m),minmax(0,1fr))] @min-[640px]:grid-cols-[repeat(var(--cols),minmax(0,1fr))]"}
                  style={cfg.disposition === "liste" ? undefined : { "--cols": badges.length === 4 ? 2 : Math.min(Number(cfg.colonnes) || 3, badges.length), "--cols-m": Math.min(Number(cfg.colonnes) || 3, badges.length, 2) } as React.CSSProperties}>
                  {badges.map((b, i) => (
                    <div key={i} className={cfg.disposition === "liste" ? "flex items-center gap-3 px-4 py-3 rounded-xl" : "flex flex-col items-center gap-1.5 py-3.5 px-2 rounded-xl text-center"} style={{ background: surface }}>
                      {b.icone && <IconeAvantage icone={b.icone} taille={20} couleur={accent} />}
                      <p className="text-xs font-semibold leading-tight" style={{ opacity: 0.7 }}>{tx(b.texte)}</p>
                    </div>
                  ))}
                </div>
              )}
              {!!produit.recevez?.length && (
                <dl className="rounded-xl p-4 space-y-2" style={{ background: surface }}>
                  <dt className="text-[15px] font-semibold">{tx("Ce que vous recevez")}</dt>
                  {produit.recevez.map((r) => (
                    <div key={r.nom} className="flex justify-between gap-4 text-sm">
                      <dt style={{ opacity: 0.6 }}>{tx(r.nom)}</dt><dd className="font-semibold text-right">{tx(r.valeur)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {cfg.afficherVendeur !== false && (
                <div className="rounded-xl p-4" style={{ background: surface }}>
                  <p className="text-xs opacity-50 mb-0.5">{tx("Vendu par")}</p>
                  <p className="text-[15px] font-semibold">
                    {tx(nomBoutique)}
                    {certifie && <span className="ml-1.5 text-[10px] text-emerald-500 font-bold">{tx("✓ Certifié Axso")}</span>}
                  </p>
                </div>
              )}
              {tenant.peutDevenirAffilie && (
                <AffiliateLinkButton nom={produit.nom} accent={accent} surface={surface} />
              )}
            </div>
          )}
        </StyledSection>
        );
      })}
    </>
  );

  return (
    // @container : la fiche s'adapte à SA largeur (et pas à l'écran) — juste aussi dans l'aperçu mobile du Constructeur.
    <NomProduit.Provider value={tx(produit.nom)}>
    <div data-axs-page="produit" className="@container break-words" style={{ backgroundColor: fond, color: texte, minHeight: "100vh" }}>

      {/* Pleine largeur : image en fond plein écran, infos en overlay */}
      {layoutMode === "fullwidth" && isOn("gallery") && produit.images[0] && (
        <BanniereDiaporama images={produit.images} nom={produit.nom} autoplay={galCfg.diaporamaAuto === true} sectionId={getSec("gallery")?.id} />
      )}

      {/* Breadcrumb */}
      {showBreadcrumbs && layoutMode !== "fullwidth" && layoutMode !== "digital" && (
        <div data-axs-id={getSec("info")?.id} className="mx-auto px-4 @min-[640px]:px-6 @min-[1024px]:px-8 py-3" style={{ maxWidth: largeurMax }}>
          <div className="flex items-center gap-1 text-xs flex-wrap" style={{ opacity: 0.45 }}>
            <Link href={`/${slug}`} className="hover:opacity-100 transition-opacity">{tx("Accueil")}</Link>
            <ChevronRight size={10} />
            <Link href={`/${slug}/produits`} className="hover:opacity-100 transition-opacity">{tx("Produits")}</Link>
            {produit.categorie && <><ChevronRight size={10} /><span>{tx(produit.categorie)}</span></>}
            <ChevronRight size={10} />
            <span className="truncate max-w-[200px]" style={{ color: texte }}>{tx(produit.nom)}</span>
          </div>
        </div>
      )}

      <main className="mx-auto px-4 @min-[640px]:px-6 @min-[1024px]:px-8 pb-20" style={{ maxWidth: largeurMax }}>

        {/* Amazon : galerie gauche + colonne infos droite, sticky */}
        {layoutMode === "amazon" && (
          <div className="grid @min-[1024px]:grid-cols-[minmax(0,2fr)_minmax(0,1.8fr)] gap-10 @min-[1024px]:gap-16 items-start">
            {renderGallery()}
            <div className="space-y-5 py-1">
              {renderInfoHeader()}
              {renderRightSections()}
            </div>
          </div>
        )}

        {/* Boutique digitale : image à gauche, achat à droite, puis onglets (description, contenu, questions, avis) */}
        {layoutMode === "digital" && (() => {
          const faqSec = sections.find(s => s.type === "faq" && s.actif);
          const questions = [...(produit.faq ?? []), ...(faqSec ? elementsRemplis("faq", cfgDe(faqSec)) as { question: string; reponse: string }[] : [])]
            .filter((q, i, t) => plein(q.question) && plein(q.reponse) && !PARLE_LIVRAISON.test(q.question) && t.findIndex(x => x.question === q.question) === i);
          const programme = produit.formationCurriculum?.chapitres ?? [];
          const carteFond = { background: fond };
          const onglets = [
            ...(isOn("description") && (produit.description || (showAiDesc && produit.descriptionIA)) ? [{ id: "description", titre: "Description", contenu: (
              <div data-axs-id={getSec("description")?.id} className="space-y-5">
                {produit.description && <TexteRiche texte={tx(produit.description)} alignement={descCfg.alignement} className="text-[17px] leading-relaxed" />}
                {showAiDesc && produit.descriptionIA && <TexteRiche texte={tx(produit.descriptionIA)} alignement={descCfg.alignement} className="text-[17px] leading-relaxed" />}
              </div>) }] : []),
            ...(programme.length ? [{ id: "programme", titre: "Programme du cours", contenu: <FormationCurriculumSection chapitres={programme} accent={accent} texte={texte} surface={fond} /> }] : []),
            ...(produit.contenu ? [{ id: "contenu", titre: produit.contenu.titre, contenu: (
              <ol className="space-y-2.5">
                {produit.contenu.lignes.map((l, i) => (
                  <li key={i} className="flex items-center gap-4 rounded-xl px-4 py-3.5" style={carteFond}>
                    {produit.type === "parcours" && <span className="font-semibold tabular-nums" style={{ color: accent }}>{i + 1}</span>}
                    <span className="flex-1 min-w-0 font-medium text-[15px]">{tx(l.nom)}</span>
                    {l.detail && <span className="text-sm opacity-60">{tx(l.detail)}</span>}
                  </li>
                ))}
              </ol>) }] : []),
            ...(questions.length ? [{ id: "questions", titre: "Questions", contenu: (
              <div data-axs-id={faqSec?.id} className="space-y-2.5">
                {questions.map((q, i) => (
                  <details key={i} open={i === 0} className="group rounded-xl px-4 py-3.5" style={carteFond}>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-[15px] [&::-webkit-details-marker]:hidden">
                      {tx(q.question)}<ChevronDown size={17} className="flex-shrink-0 transition-transform group-open:rotate-180" style={{ color: accent }} />
                    </summary>
                    <p className="pt-2 text-[15px] leading-relaxed opacity-75">{tx(q.reponse)}</p>
                  </details>
                ))}
              </div>) }] : []),
            ...(isOn("reviews") ? [{ id: "avis", titre: produit.avis.length ? `${tx("Avis")} (${produit.avis.length})` : "Avis", contenu: (
              <div data-axs-id={getSec("reviews")?.id}>
                <ReviewsBlock cfg={avisCfg} avis={produit.avis} moyenne={produit.noteMoyenne} accent={accent} surface={fond} radius={radius} tenantId={tenant.id} produitId={produit.id} />
              </div>) }] : []),
          ];
          const resume = plein(infoCfg.accroche) ? infoCfg.accroche as string : texteBrut(tx(produit.description ?? "")).split(/(?<=[.!?])\s/)[0] ?? "";
          const garde = cfgDe(getSec("trust"));
          return (
            <>
              <Link href={`/${slug}`} className="inline-flex items-center min-h-11 mt-4 mb-2 text-[15px] opacity-60 hover:opacity-100">← {tx("Tous les produits")}</Link>
              <div className="grid @min-[900px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-6 @min-[900px]:gap-12 items-start">
                {renderGallery({ forceStyle: produit.images.length > 1 ? "horizontal-thumbs" : "dots", forceSticky: false })}
                <div>
                  <div data-axs-id={getSec("info")?.id}>
                    {produit.typeLibelle && <p className="text-sm opacity-60">{tx(produit.typeLibelle)}</p>}
                    <h1 className="mt-1 text-[26px] @min-[640px]:text-[34px] font-semibold leading-tight tracking-tight break-words">{tx(produit.nom)}</h1>
                    {resume && <p className="mt-2.5 text-[16px] leading-relaxed opacity-70">{tx(resume.length > 200 ? resume.slice(0, 200) + "…" : resume)}</p>}
                    {produit.avis.length > 0 && (
                      <p className="mt-3 flex items-center gap-2 text-sm"><Stars note={produit.noteMoyenne} size={15} accent={accent} /><span className="font-semibold">{produit.noteMoyenne.toFixed(1)}</span><span className="opacity-60">{tx("{0} avis", produit.avis.length)}</span></p>
                    )}
                    {benefices.length > 0 && (
                      <ul className="mt-4 space-y-1.5">
                        {benefices.slice(0, 3).map((b, i) => <li key={i} className="flex gap-2.5 text-[15px]"><span aria-hidden style={{ color: accent }}>✓</span>{tx(b)}</li>)}
                      </ul>
                    )}
                    <p className="mt-5 mb-4 flex items-baseline gap-3 flex-wrap">
                      <span className="text-[32px] font-bold tabular-nums">{fmt(prixEffectif, devise)}</span>
                      {remise > 0 && <><span className="text-lg line-through opacity-40 tabular-nums">{fmt(produit.prixCompareAffiche!, devise)}</span><span className="text-sm font-semibold rounded-lg px-2 py-0.5" style={{ background: texte, color: fond }}>-{remise} %</span></>}
                    </p>
                    {renderCountdown()}
                  </div>
                  {renderRightSections(["variants", "quantity"])}
                  <p className="mt-3 text-center text-sm opacity-60">{tx(produit.type === "service" ? "Paiement par Mobile Money." : "Paiement par Mobile Money. Accès dès la confirmation.")}</p>
                  {!!produit.recevez?.length && (
                    <dl className="mt-5 border-t" style={{ borderColor: `${texte}1c` }}>
                      {produit.recevez.map(r => (
                        <div key={r.nom} className="flex justify-between gap-4 py-3 border-b text-[15px]" style={{ borderColor: `${texte}1c` }}>
                          <dt className="opacity-60">{tx(r.nom)}</dt><dd className="font-semibold text-right">{tx(r.valeur)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {garde.afficherVendeur !== false && certifie && <p className="mt-4 text-sm opacity-70">{tx("Vendu par")} {tx(nomBoutique)} · {tx("✓ Certifié Axso")}</p>}
                  {tenant.peutDevenirAffilie && <div className="mt-4"><AffiliateLinkButton nom={produit.nom} accent={accent} surface={surface} /></div>}
                </div>
              </div>
              <OngletsDigitaux onglets={onglets} accent={accent} surface={surface} />
            </>
          );
        })()}

        {/* Classique : image pleine largeur en haut, infos empilées en dessous */}
        {layoutMode === "classic" && (
          <div className="space-y-8">
            <div className="max-w-2xl mx-auto">{renderGallery({ forceSticky: false })}</div>
            <div className="max-w-2xl mx-auto space-y-5">
              {renderInfoHeader()}
              {renderRightSections()}
            </div>
          </div>
        )}

        {/* Minimal : pas de sidebar galerie, présentation épurée et centrée */}
        {layoutMode === "minimal" && (
          <div className="max-w-xl mx-auto space-y-6">
            {isOn("gallery") && (
              <div className="max-w-sm mx-auto">{renderGallery({ forceStyle: "dots", forceZoom: false, forceSticky: false })}</div>
            )}
            <div className="space-y-5">
              {renderInfoHeader()}
              {renderRightSections()}
            </div>
          </div>
        )}

        {/* Pleine largeur : carte d'infos qui chevauche le bas de l'image en overlay */}
        {layoutMode === "fullwidth" && (
          <div className={`max-w-2xl mx-auto space-y-5 rounded-3xl p-6 @min-[640px]:p-8 ${isOn("gallery") && produit.images[0] ? "-mt-24 relative z-10 shadow-xl" : "mt-8"}`} style={{ background: surface }}>
            {renderInfoHeader()}
            {renderRightSections()}
          </div>
        )}

        {/* Vidéos produit (ajoutées dans Dashboard → Produit → Images & Vidéos) */}
        {(produit.videos ?? []).length > 0 && (
          <div className="mt-12 grid gap-4 @min-[640px]:grid-cols-2">
            {produit.videos!.map(v => (
              <video key={v} src={v} controls playsInline preload="metadata" className="w-full aspect-video bg-black" style={{ borderRadius: radius }} />
            ))}
          </div>
        )}

        {/* Below sections in order */}
        {belowSections.map(sec => (
          <StyledSection key={sec.id} id={sec.id} style={sec.style} bloc>

            {sec.type === "description" && (() => {
              // Description : mise en forme du marchand (puces, gras, titres), alignement choisi (A10).
              const contenuDescription = (
                <div className="space-y-5">
                  {produit.description && <TexteRiche texte={tx(produit.description)} alignement={descCfg.alignement} className="text-[17px] leading-relaxed opacity-80" />}
                  {showAiDesc && produit.descriptionIA && (
                    <div className="p-5 rounded-2xl" style={{ background: surface }}>
                      <p className="text-xs font-black uppercase tracking-widest mb-3" style={{ color: accent }}>{tx("Description enrichie par IA")}</p>
                      <TexteRiche texte={tx(produit.descriptionIA)} alignement={descCfg.alignement} className="text-sm leading-relaxed opacity-70" />
                    </div>
                  )}
                  {!produit.description && !produit.descriptionIA && <p className="text-sm" style={{ opacity: 0.35 }}>{tx("Aucune description disponible.")}</p>}
                </div>
              );
              const livraison = (descCfg.livraison as { titre: string; texte: string }[] ?? []);
              const contenuLivraison = (
                <div className="space-y-3">
                  {livraison.map((item, i) => (
                    <div key={i} className="flex gap-4 p-5 rounded-2xl" style={{ background: surface }}>
                      <div className="flex-shrink-0 mt-0.5">{tx([<Truck key="t" size={18} style={{ color: accent }} />, <RotateCcw key="r" size={18} style={{ color: accent }} />, <Lock key="l" size={18} style={{ color: accent }} />][i % 3])}</div>
                      <div><p className="font-semibold text-[15px] mb-1">{tx(item.titre)}</p><p className="text-[15px]" style={{ opacity: 0.7 }}>{tx(item.texte)}</p></div>
                    </div>
                  ))}
                </div>
              );
              const avecLivraison = descCfg.afficherLivraison !== false && !estDigital;
              // Option « afficher en accordéon » : volets repliables natifs ; les avis deviennent alors une section à part.
              if (descEnAccordeon) return (
                <div className="mt-16 max-w-3xl border-y divide-y" style={{ borderColor: `${accent}15` }}>
                  {[{ titre: "Description", contenu: contenuDescription, ouvert: true }, ...(avecLivraison && livraison.length ? [{ titre: "Livraison & retours", contenu: contenuLivraison, ouvert: false }] : [])].map(v => (
                    <details key={v.titre} open={v.ouvert} className="group py-4" style={{ borderColor: `${accent}15` }}>
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
                        {tx(v.titre)}<ChevronDown size={18} className="flex-shrink-0 transition-transform group-open:rotate-180" style={{ color: accent }} />
                      </summary>
                      <div className="pt-4">{v.contenu}</div>
                    </details>
                  ))}
                </div>
              );
              return (
              <>
                <div className="mt-16 border-b" style={{ borderColor: `${accent}15` }}>
                  <div className="flex gap-1 overflow-x-auto">
                    {[
                      { key: "description", label: "Description" },
                      ...(avecLivraison ? [{ key: "livraison", label: "Livraison & retours" }] : []),
                      ...(isOn("reviews") ? [{ key: "avis", label: `Avis (${produit.avis.length})` }] : []),
                    ].map(t => (
                      <button key={t.key} onClick={() => setTab(t.key as any)}
                        className="px-5 py-3 text-sm font-semibold border-b-2 transition-all whitespace-nowrap flex-shrink-0"
                        style={{ borderColor: tab === t.key ? accent : "transparent", color: tab === t.key ? accent : texte, opacity: tab === t.key ? 1 : 0.4 }}>
                        {tx(t.label)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="py-10 max-w-3xl">
                  {tab === "description" && contenuDescription}
                  {tab === "livraison" && contenuLivraison}
                  {tab === "avis" && isOn("reviews") && (
                    <ReviewsBlock cfg={avisCfg} avis={produit.avis} moyenne={produit.noteMoyenne} accent={accent} surface={surface} radius={radius} tenantId={tenant.id} produitId={produit.id} />
                  )}
                </div>
              </>
              );
            })()}

            {sec.type === "reviews" && (!isOn("description") || descEnAccordeon) && (
              <div className="mt-12 border-t pt-12" style={{ borderColor: `${accent}10` }}>
                {avisCfg.titre && <h2 className="text-2xl font-bold mb-8">{tx(avisCfg.titre)}</h2>}
                <div className="max-w-3xl">
                  <ReviewsBlock cfg={avisCfg} avis={produit.avis} moyenne={produit.noteMoyenne} accent={accent} surface={surface} radius={radius} tenantId={tenant.id} produitId={produit.id} />
                </div>
              </div>
            )}

            {sec.type === "similar" && produitsSimilaires.length > 0 && (
              <div className="mt-8 border-t pt-12" style={{ borderColor: `${accent}10` }}>
                <h2 className="text-2xl font-bold mb-6">{tx(similarTitre)}</h2>
                <div className="grid grid-cols-2 @min-[640px]:grid-cols-4 gap-4">
                  {produitsSimilaires.map(p => (
                    <Link key={p.id} href={`/${slug}/produits/${p.id}`} className="group">
                      <div className="rounded-2xl overflow-hidden border transition-all duration-300 group-hover:shadow-lg group-hover:-translate-y-0.5" style={{ background: surface, borderColor: `${accent}12` }}>
                        <div className="relative aspect-square overflow-hidden" style={{ background: fond }}>
                          {p.images[0]
                            ? <img src={p.images[0]} alt={p.nom} loading="lazy" decoding="async" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
                            : <div className="w-full h-full flex items-center justify-center"><Package size={28} className="opacity-20" /></div>}
                          <WishlistHeartButton produitId={p.id} accent={accent} fond={fond} size={13} className="absolute top-2 right-2 w-7 h-7 rounded-full" />
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-medium line-clamp-2 leading-snug mb-1">{tx(p.nom)}</p>
                          <p className="text-sm font-bold" style={{ color: accent }}>{fmt(p.prixAffiche, devise)}</p>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {sec.type === "richtext"     && <RichtextSection    config={cfgDe(sec)} accent={accent} radius={radius} slug={slug} />}
            {sec.type === "imageTexte"   && <ImageTexteSection  config={cfgDe(sec)} accent={accent} radius={radius} slug={slug} rappel={rappelCommander(sec)} />}
            {sec.type === "multiligne"   && <MultiligneSection  config={cfgDe(sec)} accent={accent} radius={radius} slug={slug} />}
            {sec.type === "multicolonne" && <MulticolonneSection config={cfgDe(sec)} accent={accent} surface={surface} radius={radius} />}
            {sec.type === "reductible"   && <ReductibleSection  config={cfgDe(sec)} accent={accent} radius={radius} />}
            {sec.type === "features"     && <FeaturesSection    config={sec.config} accent={accent} surface={surface} radius={radius} digital={estDigital} />}
            {sec.type === "howto"        && <HowtoSection       config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "banner"       && <BannerSection      config={sec.config} accent={accent} radius={radius} slug={slug} />}
            {sec.type === "video"        && <VideoSection       config={sec.config} accent={accent} radius={radius} />}
            {sec.type === "faq"          && <FaqSection         config={sec.config} accent={accent} surface={surface} digital={estDigital} />}
            {sec.type === "specs"        && <SpecsSection       config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "ingredients"  && <IngredientsSection config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "testimonials" && <TestimonialsSection config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "sizeguide"    && <SizeGuideSection   config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "guarantee"    && <GuaranteeSection   config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "bundle"       && <BundleSection      config={sec.config} accent={accent} surface={surface} radius={radius} slug={slug} />}
            {sec.type === "comparison"   && <ComparisonSection  config={sec.config} accent={accent} surface={surface} />}
            {sec.type === "social"       && <SocialSection      accent={accent} nom={produit.nom} lien={produit.lienPartage} />}

            {sec.type !== "imageTexte" && rappelCommander(sec) && (
              <div className={`-mt-6 pb-12 ${classeAlignement(sec.config?.alignement)}`}>{rappelCommander(sec)}</div>
            )}

          </StyledSection>
        ))}

        {/* Programme de la formation (aperçu avant achat) */}
        {!vitrineDigitale && produit.formationCurriculum && produit.formationCurriculum.chapitres.length > 0 && (
          <FormationCurriculumSection chapitres={produit.formationCurriculum.chapitres} accent={accent} texte={texte} surface={surface} />
        )}

        {/* FAQ produit spécifique */}
        {!vitrineDigitale && (produit.faq ?? []).length > 0 && !belowSections.some(s => s.type === "faq") && (
          <ProduitFaqSection faq={produit.faq!} accent={accent} surface={surface} />
        )}
      </main>

      {!sansPied && (
        <footer className="border-t py-8 text-center text-xs" style={{ borderColor: `${accent}10`, opacity: 0.35 }}>
          <CoordonneesPied adresse={tenant.adresse} telephone={tenant.telephone} />
          <p>{tx(nomBoutique)}{" "}{tx("· Propulsé par")}{" "}<span style={{ color: accent, opacity: 1 }}>{tx("Axso")}</span></p>
        </footer>
      )}

      {/* C1 : barre d'achat fixe (téléphone), une fois le bouton Commander passé : prix + même parcours de commande.
          Variante à choisir : ramène d'abord au bloc d'achat. Rendue hors du conteneur @container (position fixe sur l'écran), au-dessus du sélecteur de langue flottant. */}
      {barreFixe && createPortal(
        <div className="fixed inset-x-0 bottom-0 z-[70] md:hidden border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center gap-3 shadow-[0_-6px_24px_rgba(0,0,0,0.08)]"
          style={{ background: fond, color: texte, borderColor: `${accent}15` }}>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] opacity-60 truncate">{tx(produit.nom)}</p>
            <p className="flex items-baseline gap-2">
              <span className="text-lg font-black tabular-nums" style={{ color: accent }}>{fmt(prixEffectif, devise)}</span>
              {remise > 0 && <span className="text-[13px] line-through opacity-40 tabular-nums">{fmt(produit.prixCompareAffiche!, devise)}</span>}
            </p>
          </div>
          <button type="button" data-navigue disabled={enRupture} aria-busy={enCommande === "site"}
            onClick={() => (variantes.length > 0 && !selectedVariante ? allerAuBlocAchat() : commander())}
            className={`flex-shrink-0 inline-flex items-center gap-2 px-5 py-3 font-bold text-[15px] disabled:opacity-40 transition-transform ${APPUI} ${enCommande ? "cursor-wait" : ""}`}
            style={{ borderRadius: btnRadiusPx, background: qteCfg.couleurBouton || accent, color: qteCfg.couleurTexteBouton || "#fff" }}>
            {enCommande === "site" ? <Loader2 size={17} className="animate-spin" /> : <ShoppingBag size={17} />}{texteCommander}
          </button>
        </div>,
        document.body,
      )}
    </div>
    </NomProduit.Provider>
  );
}
