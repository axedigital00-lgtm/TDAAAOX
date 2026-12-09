// Espace agence › Carte : position en direct des livreurs de l'agence (envoyée par l'appli livreur
// pendant leurs livraisons). Au-delà de 15 minutes, le point est grisé ; au-delà de 2 h, masqué.
import { prisma } from "@/lib/prisma";
import { getT } from "@/lib/i18n/serveur";
import { CarteLogistique, type PointCarte } from "@/components/logistique/CarteLogistique";
import { LiveRefreshBadge } from "@/components/dashboard/LiveRefreshBadge";
import { agenceConnectee } from "../session";

export const dynamic = "force-dynamic";

export default async function CarteAgence() {
  const t = await getT();
  const { agence } = await agenceConnectee();
  const maintenant = Date.now();
  const livreurs = await prisma.livreur.findMany({
    where: { agenceId: agence.id, tenantId: null, actif: true, latitude: { not: null }, longitude: { not: null }, positionAt: { gte: new Date(maintenant - 2 * 3600_000) } },
    select: { id: true, nom: true, latitude: true, longitude: true, positionAt: true },
  });
  const points: PointCarte[] = livreurs.map((l) => ({
    id: l.id, lat: l.latitude!, lng: l.longitude!, type: "livreur",
    libelle: `${l.nom} · ${l.positionAt!.toLocaleTimeString(t.loc, { hour: "2-digit", minute: "2-digit" })}`,
    perime: maintenant - l.positionAt!.getTime() > 15 * 60_000,
  }));
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{t("Carte de la flotte")}</h1>
        <LiveRefreshBadge intervalMs={20000} />
      </div>
      <section className="axd-card" style={{ padding: 12 }}>
        <CarteLogistique points={points} hauteur={460} />
        <p className="axd-muted" style={{ margin: "10px 4px 0", fontSize: 13 }}>
          {points.length ? t("{0} livreur(s) localisé(s) ces 2 dernières heures. Un point grisé date de plus de 15 minutes.", points.length) : t("Aucun livreur localisé : la position est partagée par l'appli livreur pendant les livraisons.")}
        </p>
      </section>
    </div>
  );
}
