// Espace agence › Livreurs : inviter (lien, WhatsApp), valider, suspendre. Un livreur d'agence
// utilise l'appli livreur habituelle (/livreur) ; seule son agence peut lui confier des courses.
import { prisma } from "@/lib/prisma";
import { getT } from "@/lib/i18n/serveur";
import { STATUTS_COURSE_ACTIVE } from "@/lib/commandes";
import { Badge } from "@/components/dashboard/design-system/components/Badge";
import { ActionsLivreurAgence, InvitationLivreurs } from "@/components/agence/ActionsAgence";
import { agenceConnectee } from "../session";

export const dynamic = "force-dynamic";
const VEHICULES: Record<string, string> = { moto: "Moto", voiture: "Voiture", velo: "Vélo", a_pied: "À pied" };

export default async function LivreursAgence() {
  const t = await getT();
  const { agence } = await agenceConnectee();
  const livreurs = await prisma.livreur.findMany({
    where: { agenceId: agence.id, tenantId: null },
    select: {
      id: true, nom: true, telephone: true, vehicule: true, zone: true, disponible: true, actif: true, valideAt: true,
      _count: { select: { commandes: { where: { statut: { in: STATUTS_COURSE_ACTIVE } } } } },
    },
    orderBy: [{ actif: "asc" }, { createdAt: "desc" }],
  });
  const livrees = new Map((await prisma.commande.groupBy({ by: ["livreurId"], where: { livreurId: { in: livreurs.map((l) => l.id) }, statut: "livree" }, _count: true })).map((g) => [g.livreurId, g._count]));
  const etat = (l: (typeof livreurs)[number]) => (l.actif ? ["Actif", "success"] : l.valideAt ? ["Suspendu", "critical"] : ["À valider", "attention"]) as [string, "success" | "critical" | "attention"];

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{t("Livreurs")}</h1>
      <section className="axd-card" style={{ padding: 16, display: "grid", gap: 10 }}>
        <h2 className="axd-card__title" style={{ margin: 0 }}>{t("Inviter un livreur")}</h2>
        <p className="axd-muted" style={{ margin: 0, fontSize: 13 }}>{t("Le livreur crée son compte avec ce lien, puis vous le validez ici. Il reçoit ensuite vos courses dans l'appli livreur AXSO.")}</p>
        <InvitationLivreurs chemin={`/inscription/livreur?agence=${agence.id}`} agenceNom={agence.nom} />
      </section>
      <section className="axd-card" style={{ overflow: "hidden" }}>
        <div className="axd-card__head" style={{ padding: "14px 16px" }}><h2 className="axd-card__title">{t("Votre flotte")} · {livreurs.length}</h2></div>
        {!livreurs.length ? <p className="axd-muted" style={{ padding: "0 16px 16px", margin: 0 }}>{t("Aucun livreur pour l'instant : envoyez votre lien d'invitation.")}</p> : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {livreurs.map((l) => {
              const [libelle, ton] = etat(l);
              return (
                <li key={l.id} style={{ padding: "14px 16px", borderTop: "1px solid var(--color-border-subdued, #eee)", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <b style={{ color: "var(--color-text-strong)" }}>{l.nom}</b>
                      <Badge tone={ton}>{t(libelle)}</Badge>
                      {l.actif && <Badge tone={l.disponible ? "success" : "neutral"}>{t(l.disponible ? "Disponible" : "Hors service")}</Badge>}
                    </div>
                    <p className="axd-muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
                      <a href={`tel:${l.telephone}`} style={{ color: "var(--color-link)" }}>{l.telephone}</a> · {t(VEHICULES[l.vehicule] ?? l.vehicule)}{l.zone ? ` · ${l.zone}` : ""} · {t("{0} en cours", l._count.commandes)} · {t("{0} livrées", livrees.get(l.id) ?? 0)}
                    </p>
                  </div>
                  <ActionsLivreurAgence livreurId={l.id} actif={l.actif} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
