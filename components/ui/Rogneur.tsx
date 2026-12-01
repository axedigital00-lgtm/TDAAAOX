"use client";
// Rognage d'une photo non carrée avant l'envoi, façon photo de profil : glisser pour déplacer, pincer,
// molette ou curseur pour agrandir. « Garder entière » laisse la photo complète sur fond blanc.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/components/I18nProvider";
import { borner, echelleBase, ZOOM_MAX, zoneSource, type Cadre } from "@/lib/rognage";

export type ChoixRognage = File | "entiere" | null; // null : photo abandonnée
const SORTIE = 1600;

/** `const [rogner, fenetre] = useRogneur()` : `rogner(fichier)` attend le choix ; `fenetre` est à afficher. */
export function useRogneur(): [(f: File) => Promise<ChoixRognage>, React.ReactNode] {
  const [demande, setDemande] = useState<{ f: File; fin: (c: ChoixRognage) => void } | null>(null);
  const rogner = (f: File) => new Promise<ChoixRognage>((fin) => setDemande({ f, fin: (c) => { setDemande(null); fin(c); } }));
  return [rogner, demande ? <Fenetre key={demande.f.name + demande.f.lastModified} f={demande.f} fin={demande.fin} /> : null];
}

function Fenetre({ f, fin }: { f: File; fin: (c: ChoixRognage) => void }) {
  const t = useT();
  const [src, setSrc] = useState("");
  const [taille, setTaille] = useState<{ l: number; h: number } | null>(null);
  const [vue, setVue] = useState(300);
  const [cadre, setCadre] = useState<Cadre>({ x: 0, y: 0, zoom: 1 });
  const [occupe, setOccupe] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const boite = useRef<HTMLDivElement>(null);
  const doigts = useRef(new Map<number, { x: number; y: number }>());

  useEffect(() => { const u = URL.createObjectURL(f); setSrc(u); return () => URL.revokeObjectURL(u); }, [f]);
  useEffect(() => {
    const mesurer = () => setVue(Math.floor(Math.min(window.innerWidth - 32, window.innerHeight - 260, 460)));
    mesurer(); window.addEventListener("resize", mesurer);
    const avant = document.body.style.overflow; document.body.style.overflow = "hidden";
    boite.current?.focus();
    return () => { window.removeEventListener("resize", mesurer); document.body.style.overflow = avant; };
  }, []);

  const maj = (g: (c: Cadre) => Cadre) => taille && setCadre((c) => borner(g(c), taille.l, taille.h, vue));
  const bouger = (e: React.PointerEvent) => {
    const p = doigts.current, avant = p.get(e.pointerId);
    if (!avant) return;
    const autre = [...p.entries()].find(([id]) => id !== e.pointerId)?.[1];
    const ici = { x: e.clientX, y: e.clientY };
    p.set(e.pointerId, ici);
    if (autre) {
      const d = (a: { x: number; y: number }) => Math.hypot(a.x - autre.x, a.y - autre.y);
      const r = d(ici) / Math.max(1, d(avant));
      maj((c) => ({ ...c, zoom: c.zoom * r }));
    } else maj((c) => ({ ...c, x: c.x + ici.x - avant.x, y: c.y + ici.y - avant.y }));
  };
  const lacher = (e: React.PointerEvent) => { doigts.current.delete(e.pointerId); };

  const valider = async () => {
    if (!taille || !img.current || occupe) return;
    setOccupe(true);
    try {
      const z = zoneSource(cadre, taille.l, taille.h, vue), cote = Math.round(Math.min(SORTIE, z.cote));
      const c = document.createElement("canvas"); c.width = c.height = cote;
      const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, cote, cote); x.imageSmoothingQuality = "high";
      x.drawImage(img.current, z.sx, z.sy, z.cote, z.cote, 0, 0, cote, cote);
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.9));
      fin(b ? new File([b], `${f.name.replace(/\.[a-z0-9]+$/i, "")}.jpg`, { type: "image/jpeg" }) : "entiere");
    } catch { fin("entiere"); }
  };
  const touches = (e: React.KeyboardEvent) => {
    const pas: Record<string, [number, number]> = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] };
    if (e.key === "Escape") { e.stopPropagation(); fin(null); }
    else if (pas[e.key] && e.target === boite.current) { e.preventDefault(); maj((c) => ({ ...c, x: c.x + pas[e.key][0], y: c.y + pas[e.key][1] })); }
  };
  const e = taille ? echelleBase(taille.l, taille.h, vue) * cadre.zoom : 1;
  const bouton: React.CSSProperties = { height: 48, padding: "0 18px", borderRadius: 12, border: 0, fontSize: 15, fontWeight: 600, cursor: "pointer" };

  return createPortal(
    <div ref={boite} role="dialog" aria-modal="true" aria-label={t("Rogner la photo")} tabIndex={-1} onKeyDown={touches}
      style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "#0b0b0b", color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "calc(14px + env(safe-area-inset-top)) 16px calc(14px + env(safe-area-inset-bottom))", outline: "none" }}>
      <div style={{ width: "100%", maxWidth: 460, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <button type="button" onClick={() => fin(null)} style={{ ...bouton, background: "transparent", color: "#fff", paddingLeft: 0 }}>{t("Annuler")}</button>
        <strong style={{ fontSize: 16 }}>{t("Rogner la photo")}</strong>
        <span style={{ width: 70 }} />
      </div>
      <div onPointerDown={(p) => { p.currentTarget.setPointerCapture(p.pointerId); doigts.current.set(p.pointerId, { x: p.clientX, y: p.clientY }); }} onPointerMove={bouger} onPointerUp={lacher} onPointerCancel={lacher}
        onWheel={(w) => maj((c) => ({ ...c, zoom: c.zoom * (w.deltaY < 0 ? 1.06 : 0.94) }))}
        style={{ position: "relative", width: vue, height: vue, overflow: "hidden", touchAction: "none", cursor: "grab", borderRadius: 8, background: "#1a1a1a", boxShadow: "0 0 0 2px rgba(255,255,255,.85)" }}>
        {src && <img ref={img} src={src} alt="" draggable={false} onLoad={(i) => setTaille({ l: i.currentTarget.naturalWidth, h: i.currentTarget.naturalHeight })} onError={() => fin("entiere")}
          style={{ position: "absolute", left: "50%", top: "50%", width: taille ? taille.l * e : undefined, height: taille ? taille.h * e : undefined, maxWidth: "none", transform: `translate(calc(-50% + ${cadre.x}px), calc(-50% + ${cadre.y}px))`, visibility: taille ? "visible" : "hidden", userSelect: "none" }} />}
        <span aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", backgroundImage: "linear-gradient(rgba(255,255,255,.28) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.28) 1px,transparent 1px)", backgroundSize: `${vue / 3}px ${vue / 3}px`, backgroundPosition: "-1px -1px" }} />
      </div>
      <div style={{ width: "100%", maxWidth: 460, display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 6, fontSize: 13, color: "rgba(255,255,255,.75)" }}>{t("Déplacez la photo, agrandissez-la si besoin.")}
          <input type="range" min={1} max={ZOOM_MAX} step={0.01} value={cadre.zoom} aria-label={t("Agrandir")} onChange={(i) => maj((c) => ({ ...c, zoom: Number(i.target.value) }))} style={{ width: "100%", accentColor: "#fff" }} /></label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <button type="button" onClick={() => fin("entiere")} disabled={occupe} style={{ ...bouton, background: "rgba(255,255,255,.14)", color: "#fff" }}>{t("Garder entière")}</button>
          <button type="button" onClick={valider} disabled={!taille || occupe} style={{ ...bouton, background: "#fff", color: "#111", opacity: !taille || occupe ? 0.6 : 1 }}>{t("Valider")}</button>
        </div>
      </div>
    </div>, document.body);
}
