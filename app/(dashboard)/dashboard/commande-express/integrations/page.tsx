"use client";
// Intégrations Releasit COD AXSO : conversions envoyées depuis le serveur à Meta et TikTok (en plus du pixel
// du navigateur, sans doublon), moment de l'achat (création ou confirmation), événement de test.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader, Card, Badge, Button, Banner } from "@/components/dashboard/design-system";
import { OngletsCommandeExpress } from "@/components/dashboard/commande-express/OngletsApp";
import { useT } from "@/components/I18nProvider";

// Un jeton par pixel (Meta et TikTok donnent un jeton par pixel) ; le jeton commun sert de repli. Les jetons
// ne reviennent jamais du serveur : seulement « propre », « commun » ou rien.
type Reseau = "meta" | "tiktok";
type EtatReseau = { pixels: { id: string; jeton: "propre" | "commun" | null }[]; commun: boolean };
type Etat = { meta: EtatReseau; tiktok: EtatReseau; metaTestCode: string; modePurchase: "creation" | "confirmation" };
const RESEAUX = [
  { id: "meta", nom: "Meta (Facebook, Instagram)", aide: "Jeton d'accès de l'API Conversions (Gestionnaire d'événements → votre pixel → Paramètres)" },
  { id: "tiktok", nom: "TikTok", aide: "Jeton d'accès de l'Events API (TikTok Events Manager → votre pixel → Paramètres)" },
] as const;

