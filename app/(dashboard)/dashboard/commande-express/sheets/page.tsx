"use client";
// Google Sheets Releasit : compte relié, colonnes, feuilles et règles d'envoi, retour des statuts.
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader, Card, Badge, Button, Banner, Toggle } from "@/components/dashboard/design-system";
import { OngletsCommandeExpress } from "@/components/dashboard/commande-express/OngletsApp";
import { useT } from "@/components/I18nProvider";

type Regle = { type: "toutes" | "autres" | "ville" | "produit"; valeurs: string[] };
type Etat = {
  disponible: boolean; connexion: { email: string | null; actif: boolean; erreur: string | null; synchroAt: string | null } | null; colonnes: string[]; colonnesPossibles: { id: string; nom: string }[];
  feuilles: { id: string; nom: string; url: string; actif: boolean; erreur: string | null; regle: Regle; commandes: number }[]; produits: { id: string; nom: string }[]; villes: string[];
};
const API = "/api/commande-express/sheets";
const ERREURS: Record<string, string> = { bientot: "Google Sheets sera bientôt disponible.", expire: "La demande a expiré : recommencez.", refus: "Connexion annulée.", connexion: "Google n'a pas accepté la connexion : recommencez en cochant l'accès aux fichiers." };
const TYPES: Record<Regle["type"], string> = { toutes: "Toutes les commandes", ville: "Certaines villes", produit: "Certains produits", autres: "Les commandes non prises par une autre feuille" };

