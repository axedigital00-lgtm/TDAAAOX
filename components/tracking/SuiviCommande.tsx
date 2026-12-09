"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ClipboardList, Crosshair, MapPin, Package, Phone, RefreshCw, Send, Truck } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { MapTracking } from "@/components/storefront/MapTracking";
import { useSuivi } from "./useSuivi";
import { AbonnementSuivi } from "./AbonnementSuivi";
import { qrSvg } from "@/lib/qr";
import { contenuQrCode } from "@/lib/livraison-code";
import "@fontsource-variable/inter/wght.css";
import "./suivi.css";

const etapes = [
  ["en_attente", "Commande reçue"], ["confirmee", "Confirmée"], ["en_preparation", "En préparation"],
  ["expediee", "En livraison"], ["livree", "Livrée"],
];

export function CadreSuivi({ children, retour = "/", boutique }: { children: ReactNode; retour?: string; boutique?: string }) {
  const t = useT();
  return <div className="axs-suivi">
    <header className="axs-suivi-nav"><div>
      <Link href={retour}><ArrowLeft size={16} />{boutique || t("Accueil")}</Link>
      <img src="/logo-dark.png" width="72" height="26" alt="AXSO" />
    </div></header>
    <main className="axs-suivi-main">{children}</main>
  </div>;
}