export default function IntegrationsPage() {
  const t = useT();
  const [e, setE] = useState<Etat | null>(null);
  // Saisies en cours, clé « reseau:pixel » ou « reseau:* » pour le jeton commun.
  const [saisies, setSaisies] = useState<Record<string, string>>({}), [code, setCode] = useState("");
  const saisie = (cle: string) => saisies[cle] ?? "";
  const saisir = (cle: string, v: string) => setSaisies((s) => ({ ...s, [cle]: v }));
  const [envoi, setEnvoi] = useState(false);
  const charger = useCallback(() => fetch("/api/commande-express/integrations").then((r) => (r.ok ? r.json() : null)).then((x) => { if (x) { setE(x); setCode(x.metaTestCode); } }), []);
  useEffect(() => { charger(); }, [charger]);

  const appel = async (init: RequestInit, ok: string) => {
    setEnvoi(true);
    try {
      const r = await fetch("/api/commande-express/integrations", { ...init, headers: { "Content-Type": "application/json" } });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(x.error ?? "Enregistrement impossible");
      return x;
    } catch (err) { toast.error(t(err instanceof Error ? err.message : "Enregistrement impossible")); return null; }
    finally { setEnvoi(false); if (ok) await charger(); }
  };
  const enregistrer = async (maj: Record<string, unknown>, cle?: string) => {
    const x = await appel({ method: "PATCH", body: JSON.stringify(maj) }, "ok");
    if (x) { toast.success(t("Intégration enregistrée")); if (cle) saisir(cle, ""); }
  };
  // Jeton commun (pixel « * ») ou jeton d'un pixel ; « - » le retire.
  const enregistrerJeton = (reseau: Reseau, pixel: string, valeur: string) => enregistrer(pixel === "*"
    ? { [reseau === "meta" ? "metaToken" : "tiktokToken"]: valeur }
    : { [reseau === "meta" ? "metaJetons" : "tiktokJetons"]: { [pixel]: valeur } }, `${reseau}:${pixel}`);
  const tester = async (seul?: { reseau: Reseau; pixel: string }) => {
    const x = await appel({ method: "POST", ...(seul && { body: JSON.stringify(seul) }) }, "");
    if (!x) return;
    const r = Object.entries(x.resultats as Record<string, { ok: boolean; detail?: string }>);
    const ko = r.filter(([, v]) => !v.ok);
    if (!ko.length) toast.success(t("Événement de test envoyé : vérifiez-le dans le Gestionnaire d'événements"));
    else toast.error(`${ko.map(([k]) => k).join(", ")} : ${ko[0][1].detail ?? ""}`.slice(0, 220));
  };

  if (!e) return <Page width="narrow"><PageHeader icon="link" title={t("Intégrations")} /><Card><p className="axd-muted" style={{ margin: 0 }}>{t("Chargement...")}</p></Card></Page>;

  return (
    <Page width="narrow">
      <PageHeader icon="link" title={t("Intégrations")} backHref="/dashboard/commande-express" />
      <OngletsCommandeExpress />
      <div style={{ display: "grid", gap: "var(--space-400)", marginTop: "var(--space-400)" }}>
        <Banner tone="info" title={t("Vos publicités apprennent de chaque vente")}>
          {t("En plus du pixel du navigateur (souvent bloqué), AXSO envoie la vente directement à Meta et TikTok. Le même n° de commande sert d'identifiant : la vente n'est jamais comptée deux fois.")}
        </Banner>

        <Card title={t("Moment de l'achat")}>
          <div style={{ display: "grid", gap: 8 }}>
            {(["creation", "confirmation"] as const).map((m) => (
              <label key={m} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: 10, borderRadius: 10, border: "1px solid var(--color-border-secondary)", cursor: "pointer" }}>
                <input type="radio" name="mode" checked={e.modePurchase === m} onChange={() => enregistrer({ modePurchase: m })} style={{ marginTop: 3 }} />
                <span><b>{t(m === "creation" ? "À la commande" : "À la confirmation (recommandé en paiement à la livraison)")}</b><br />
                  <span className="axd-muted" style={{ fontSize: 13 }}>{t(m === "creation" ? "L'achat est envoyé dès que le client valide le formulaire." : "Le navigateur envoie un « Lead » ; l'achat part quand votre équipe confirme la commande au téléphone. La publicité apprend des vrais acheteurs, pas des faux numéros.")}</span></span>
              </label>
            ))}
          </div>
        </Card>

        {RESEAUX.map(({ id, nom, aide }) => {
          const r = e[id], relies = r.pixels.filter((p) => p.jeton).length;
          return (
            <Card key={id} title={nom} actions={<Badge tone={relies ? "success" : "neutral"}>{relies ? `${relies}/${r.pixels.length} ${t("connecté(s)")}` : t("Non connecté")}</Badge>}>
              <div style={{ display: "grid", gap: 12 }}>
                {!r.pixels.length && <div style={{ fontSize: 13.5 }} className="axd-muted">{t("Aucun pixel : ajoutez-le d'abord dans")} <Link href="/dashboard/marketing/tracking">{t("Marketing → Suivi")}</Link>.</div>}
                {r.pixels.length > 0 && <span style={{ fontWeight: 600, fontSize: 13.5 }}>{t(aide)}</span>}
                {r.pixels.map((p) => {
                  const cle = `${id}:${p.id}`;
                  return (
                    <div key={p.id} style={{ display: "grid", gap: 8, padding: 10, borderRadius: 10, border: "1px solid var(--color-border-secondary)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        <span style={{ fontFamily: "monospace", fontSize: 13.5 }}>{p.id}</span>
                        <Badge tone={p.jeton ? "success" : "neutral"}>{t(p.jeton === "propre" ? "Jeton configuré" : p.jeton === "commun" ? "Jeton commun" : "Sans jeton")}</Badge>
                      </div>
                      <input className="axd-input" type="password" autoComplete="off" aria-label={`${t("Jeton du pixel")} ${p.id}`} placeholder={t(p.jeton === "propre" ? "Jeton enregistré (laisser vide pour le garder)" : "Collez le jeton de ce pixel")} value={saisie(cle)} onChange={(x) => saisir(cle, x.target.value)} />
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <Button variant="primary" disabled={envoi || !saisie(cle).trim()} onClick={() => enregistrerJeton(id, p.id, saisie(cle))}>{t("Enregistrer")}</Button>
                        <Button disabled={envoi || !p.jeton} onClick={() => tester({ reseau: id, pixel: p.id })}>{t("Tester")}</Button>
                        {p.jeton === "propre" && <Button variant="plain" disabled={envoi} onClick={() => { if (confirm(t("Retirer ce jeton ?"))) enregistrerJeton(id, p.id, "-"); }}>{t("Retirer le jeton")}</Button>}
                      </div>
                    </div>
                  );
                })}
                {(r.pixels.length > 1 || r.commun) && (
                  <label style={{ display: "grid", gap: 6 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{t("Jeton commun (facultatif) : utilisé pour les pixels sans jeton propre")}</span>
                    <input className="axd-input" type="password" autoComplete="off" placeholder={t(r.commun ? "Jeton enregistré (laisser vide pour le garder)" : "Ex. jeton d'un utilisateur système qui gère plusieurs pixels")} value={saisie(`${id}:*`)} onChange={(x) => saisir(`${id}:*`, x.target.value)} />
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Button disabled={envoi || !saisie(`${id}:*`).trim()} onClick={() => enregistrerJeton(id, "*", saisie(`${id}:*`))}>{t("Enregistrer le jeton commun")}</Button>
                      {r.commun && <Button variant="plain" disabled={envoi} onClick={() => { if (confirm(t("Retirer ce jeton ?"))) enregistrerJeton(id, "*", "-"); }}>{t("Retirer le jeton commun")}</Button>}
                    </div>
                  </label>
                )}
                {id === "meta" && <label style={{ display: "grid", gap: 6 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{t("Code de test (facultatif, ex. TEST12345)")}</span>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input className="axd-input" style={{ flex: "1 1 180px" }} maxLength={40} value={code} onChange={(x) => setCode(x.target.value)} />
                    <Button disabled={envoi || code === e.metaTestCode} onClick={() => enregistrer({ metaTestCode: code })}>{t("Enregistrer")}</Button>
                  </div></label>}
              </div>
            </Card>
          );
        })}

        <Card title="Google Sheets">
          <div style={{ display: "grid", gap: 10 }}>
            <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Chaque commande Releasit arrive dans votre feuille en quelques secondes. AXSO ne voit que les feuilles créées ici, jamais le reste de votre Drive.")}</p>
            <div><Button href="/dashboard/commande-express/sheets">{t("Ouvrir Google Sheets")}</Button></div>
          </div>
        </Card>

        <Card title={t("Vérifier")}>
          <div style={{ display: "grid", gap: 8 }}>
            <p className="axd-muted" style={{ margin: 0, fontSize: 13.5 }}>{t("Envoie un achat d'essai (1 FCFA, n° TEST-…) à chaque pixel connecté. Avec un code de test Meta, il apparaît dans l'onglet « Tester les événements ».")}</p>
            <div><Button disabled={envoi || ![...e.meta.pixels, ...e.tiktok.pixels].some((p) => p.jeton)} onClick={() => tester()}>{t("Envoyer un événement de test")}</Button></div>
          </div>
        </Card>
      </div>
    </Page>
  );
}