export default function SheetsPage() {
  const t = useT();
  const q = useSearchParams();
  const [e, setE] = useState<Etat | null>(null);
  const [echec, setEchec] = useState(false);
  const [colonnes, setColonnes] = useState<string[]>([]);
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [script, setScript] = useState<string | null>(null);
  const [neuve, setNeuve] = useState<{ nom: string; regle: Regle } | null>(null);
  const poser = useCallback((x: Etat) => { setE(x); setColonnes(x.colonnes); }, []);
  const charger = useCallback(() => fetch(API).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((x) => { poser(x); setEchec(false); }).catch(() => setEchec(true)), [poser]);
  useEffect(() => { charger(); }, [charger]);

  const agir = async (corps: Record<string, unknown>, ok?: string) => {
    setEnvoi(String(corps.id ?? corps.action));
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "Enregistrement impossible");
      if (x.feuilles) poser(x);
      if (ok) toast.success(t(ok));
      return x;
    } catch (err) { toast.error(t(err instanceof Error ? err.message : "Enregistrement impossible")); return null; }
    finally { setEnvoi(null); }
  };
  const entete = <><PageHeader icon="link" title="Google Sheets" backHref="/dashboard/commande-express" /><OngletsCommandeExpress /></>;
  if (!e) return <Page width="narrow">{entete}<Card><p className="axd-muted" style={{ margin: 0 }}>{t(echec ? "Chargement impossible." : "Chargement...")}</p>{echec && <Button onClick={charger}>{t("Réessayer")}</Button>}</Card></Page>;

  const nomsColonnes = new Map(e.colonnesPossibles.map((c) => [c.id, c.nom]));
  const deplacer = (i: number, d: number) => { const l = [...colonnes]; [l[i], l[i + d]] = [l[i + d], l[i]]; setColonnes(l); };
  const modifie = JSON.stringify(colonnes) !== JSON.stringify(e.colonnes);
  const relie = e.connexion?.actif;

  return (
    <Page width="narrow">
      {entete}
      <div style={{ display: "grid", gap: "var(--space-400)", marginTop: "var(--space-400)" }}>
        {q.get("ok") && relie && <Banner tone="success" title={t("Compte Google relié")}>{t("Votre feuille « Commandes AXSO » est créée dans votre Google Drive.")}</Banner>}
        {q.get("erreur") && <Banner tone="warning" title={t("Connexion non terminée")}>{t(ERREURS[q.get("erreur")!] ?? "Réessayez.")}</Banner>}
        {!e.disponible && <Banner tone="info" title={t("Google Sheets sera bientôt disponible.")}>{t("La connexion à Google n'est pas encore activée sur AXSO.")}</Banner>}

        <Card title={t("Compte Google")} actions={<Badge tone={relie ? "success" : "neutral"}>{t(relie ? "Connecté" : "Non connecté")}</Badge>}>
          <div style={{ display: "grid", gap: 10 }}>
            {relie ? <>
              <div style={{ fontSize: 14 }}>{e.connexion!.email ?? t("Compte relié")}{e.connexion!.synchroAt && <span className="axd-muted"> · {t("dernier envoi")} {new Date(e.connexion!.synchroAt).toLocaleString(t.loc, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>}</div>
              {e.connexion!.erreur && <Banner tone="warning" title={t("Dernier envoi impossible")}>{t(e.connexion!.erreur)}</Banner>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button variant="primary" loading={envoi === "synchroniser"} disabled={!!envoi} onClick={async () => { const x = await agir({ action: "synchroniser" }); if (x) toast.success(x.resultat ? t("{0} ajoutée(s), {1} mise(s) à jour", x.resultat.ajoutees, x.resultat.modifiees) : t("Un envoi est déjà en cours")); }}>{t("Envoyer maintenant")}</Button>
                <Button variant="plain" disabled={!!envoi} onClick={() => { if (confirm(t("Déconnecter Google ? Vos feuilles restent dans votre Drive, mais les commandes n'y seront plus envoyées."))) agir({ action: "delier" }, "Compte déconnecté"); }}>{t("Déconnecter")}</Button>
              </div>
            </> : <>
              <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Chaque commande Releasit arrive dans votre feuille en quelques secondes. AXSO ne voit que les feuilles créées ici, jamais le reste de votre Drive.")}</p>
              {e.connexion?.erreur && <Banner tone="warning" title={t("À reconnecter")}>{t(e.connexion.erreur)}</Banner>}
              <div>{e.disponible ? <a className="axd-btn axd-btn--primary" href={`${API}/connexion`}>{t(e.connexion ? "Reconnecter Google" : "Relier mon compte Google")}</a> : <Button disabled>{t("Bientôt disponible")}</Button>}</div>
            </>}
          </div>
        </Card>

        {relie && <>
          <Card title={t("Feuilles")}>
            <div style={{ display: "grid", gap: 12 }}>
              {e.feuilles.map((f) => (
                <div key={f.id} style={{ display: "grid", gap: 8, padding: 12, borderRadius: 12, border: "1px solid var(--color-border-secondary)" }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <a href={f.url} target="_blank" rel="noreferrer" style={{ fontWeight: 600, flex: 1, minWidth: 140 }}>{f.nom}</a>
                    <span className="axd-muted" style={{ fontSize: 13 }}>{t("{0} commande(s)", f.commandes)}</span>
                    <Toggle checked={f.actif} label={t("Active")} disabled={!!envoi} onChange={(v) => agir({ action: "activer", id: f.id, actif: v })} />
                  </div>
                  {f.erreur && <Banner tone="warning" title={t("Envoi impossible")}>{t(f.erreur)}</Banner>}
                  <EditeurRegle regle={f.regle} e={e} occupe={!!envoi} enregistrer={(regle) => agir({ action: "regle", id: f.id, regle }, "Règle enregistrée")} />
                  <div><Button size="sm" variant="plain" disabled={!!envoi} onClick={() => { if (confirm(t("Retirer cette feuille d'AXSO ? Elle reste dans votre Drive."))) agir({ action: "retirer", id: f.id }, "Feuille retirée"); }}>{t("Retirer")}</Button></div>
                </div>
              ))}
              {neuve ? (
                <div style={{ display: "grid", gap: 8, padding: 12, borderRadius: 12, border: "1px dashed var(--color-border-secondary)" }}>
                  <input className="axd-input" autoFocus maxLength={80} placeholder={t("Nom de la feuille (ex. Commandes Douala)")} value={neuve.nom} onChange={(x) => setNeuve({ ...neuve, nom: x.target.value })} />
                  <EditeurRegle regle={neuve.regle} e={e} occupe={!!envoi} libelle="Créer la feuille" desactive={neuve.nom.trim().length < 2} enregistrer={async (regle) => { if (await agir({ action: "ajouter", nom: neuve.nom.trim(), regle }, "Feuille créée")) setNeuve(null); }} toujours />
                  <div><Button size="sm" variant="plain" onClick={() => setNeuve(null)}>{t("Annuler")}</Button></div>
                </div>
              ) : e.feuilles.length < 10 && <div><Button onClick={() => setNeuve({ nom: "", regle: { type: "ville", valeurs: [] } })}>{t("Ajouter une feuille")}</Button></div>}
            </div>
          </Card>

          <Card title={t("Colonnes")}>
            <div style={{ display: "grid", gap: 10 }}>
              <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Choisissez les colonnes et leur ordre. Le n° de commande et le statut sont toujours présents. Un changement crée un nouvel onglet : l'ancien reste intact.")}</p>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                {colonnes.map((c, i) => (
                  <li key={c} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 10px", borderRadius: 10, border: "1px solid var(--color-border-secondary)" }}>
                    <span style={{ flex: 1 }}>{t(nomsColonnes.get(c) ?? c)}</span>
                    <button type="button" className="axd-icon-btn" aria-label={t("Monter")} disabled={i <= 1} onClick={() => deplacer(i, -1)}>▲</button>
                    <button type="button" className="axd-icon-btn" aria-label={t("Descendre")} disabled={i === 0 || i === colonnes.length - 1} onClick={() => deplacer(i, 1)}>▼</button>
                    <button type="button" className="axd-icon-btn" aria-label={t("Retirer")} disabled={c === "numero" || c === "statut"} onClick={() => setColonnes(colonnes.filter((x) => x !== c))}>×</button>
                  </li>
                ))}
              </ul>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{e.colonnesPossibles.filter((c) => !colonnes.includes(c.id)).map((c) => <Button key={c.id} size="sm" onClick={() => setColonnes([...colonnes, c.id])}>{`+ ${t(c.nom)}`}</Button>)}</div>
              <div><Button variant="primary" disabled={!modifie || !!envoi} loading={envoi === "colonnes"} onClick={() => agir({ action: "colonnes", colonnes }, "Colonnes enregistrées")}>{t("Enregistrer")}</Button></div>
            </div>
          </Card>

          <Card title={t("Changer les statuts depuis la feuille")}>
            <div style={{ display: "grid", gap: 10 }}>
              <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4, fontSize: 13.5 }}>
                <li>{t("Dans la feuille : Extensions → Apps Script.")}</li><li>{t("Effacez tout, collez le script, enregistrez.")}</li><li>{t("Choisissez « axsoInstaller », touchez Exécuter et acceptez.")}</li><li>{t("Changez un statut : la commande suit dans AXSO.")}</li>
              </ol>
              <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>{t("Le script contient une clé secrète : toute personne qui peut modifier la feuille peut changer vos statuts. À refaire pour chaque feuille.")}</p>
              {script ? <>
                <textarea readOnly className="axd-input" rows={8} style={{ height: "auto", padding: 10, fontFamily: "monospace", fontSize: 12 }} value={script} onFocus={(x) => x.target.select()} aria-label={t("Script")} />
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button variant="primary" onClick={() => navigator.clipboard.writeText(script).then(() => toast.success(t("Script copié")), () => toast.error(t("Copie impossible : sélectionnez le texte")))}>{t("Copier le script")}</Button>
                  <Button variant="plain" disabled={!!envoi} onClick={async () => { if (!confirm(t("Créer une nouvelle clé ? Les scripts déjà installés ne marcheront plus."))) return; const x = await agir({ action: "nouveau_secret" }); if (x?.script) setScript(x.script); }}>{t("Nouvelle clé")}</Button>
                </div>
              </> : <div><Button loading={envoi === "script"} onClick={async () => { const x = await agir({ action: "script" }); if (x?.script) setScript(x.script); }}>{t("Afficher le script")}</Button></div>}
            </div>
          </Card>
        </>}
      </div>
    </Page>
  );
}

