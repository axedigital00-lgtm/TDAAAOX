// Espace agence › Courses : courses confiées par les boutiques (à assigner, en cours) et historique.
import { prisma } from "@/lib/prisma";
import { getT } from "@/lib/i18n/serveur";
import { formatMontant } from "@/lib/utils";
import { STATUTS_COURSE_ACTIVE } from "@/lib/commandes";
import { whereLivreursAgence } from "@/lib/livraison-perimetre";
import { Badge } from "@/components/dashboard/design-system/components/Badge";
import { LiveRefreshBadge } from "@/components/dashboard/LiveRefreshBadge";
import { AssignerCourseAgence } from "@/components/agence/ActionsAgence";
import { agenceConnectee } from "./session";

export const dynamic = "force-dynamic";

const STATUTS: Record<string, [string, "neutral" | "info" | "success" | "warning" | "critical" | "attention"]> = {
  en_attente: ["En attente", "neutral"], confirmee: ["Confirmée", "info"], en_preparation: ["En préparation", "info"],
  expediee: ["En livraison", "attention"], tentative_echouee: ["Échec, à relivrer", "critical"], livree: ["Livrée", "success"], annulee: ["Annulée", "neutral"],
};
const COD = ["whatsapp_cod", "direct_cod", "cod"];

export default async function CoursesAgence() {
  const t = await getT();
  const { agence } = await agenceConnectee();
  const depuis = new Date(Date.now() - 30 * 86400_000);
  const select = { id: true, numero: true, statut: true, ville: true, adresseLivraison: true, createdAt: true, updatedAt: true, montantTotal: true, devise: true, methodePaiement: true, livreurId: true, livreurNom: true, tenant: { select: { nomBoutique: true } } } as const;
  const [actives, historique, livreurs, livrees30] = await Promise.all([
    prisma.commande.findMany({ where: { agenceId: agence.id, statut: { notIn: ["livree", "annulee"] } }, select, orderBy: { createdAt: "asc" }, take: 200 }),
    prisma.commande.findMany({ where: { agenceId: agence.id, statut: { in: ["livree", "annulee"] } }, select, orderBy: { updatedAt: "desc" }, take: 30 }),
    prisma.livreur.findMany({
      where: whereLivreursAgence(agence.id),
      select: { id: true, nom: true, disponible: true, _count: { select: { commandes: { where: { statut: { in: STATUTS_COURSE_ACTIVE } } } } } },
      orderBy: [{ disponible: "desc" }, { nom: "asc" }],
    }),
    prisma.commande.count({ where: { agenceId: agence.id, statut: "livree", livreeAt: { gte: depuis } } }),
  ]);
  const choix = livreurs.map((l) => ({ id: l.id, nom: l.nom, disponible: l.disponible, enCours: l._count.commandes }));
  const aAssigner = actives.filter((c) => !c.livreurId);
  const enCours = actives.filter((c) => c.livreurId);

  const ligne = (c: (typeof actives)[number], actions: boolean) => (
    <li key={c.id} style={{ padding: "14px 16px", borderTop: "1px solid var(--color-border-subdued, #eee)", display: "grid", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <b style={{ color: "var(--color-text-strong)" }}>#{c.numero} · {c.tenant.nomBoutique}</b>
        <Badge tone={STATUTS[c.statut]?.[1] ?? "neutral"}>{t(STATUTS[c.statut]?.[0] ?? c.statut)}</Badge>
      </div>
      <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>
        {c.adresseLivraison}, {c.ville}
        {COD.includes(c.methodePaiement) && <> · {t("À encaisser")} <b>{formatMontant(c.montantTotal, c.devise)}</b></>}
        {c.livreurNom && <> · {t("Livreur")} : {c.livreurNom}</>}
        {" · "}{c.createdAt.toLocaleString(t.loc, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
      </p>
      {actions && <AssignerCourseAgence commandeId={c.id} livreurs={choix} livreurActuelId={c.livreurId} />}
    </li>
  );

  const carte = (titre: string, liste: typeof actives, vide: string, actions: boolean) => (
    <section className="axd-card" style={{ overflow: "hidden" }}>
      <div className="axd-card__head" style={{ padding: "14px 16px" }}><h2 className="axd-card__title">{t(titre)} · {liste.length}</h2></div>
      {liste.length ? <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{liste.map((c) => ligne(c, actions))}</ul> : <p className="axd-muted" style={{ padding: "0 16px 16px", margin: 0 }}>{t(vide)}</p>}
    </section>
  );

  return (
    <div className="axd-stack" style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{t("Courses")}</h1>
        <LiveRefreshBadge intervalMs={20000} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
        {[["À assigner", aAssigner.length], ["En cours", enCours.length], ["Livrées (30 j)", livrees30], ["Livreurs actifs", livreurs.length]].map(([l, v]) => (
          <div key={l as string} className="axd-card" style={{ padding: 16 }}><div className="axd-muted" style={{ fontSize: 12 }}>{t(l as string)}</div><div style={{ fontSize: 24, fontWeight: 700 }}>{v}</div></div>
        ))}
      </div>
      {carte("À assigner", aAssigner, "Aucune course en attente. Les boutiques vous confient leurs courses depuis leurs commandes.", true)}
      {carte("En cours", enCours, "Aucune course en cours.", true)}
      {carte("Historique", historique, "Les courses terminées apparaîtront ici.", false)}
    </div>
  );
}
