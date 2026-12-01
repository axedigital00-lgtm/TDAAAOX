"use client";
// Images IA de la boutique : suivi de la création, garder, refaire ou remplacer chaque image.
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/components/I18nProvider";
import { Page, PageHeader } from "@/components/dashboard/design-system/components/PageHeader";
import { Banner, Card } from "@/components/dashboard/design-system/components/primitives";
import { Badge } from "@/components/dashboard/design-system/components/Badge";
import { Button } from "@/components/dashboard/design-system/components/Button";
import { ACCEPT, importerMedia } from "@/components/ui/MediaUpload";

interface Img { id: string; cle: string; type: string; nom: string | null; statut: string; url: string | null; aVerifier: boolean; garde: boolean; affichage: "image" | "fond" | "base" }
interface Etat { total: number; prets: number; moteur: boolean; enCours: boolean; restantes: number; images: Img[] }

const NOMS: Record<string, string> = { banniere: "Bannière", apropos: "À propos", univers: "Rayon", galerie: "Galerie" };

export default function ImagesIaPage() {
  const t = useT();
  const [d, setD] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState(false);
  const [occupe, setOccupe] = useState<string | null>(null);
  const fichier = useRef<HTMLInputElement>(null);
  const cible = useRef<string | null>(null);

  const envoyer = useCallback(async (corps?: object): Promise<Etat | null> => {
    try {
      const r = await fetch("/api/visuels-ia", corps ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : undefined);
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "Action impossible");
      setD(x); setErreur(false);
      return x;
    } catch (e: any) {
      if (corps && !("action" in corps && (corps as any).action === "avancer")) toast.error(t(e.message));
      else setErreur(true);
      return null;
    }
  }, [t]);

  useEffect(() => { envoyer(); }, [envoyer]);

  // Page ouverte : on fait avancer la file sans attendre la tâche planifiée, une image à la fois.
  const actif = !!d?.enCours || !!d?.images.some((i) => i.statut === "attente" && i.url && i.affichage === "image");
  useEffect(() => {
    if (!actif) return;
    let arret = false, minuteur: ReturnType<typeof setTimeout>;
    const tour = async () => {
      if (arret) return;
      if (!document.hidden) await envoyer({ action: "avancer" });
      if (!arret) minuteur = setTimeout(tour, 4000);
    };
    tour();
    return () => { arret = true; clearTimeout(minuteur); };
  }, [actif, envoyer]);

  const agir = async (id: string, corps: object, ok: string) => {
    setOccupe(id);
    if (await envoyer({ ...corps, id })) toast.success(t(ok));
    setOccupe(null);
  };
  const remplacer = async (f?: File) => {
    const id = cible.current;
    if (!f || !id) return;
    setOccupe(id);
    const url = await importerMedia("image", f);
    if (url) await agir(id, { action: "remplacer", url }, "Image remplacée");
    else { toast.error(t("Import impossible : stockage des fichiers indisponible.")); setOccupe(null); }
    if (fichier.current) fichier.current.value = "";
  };
  const nom = (i: Img) => i.nom ?? `${t(NOMS[i.cle.split("-")[0]] ?? "Image")}${/-\d/.test(i.cle) ? ` ${i.cle.split("-")[1]}` : ""}`;

  if (!d) return <Page><PageHeader icon="image" title={t("Images IA")} /><Card><p className="axd-muted" style={{ margin: 0 }}>{t(erreur ? "Chargement impossible. Vérifie ta connexion." : "Chargement…")}</p>{erreur && <Button onClick={() => envoyer()}>{t("Réessayer")}</Button>}</Card></Page>;
  return (
    <Page>
      <PageHeader icon="image" title={t("Images IA")} />
      <div className="axd-stack">
        {!d.moteur && <Banner tone="warning" title={t("Création d'images indisponible pour le moment.")}>{t("Ta boutique garde les images de base de son design.")}</Banner>}
        {!!d.total && (
          <Card>
            <p style={{ margin: 0, fontWeight: 600 }} aria-live="polite">{t("{0} images sur {1} prêtes", d.prets, d.total)}</p>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={d.total} aria-valuenow={d.prets} style={{ height: 8, borderRadius: 99, background: "rgba(0,0,0,.08)", margin: "10px 0" }}>
              <div style={{ width: `${(d.prets / d.total) * 100}%`, height: "100%", borderRadius: 99, background: "currentColor", transition: "width .4s" }} />
            </div>
            <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>{t("Ces images illustrent ce que tu vends. Vérifie celles de tes produits ou mets tes vraies photos avant de publier.")}</p>
          </Card>
        )}
        {!d.total && <Card><p className="axd-muted" style={{ margin: 0 }}>{t("Aucune image IA pour cette boutique.")}</p></Card>}
        <div style={{ display: "grid", gap: "var(--space-300)", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))" }}>
          {d.images.map((i) => (
            <Card key={i.id} padding="none">
              <div style={{ aspectRatio: "4 / 3", background: "rgba(0,0,0,.05)", display: "grid", placeItems: "center", overflow: "hidden" }}>
                {i.url ? <img src={i.url} alt={nom(i)} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  : <span className="axd-muted" style={{ fontSize: 13, padding: 12, textAlign: "center" }}>{t(i.affichage === "fond" ? "En cours de création…" : i.type === "produit" ? "Pas encore d'image" : "Image de base du design")}</span>}
              </div>
              <div style={{ padding: 12, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 13.5 }}>{nom(i)}</strong>
                  {i.aVerifier && <Badge tone="warning">{t("À vérifier")}</Badge>}
                  {i.garde && <Badge tone="success">{t("Gardée")}</Badge>}
                  {i.statut === "echec" && !i.url && <Badge tone="critical">{t("Échec")}</Badge>}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {i.url && !i.garde && <Button size="sm" disabled={!!occupe} onClick={() => agir(i.id, { action: "garder" }, "Image gardée")}>{t("Garder")}</Button>}
                  <Button size="sm" disabled={!!occupe || i.statut === "encours" || !d.moteur || d.restantes === 0} onClick={() => agir(i.id, { action: "refaire" }, "Nouvelle image demandée")}>{t("Refaire")}</Button>
                  <Button size="sm" loading={occupe === i.id} disabled={!!occupe} onClick={() => { cible.current = i.id; fichier.current?.click(); }}>{t("Remplacer")}</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
        {d.restantes === 0 && <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>{t("Limite d'images du jour atteinte : tu pourras en refaire demain.")}</p>}
      </div>
      <input ref={fichier} type="file" accept={ACCEPT.image} hidden onChange={(e) => remplacer(e.target.files?.[0])} />
    </Page>
  );
}