function EditeurRegle({ regle, e, enregistrer, occupe, libelle = "Enregistrer la règle", desactive, toujours }: { regle: Regle; e: Etat; enregistrer: (r: Regle) => void; occupe: boolean; libelle?: string; desactive?: boolean; toujours?: boolean }) {
  const t = useT();
  const [r, setR] = useState(regle);
  const [ville, setVille] = useState("");
  useEffect(() => setR(regle), [JSON.stringify(regle)]); // eslint-disable-line react-hooks/exhaustive-deps
  const nom = (v: string) => (r.type === "produit" ? e.produits.find((p) => p.id === v)?.nom ?? t("Produit retiré") : v);
  const ajouter = (v: string) => { const x = v.trim(); if (x && !r.valeurs.includes(x)) setR({ ...r, valeurs: [...r.valeurs, x] }); };
  const valide = (r.type !== "ville" && r.type !== "produit") || r.valeurs.length > 0;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <select className="axd-input" value={r.type} aria-label={t("Commandes envoyées")} onChange={(x) => setR({ type: x.target.value as Regle["type"], valeurs: [] })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select>
      {(r.type === "ville" || r.type === "produit") && <>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{r.valeurs.map((v) => <button key={v} type="button" className="axd-btn axd-btn--sm" aria-label={t("Retirer {0}", nom(v))} onClick={() => setR({ ...r, valeurs: r.valeurs.filter((x) => x !== v) })}>{nom(v)} ×</button>)}</div>
        {r.type === "produit"
          ? <select className="axd-input" value="" aria-label={t("Ajouter un produit")} onChange={(x) => ajouter(x.target.value)}><option value="">{t("Ajouter un produit…")}</option>{e.produits.filter((p) => !r.valeurs.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}</select>
          : <div style={{ display: "flex", gap: 6 }}><input className="axd-input" list="axso-villes" placeholder={t("Ville")} value={ville} maxLength={80} onChange={(x) => setVille(x.target.value)} onKeyDown={(x) => { if (x.key === "Enter") { x.preventDefault(); ajouter(ville); setVille(""); } }} /><Button onClick={() => { ajouter(ville); setVille(""); }}>{t("Ajouter")}</Button><datalist id="axso-villes">{e.villes.map((v) => <option key={v} value={v} />)}</datalist></div>}
      </>}
      {(toujours || JSON.stringify(r) !== JSON.stringify(regle)) && <div><Button size="sm" variant="primary" disabled={!valide || occupe || desactive} loading={occupe} onClick={() => enregistrer(r)}>{t(libelle)}</Button></div>}
    </div>
  );
}
