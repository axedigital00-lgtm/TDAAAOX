// Espace agence › Gains : rémunération des courses livrées par les livreurs de l'agence et leurs retraits.
// Les gains sont crédités au solde de chaque livreur (lib/gains-livreur.ts) ; il les retire depuis son appli.
import { prisma } from "@/lib/prisma";
import { getT } from "@/lib/i18n/serveur";
import { formatMontant } from "@/lib/utils";
import { Badge } from "@/components/dashboard/design-system/components/Badge";
import { agenceConnectee } from "../session";

export const dynamic = "force-dynamic";

export default async function GainsAgence() {
  const t = await getT();
  const { agence } = await agenceConnectee();
  const livreurs = await prisma.livreur.findMany({ where: { agenceId: agence.id, tenantId: null }, select: { id: true, nom: true } });
  const ids = livreurs.map((l) => l.id);
  const nom = new Map(livreurs.map((l) => [l.id, l.nom]));
  const depuis = new Date(Date.now() - 30 * 86400_000);
  const [totaux, mois, derniers, retraits, soldes] = await Promise.all([
    prisma.gainLivreur.groupBy({ by: ["livreurId", "devise"], where: { livreurId: { in: ids } }, _sum: { montant: true }, _count: true }),
    prisma.gainLivreur.groupBy({ by: ["devise"], where: { livreurId: { in: ids }, createdAt: { gte: depuis } }, _sum: { montant: true }, _count: true }),
    prisma.gainLivreur.findMany({ where: { livreurId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.retraitLivreur.findMany({ where: { livreurId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.soldeLivreur.groupBy({ by: ["devise"], where: { livreurId: { in: ids } }, _sum: { solde: true } }),
  ]);
  const cellule = { padding: "10px 16px", borderTop: "1px solid var(--color-border-subdued, #eee)", fontSize: 13 } as const;
  const date = (d: Date) => d.toLocaleDateString(t.loc, { day: "2-digit", month: "short" });

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{t("Gains")}</h1>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
        {(mois.length ? mois : [{ devise: agence.devise, _sum: { montant: 0 }, _count: 0 }]).map((m) => (
          <div key={m.devise} className="axd-card" style={{ padding: 16 }}><div className="axd-muted" style={{ fontSize: 12 }}>{t("Gains des 30 derniers jours")}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMontant(m._sum.montant ?? 0, m.devise)}</div><div className="axd-muted" style={{ fontSize: 12 }}>{t("{0} course(s)", m._count)}</div></div>
        ))}
        {soldes.map((s) => (
          <div key={s.devise} className="axd-card" style={{ padding: 16 }}><div className="axd-muted" style={{ fontSize: 12 }}>{t("Soldes à retirer (livreurs)")}</div><div style={{ fontSize: 22, fontWeight: 700 }}>{formatMontant(s._sum.solde ?? 0, s.devise)}</div></div>
        ))}
      </div>
      <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>{t("Payé en ligne : le gain est crédité au solde du livreur, qui le retire sur son Mobile Money depuis son appli. Payé en espèces : le livreur garde sa part sur l'argent encaissé.")}</p>

      <section className="axd-card" style={{ overflow: "hidden" }}>
        <div className="axd-card__head" style={{ padding: "14px 16px" }}><h2 className="axd-card__title">{t("Par livreur")}</h2></div>
        {!totaux.length ? <p className="axd-muted" style={{ padding: "0 16px 16px", margin: 0 }}>{t("Aucun gain pour l'instant.")}</p> : totaux.map((g) => (
          <div key={`${g.livreurId}-${g.devise}`} style={{ ...cellule, display: "flex", justifyContent: "space-between", gap: 8 }}><span>{nom.get(g.livreurId)} · {t("{0} course(s)", g._count)}</span><b>{formatMontant(g._sum.montant ?? 0, g.devise)}</b></div>
        ))}
      </section>

      <section className="axd-card" style={{ overflow: "hidden" }}>
        <div className="axd-card__head" style={{ padding: "14px 16px" }}><h2 className="axd-card__title">{t("Dernières courses rémunérées")}</h2></div>
        {!derniers.length ? <p className="axd-muted" style={{ padding: "0 16px 16px", margin: 0 }}>{t("Aucune course rémunérée.")}</p> : derniers.map((g) => (
          <div key={g.id} style={{ ...cellule, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><span>{date(g.createdAt)} · #{g.numero} · {nom.get(g.livreurId)} · {t(g.paiement === "especes" ? "Espèces" : "En ligne")}</span><b>{formatMontant(g.montant, g.devise)}</b></div>
        ))}
      </section>

      <section className="axd-card" style={{ overflow: "hidden" }}>
        <div className="axd-card__head" style={{ padding: "14px 16px" }}><h2 className="axd-card__title">{t("Retraits")}</h2></div>
        {!retraits.length ? <p className="axd-muted" style={{ padding: "0 16px 16px", margin: 0 }}>{t("Aucun retrait.")}</p> : retraits.map((r) => (
          <div key={r.id} style={{ ...cellule, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span>{date(r.createdAt)} · {nom.get(r.livreurId)} · {formatMontant(r.montant, r.devise)}</span>
            <Badge tone={r.statut === "complete" ? "success" : r.statut === "echoue" ? "critical" : "attention"}>{t(r.statut === "complete" ? "Payé" : r.statut === "echoue" ? "Refusé" : "En attente")}</Badge>
          </div>
        ))}
      </section>
    </div>
  );
}