export function SuiviCommande({ url, token, slug, recommencer }: { url: string; token?: string; slug?: string; recommencer?: () => void }) {
  const t = useT();
  // La recherche publique autorise 30 lectures par quart d'heure.
  // Lien client : 8 s, et 5 s pendant la livraison pour suivre celui qui livre.
  const { commande: c, actualisation, erreur, verification, actualiser } = useSuivi(url, token ? 8000 : 35000, token ? 5000 : 35000);
  const [trajet, setTrajet] = useState<{ distanceKm: number | null; etaMin: number | null } | null>(null);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [qr, setQr] = useState("");
  const [renvoi, setRenvoi] = useState<{ etat: "envoi" | "ok" | "erreur"; texte: string } | null>(null);
  const [partage, setPartage] = useState<{ etat: "envoi" | "erreur"; texte: string } | null>(null);
  const enRoute = c?.statut === "expediee";
  // Horloge de l'indicateur « mis à jour il y a X s », seulement pendant la course.
  useEffect(() => {
    if (!enRoute) return;
    const id = setInterval(() => setMaintenant(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enRoute]);
  const contenuQr = c?.codeLivraison ? contenuQrCode(c.numero, c.codeLivraison) : "";
  useEffect(() => {
    let actif = true;
    if (contenuQr) qrSvg(contenuQr).then(svg => { if (actif) setQr(svg); }).catch(() => {});
    else setQr("");
    return () => { actif = false; };
  }, [contenuQr]);

  async function renvoyerCode() {
    if (!token) return;
    setRenvoi({ etat: "envoi", texte: "" });
    const r = await fetch(`/api/tracking/${encodeURIComponent(token)}/renvoyer-code`, { method: "POST" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setRenvoi(r?.ok ? { etat: "ok", texte: "Code renvoyé. Il arrive dans quelques instants." }
      : { etat: "erreur", texte: r?.status === 429 ? "Code déjà renvoyé plusieurs fois : réessayez dans quelques minutes." : d.error || "Envoi impossible. Vérifiez votre connexion." });
  }

  function partagerPosition() {
    if (!token) return;
    if (!navigator.geolocation) return setPartage({ etat: "erreur", texte: "Votre téléphone ne permet pas de partager la position." });
    setPartage({ etat: "envoi", texte: "" });
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const r = await fetch(`/api/tracking/${encodeURIComponent(token)}/position-client`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude }),
      }).catch(() => null);
      if (r?.ok) { setPartage(null); actualiser(); }
      else setPartage({ etat: "erreur", texte: r?.status === 429 ? "Trop d'essais : réessayez dans une minute." : "Envoi impossible. Vérifiez votre connexion." });
    }, err => setPartage({ etat: "erreur", texte: err.code === 1
      ? "Position refusée. Autorisez la localisation pour ce site dans les réglages du navigateur, puis réessayez."
      : "Position introuvable pour le moment. Réessayez à l'extérieur ou activez le GPS." }),
    { enableHighAccuracy: true, timeout: 15000 });
  }
  const retour = c?.tenant?.slug || slug;
  const cadre = { retour: retour ? "/" + encodeURIComponent(retour) : "/", boutique: c?.tenant?.nomBoutique || (slug ? t("Boutique") : undefined) };
  if (!c) return <CadreSuivi {...cadre}><section className="axs-suivi-card axs-suivi-state">
    <Package size={30}/><h1>{t("Suivi de commande")}</h1>
    <p role="status">{t(erreur || "Chargement du suivi…")}</p>
    {erreur && (recommencer ? <button onClick={recommencer}>{t("Nouvelle recherche")}</button> : <Link href="/suivi">{t("Rechercher une commande")}</Link>)}
  </section></CadreSuivi>;

  const annulee = c.statut === "annulee", livree = c.statut === "livree", echec = c.statut === "tentative_echouee";
  const idx = etapes.findIndex(([s]) => s === (echec ? "expediee" : c.statut));
  const statut = annulee ? "Commande annulée" : echec ? "Livraison à reprogrammer" : etapes[idx]?.[1] || c.statut;
  const pos = c.livreurPosition;
  const gps = pos?.lat != null && pos.lng != null;
  const carte = gps || (c.latitudeClient != null && c.longitudeClient != null);
  const tel = c.livreurTelephone || c.livreur?.telephone;
  const nom = c.livreurNom || c.livreur?.nom;
  const qui = c.parBoutique ? t("La boutique") : nom || t("Votre livreur");
  const ageS = gps && pos?.updatedAt ? Math.max(0, Math.round((maintenant - new Date(pos.updatedAt).getTime()) / 1000)) : null;
  const signalPerdu = ageS != null && ageS > 120;
  const clientSansPosition = c.latitudeClient == null || c.longitudeClient == null;
  const arrivee = !signalPerdu && trajet?.etaMin != null ? new Date(maintenant + trajet.etaMin * 60_000) : null;
  const heure = (date: string | Date) => new Date(date).toLocaleTimeString(t.loc, { hour: "2-digit", minute: "2-digit" });
  const date = (valeur: string) => new Date(valeur).toLocaleString(t.loc, { dateStyle: "medium", timeStyle: "short" });
  const prix = (n: number) => n.toLocaleString(t.loc) + " " + (c.devise || "FCFA");

  return <CadreSuivi {...cadre}>
    <header className="axs-suivi-title">
      <div><p>{c.tenant?.nomBoutique}</p><h1>{t("Suivi de commande")}</h1><span>{c.numero}</span></div>
      {c.tenant?.logoUrl && <img src={c.tenant.logoUrl} alt="" />}
    </header>
    <div className="axs-suivi-grid"><div className="axs-suivi-column">
      <section className="axs-suivi-card"><header className="axs-suivi-cardhead"><h2>{t("Parcours du colis")}</h2>
        <strong role="status" className="axs-suivi-badge" data-tone={annulee || echec ? "warning" : livree ? "success" : "neutral"}>{t(statut)}</strong>
      </header>
      {!annulee && <ol className="axs-suivi-timeline">{etapes.map(([s, label], i) =>
        <li key={s} data-done={i <= idx} aria-current={i === idx ? "step" : undefined}><i>{i < idx || (livree && i === idx) ? <Check size={14}/> : null}</i>{t(label)}</li>)}</ol>}
      {annulee && <p>{t("Cette commande a été annulée. Contactez la boutique pour plus d'informations.")}</p>}
      {echec && <p>{c.echecRaison || t("Tentative de livraison manquée")}</p>}
      {livree && c.livreeAt && <p>{t("Livrée")} · {date(c.livreeAt)}</p>}
      <footer className="axs-suivi-foot">{verification && <span>{t("Dernière vérification")} · {heure(verification)}</span>}
        {!annulee && !livree && <button type="button" disabled={actualisation} onClick={actualiser}><RefreshCw size={14}/>{t("Actualiser")}</button>}
      </footer>{erreur && <p role="status">{t(erreur)}</p>}</section>
      {!livree && !annulee && <section className="axs-suivi-card"><h2><MapPin size={18}/>{t("Position du livreur")}</h2>
        {enRoute && <div className="axs-suivi-livreur">
          <span className="axs-suivi-avatar" aria-hidden="true">{(c.parBoutique ? c.tenant?.nomBoutique : nom)?.trim().charAt(0).toUpperCase() || "?"}</span>
          <div><b>{qui}</b><small>{c.parBoutique ? c.tenant?.nomBoutique : c.livreurVehicule ? t(c.livreurVehicule) : t("Livreur")}</small></div>
          {tel && <a className="axs-suivi-appel" href={`tel:${tel}`}><Phone size={16}/>{t("Appeler")}</a>}
          <dl className="axs-suivi-eta">
            <div><dt>{t("Arrivée estimée")}</dt><dd>{arrivee ? heure(arrivee) : "—"}</dd></div>
            <div><dt>{t("Distance")}</dt><dd>{!signalPerdu && trajet?.distanceKm != null ? trajet.distanceKm.toLocaleString(t.loc) + " km" : "—"}</dd></div>
          </dl>
          <p role="status" className="axs-suivi-signal" data-perdu={signalPerdu || undefined}>{ageS == null
            ? t("En attente de la première position de {0}.", qui)
            : signalPerdu ? t("Signal perdu depuis {0} min : la position affichée n'est peut-être plus la bonne. {1} est sans doute dans une zone sans réseau.", Math.floor(ageS / 60), qui)
            : t("Position mise à jour il y a {0} s", ageS)}</p>
        </div>}
        {token && clientSansPosition && <div className="axs-suivi-partage">
          <p>{t("Partagez votre position pour que l'itinéraire jusqu'à vous soit juste.")}</p>
          <button type="button" className="axs-suivi-action" disabled={partage?.etat === "envoi"} onClick={partagerPosition}><Crosshair size={16}/>{t(partage?.etat === "envoi" ? "Envoi…" : "Partager ma position")}</button>
          {partage?.etat === "erreur" && <p role="alert">{t(partage.texte)}</p>}
        </div>}
        {carte ? <>
          <div className="axs-suivi-map"><MapTracking key={String(c.latitudeClient) + "/" + String(c.longitudeClient) + "/" + gps} livreurLat={pos?.lat} livreurLng={pos?.lng} clientLat={c.latitudeClient} clientLng={c.longitudeClient} livreurNom={nom} onLiveInfo={setTrajet}/></div>
          {gps && pos?.updatedAt && !enRoute && <p>{t("Dernière position")} · {date(pos.updatedAt)}</p>}
        </> : <p>{t("La carte s’affichera dès qu’une position sera disponible.")}</p>}</section>}
    </div><div className="axs-suivi-column">
      {c.codeLivraison && <section className="axs-suivi-card"><h2>{t("Votre code de livraison")}</h2>
        <div className="axs-suivi-coderow"><b className="axs-suivi-code">{c.codeLivraison}</b>
          {qr && <div className="axs-suivi-qr" role="img" aria-label={t("QR code de livraison")} dangerouslySetInnerHTML={{ __html: qr }} />}</div>
        <p>{t("Donnez ce code ou montrez ce QR à {0} uniquement quand vous avez votre colis en main.", c.parBoutique ? t("la boutique") : t("au livreur"))}</p>
        {token && <button type="button" className="axs-suivi-action" disabled={renvoi?.etat === "envoi"} onClick={renvoyerCode}><Send size={15}/>{t(renvoi?.etat === "envoi" ? "Envoi…" : "Renvoyer mon code")}</button>}
        {renvoi?.texte && <p role="status">{t(renvoi.texte)}</p>}
      </section>}
      {token && !livree && !annulee && <AbonnementSuivi token={token}/>}
      <section className="axs-suivi-card"><h2><Truck size={18}/>{t("Livraison")}</h2><dl className="axs-suivi-details">
        {(c.adresseExacte || c.adresseLivraison || c.ville) && <div><dt>{t("Adresse")}</dt><dd>{[c.adresseExacte || c.adresseLivraison,c.ville].filter(Boolean).join(", ")}
          {c.mapsLienClient && <a href={c.mapsLienClient} target="_blank" rel="noreferrer">{t("Voir sur Google Maps")}</a>}</dd></div>}
        {(nom || tel) && <div><dt>{t("Livreur")}</dt><dd>{c.parBoutique ? qui : nom}{tel && <a href={`tel:${tel}`}><Phone size={14}/> {tel}</a>}</dd></div>}
        {(c.transporteur || c.numeroSuivi) && <div><dt>{t("Transporteur")}</dt><dd>{[c.transporteur,c.numeroSuivi].filter(Boolean).join(" · ")}</dd></div>}
        {c.createdAt && <div><dt>{t("Commandé le")}</dt><dd>{date(c.createdAt)}</dd></div>}
        {c.montantTotal != null && <div><dt>{t("Montant total")}</dt><dd>{prix(c.montantTotal)}</dd></div>}
      </dl></section>
      {!!c.lignes?.length && <section className="axs-suivi-card"><h2>{t("Articles")} ({c.lignes.length})</h2>
        <ul className="axs-suivi-items">{c.lignes.map((l,i) => <li key={i}>{l.imageUrl ? <img src={l.imageUrl} alt="" loading="lazy"/> : <Package size={24}/>}
          <div><b>{l.nom}</b><small>{l.variante} × {l.quantite}{!token && l.prix != null && " · " + prix(l.prix * l.quantite)}</small>
          {livree && token && c.tenant?.slug && l.produitId && <Link href={`/${c.tenant.slug}/produits/${l.produitId}`}>{t("Noter « {0} »", l.nom)}</Link>}</div>
        </li>)}</ul></section>}
      {c.tenant?.whatsapp && <a className="axs-suivi-action" target="_blank" rel="noreferrer" href={`https://wa.me/${c.tenant.whatsapp.replace(/\D/g,"")}?text=${encodeURIComponent(t("Commande") + " " + c.numero)}`}><Phone size={16}/>{t("Contacter la boutique")} · WhatsApp</a>}
      {token && c.tenant?.slug && <Link className="axs-suivi-action" href={`/${c.tenant.slug}/mon-compte?lien=${encodeURIComponent(token)}`}><ClipboardList size={16}/>{t("Ouvrir dans mon espace client")}</Link>}
      {recommencer && <button className="axs-suivi-action" onClick={recommencer}>{t("Nouvelle recherche")}</button>}
    </div></div>
  </CadreSuivi>;
}
