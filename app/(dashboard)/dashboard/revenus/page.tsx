// Dashboard Revenus et analytics financières
import { auth } from "@/lib/auth";
import { exigerModule } from "@/lib/permissions-server";
import { prisma } from "@/lib/prisma";
import { CHAMPS_CA, caMarchand } from "@/lib/commandes";
import { commissionPrelevee, sommeCA } from "@/lib/ventes";
import { redirect } from "next/navigation";
import { formatMontant } from "@/lib/utils";
import Link from "next/link";
import { TrendingUp, TrendingDown, DollarSign, BarChart3, ArrowRight, Wallet } from "lucide-react";
import { AgentActiveIndicator } from "@/components/dashboard/AgentActiveIndicator";
import { BoutonRevoirTutoriel } from "@/components/dashboard/ModuleTutorial";
import { RevenusTutorial } from "@/components/dashboard/tutorials/RevenusTutorial";
import { getT } from "@/lib/i18n/serveur";

export default async function RevenusPage() {
  const t = await getT();
  const session = await auth();
  if (!session) redirect("/connexion");
  await exigerModule(session, "finance");

  const tenantId = (session.user as any)?.tenantId;
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) redirect("/inscription");

  const debut30j = new Date();
  debut30j.setDate(debut30j.getDate() - 30);
  const debut7j = new Date();
  debut7j.setDate(debut7j.getDate() - 7);

  const [commandes30j, totalCommissions] = await Promise.all([
    prisma.commande.findMany({
      where: { tenantId, createdAt: { gte: debut30j }, paiementStatut: "completed" },
      select: { ...CHAMPS_CA, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    // Même période que le revenu : déduire les commissions depuis l'ouverture d'un revenu de 30 jours le faussait.
    commissionPrelevee({ tenantId, createdAt: { gte: debut30j } }),
  ]);

  const revenu30j       = sommeCA(commandes30j);
  const revenu7j        = sommeCA(commandes30j.filter((c) => c.createdAt >= debut7j));
  const revenuNet       = revenu30j - totalCommissions;

  // Les 14 derniers jours, jours sans vente compris
  const parJour: Record<string, number> = {};
  for (let i = 13; i >= 0; i--) parJour[new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)] = 0;
  commandes30j.forEach((c) => {
    const jour = c.createdAt.toISOString().slice(0, 10);
    if (jour in parJour) parJour[jour] += caMarchand(c);
  });
  const jours = commandes30j.length ? Object.entries(parJour) : [];
  const maxRevenu = Math.max(...jours.map(([, v]) => v), 1);

  const metriques = [
    {
      label: "Revenu 30 jours",
      value: formatMontant(revenu30j, tenant.devise),
      icon: DollarSign,
      accent: "#F5A623",
      description: "Commandes complétées",
    },
    {
      label: "Revenu 7 jours",
      value: formatMontant(revenu7j, tenant.devise),
      icon: TrendingUp,
      accent: "#16A34A",
      description: "Cette semaine",
    },
    {
      label: "Commissions Axso",
      value: formatMontant(totalCommissions, tenant.devise),
      icon: TrendingDown,
      accent: "#DC2626",
      description: "13 % du numérique et affiliés, 30 jours",
    },
    {
      label: "Revenu net",
      value: formatMontant(Math.max(0, revenuNet), tenant.devise),
      icon: Wallet,
      accent: "#7C3AED",
      description: "Après commissions",
    },
  ];

  return (
    <div className="space-y-6">
      <RevenusTutorial />
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-[#111111] font-[family-name:var(--merchant-font)] inline-flex items-center gap-2">{t("Revenus")}{" "}<AgentActiveIndicator label={t("Agent Revenue actif")} /></h1>
          <BoutonRevoirTutoriel moduleKey="revenus" />
        </div>
        <p className="text-[#717171] text-sm mt-1">{t("Analyse financière de votre boutique")}</p>
      </div>

      {/* Hero card */}
      <div className="bg-white border border-[#E8E8E8] rounded-2xl p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#F4F4F4]">
            <DollarSign size={20} className="text-[#F5A623]" />
          </div>
          <p className="text-[#717171] text-xs uppercase tracking-wider font-semibold">
            {t("Chiffre d'affaires · 30 jours")}
          </p>
        </div>
        <p className="text-3xl md:text-5xl font-bold text-[#111111] font-[family-name:var(--merchant-font)] mb-2">
          {formatMontant(revenu30j, tenant.devise)}
        </p>
        <p className="text-[#717171] text-sm">
          {t("Revenu net après commissions :")}{" "}
          <span className="font-semibold text-[#16A34A]">
            {formatMontant(Math.max(0, revenuNet), tenant.devise)}
          </span>
        </p>
      </div>

      {/* 4 metric cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {metriques.map((m, i) => {
          const Icone = m.icon;
          return (
            <div key={i} className="bg-white border border-[#E8E8E8] rounded-2xl p-5">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#F4F4F4] mb-4">
                <Icone size={16} style={{ color: m.accent }} />
              </div>
              <p className="text-[#111111] text-xl font-bold font-[family-name:var(--merchant-font)]">{t(m.value)}</p>
              <p className="text-[#717171] text-xs mt-1">{t(m.label)}</p>
              <p className="text-[#717171] text-[10px] mt-0.5">{t(m.description)}</p>
            </div>
          );
        })}
      </div>

      {/* Graphique barres 14j */}
      <div className="bg-white border border-[#E8E8E8] rounded-2xl p-6">
        <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#111111]">{t("Revenus journaliers")}</h2>
            <p className="text-[#717171] text-xs mt-0.5">{t("14 derniers jours")}</p>
          </div>
          {jours.length > 0 && (
            <div className="text-right">
              <p className="text-[#111111] font-bold font-[family-name:var(--merchant-font)] text-lg">
                {formatMontant(jours.reduce((s, [, v]) => s + v, 0), tenant.devise)}
              </p>
              <p className="text-[#717171] text-xs">{t("sur la période")}</p>
            </div>
          )}
        </div>
        {jours.length === 0 ? (
          <div className="h-48 flex flex-col items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#F4F4F4] border border-[#E8E8E8] flex items-center justify-center">
              <BarChart3 size={20} className="text-[#717171]" />
            </div>
            <p className="text-[#717171] text-sm">{t("Pas encore de données")}</p>
          </div>
        ) : (
          <div className="flex items-end gap-1 sm:gap-2 h-48">
            {jours.map(([date, revenu]) => {
              const hauteur = Math.max((revenu / maxRevenu) * 100, 3);
              const jour = new Date(date).toLocaleDateString(t.loc, {
                day: "numeric",
                month: "short",
              });
              return (
                <div key={date} className="flex-1 flex flex-col items-center gap-2 group">
                  <div
                    className="relative w-full rounded-t-lg cursor-default"
                    style={{ height: `${hauteur}%`, backgroundColor: "#F5A623", minHeight: "4px", opacity: 0.85 }}
                    title={formatMontant(revenu, tenant.devise)}
                  >
                    <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-[#111111] text-white text-[10px] px-2 py-1 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10 pointer-events-none">
                      {formatMontant(revenu, tenant.devise)}
                    </div>
                  </div>
                  <span className="hidden sm:block text-[#717171] text-[10px] text-center leading-tight">{t(jour)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Répartition des revenus */}
      <div className="bg-white border border-[#E8E8E8] rounded-2xl p-6">
        <h2 className="text-sm font-semibold text-[#111111] mb-5">{t("Répartition des revenus")}</h2>
        <div className="space-y-1">
          {[
            {
              label: "Revenu brut (30j)",
              montant: revenu30j,
              sign: "+",
              signClass: "bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]",
              amountClass: "#F5A623",
              description: "Prix de vos produits payés, hors livraison",
            },
            {
              label: "Commission Axso",
              montant: totalCommissions,
              sign: "−",
              signClass: "bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]",
              amountClass: "#DC2626",
              description: "13 % sur les ventes numériques, et les commissions de vos affiliés. Physique : Axso ne retire rien de votre prix.",
            },
            {
              label: "Revenu net",
              montant: Math.max(0, revenuNet),
              sign: "=",
              signClass: "bg-[#ECFDF5] text-[#16A34A] border border-[#BBF7D0]",
              amountClass: "#16A34A",
              description: "Ce que vous empochez",
              highlight: true,
            },
          ].map((ligne) => (
            <div
              key={ligne.label}
              className={`flex items-center justify-between p-4 rounded-xl ${
                ligne.highlight ? "bg-[#F4F4F4] border border-[#E8E8E8]" : ""
              }`}
            >
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm border ${ligne.signClass}`}>
                  {t(ligne.sign)}
                </div>
                <div>
                  <p className="text-[#111111] text-sm font-medium">{t(ligne.label)}</p>
                  <p className="text-[#717171] text-xs">{t(ligne.description)}</p>
                </div>
              </div>
              <span className="font-bold text-base font-[family-name:var(--merchant-font)]" style={{ color: ligne.amountClass }}>
                {formatMontant(ligne.montant, tenant.devise)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Navigation sous-modules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Link href="/dashboard/revenus/commissions">
          <div className="bg-white border border-[#E8E8E8] rounded-2xl p-6 hover:border-[#D0D0D0] transition-colors group cursor-pointer">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#F4F4F4]">
                  <BarChart3 size={18} className="text-[#7C3AED]" />
                </div>
                <div>
                  <p className="text-[#111111] font-semibold text-sm">{t("Commissions")}</p>
                  <p className="text-[#717171] text-sm mt-0.5">{t("Détail des frais Axso prélevés")}</p>
                </div>
              </div>
              <ArrowRight size={16} className="text-[#717171] group-hover:text-[#111111] group-hover:translate-x-0.5 transition-all duration-200" />
            </div>
            <div className="mt-4 pt-4 border-t border-[#E8E8E8] flex items-center justify-between">
              <span className="text-[#717171] text-xs">{t("Prélevé sur 30 jours")}</span>
              <span className="font-bold text-sm font-[family-name:var(--merchant-font)] text-[#7C3AED]">
                {formatMontant(totalCommissions, tenant.devise)}
              </span>
            </div>
          </div>
        </Link>

        <Link href="/dashboard/analytics">
          <div className="bg-white border border-[#E8E8E8] rounded-2xl p-6 hover:border-[#D0D0D0] transition-colors group cursor-pointer">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#F4F4F4]">
                  <TrendingUp size={18} className="text-[#F5A623]" />
                </div>
                <div>
                  <p className="text-[#111111] font-semibold text-sm">{t("Analytics complètes")}</p>
                  <p className="text-[#717171] text-sm mt-0.5">{t("Visites, conversions, entonnoir")}</p>
                </div>
              </div>
              <ArrowRight size={16} className="text-[#717171] group-hover:text-[#111111] group-hover:translate-x-0.5 transition-all duration-200" />
            </div>
            <div className="mt-4 pt-4 border-t border-[#E8E8E8] flex items-center justify-between">
              <span className="text-[#717171] text-xs">{t("Période analysée")}</span>
              <span className="font-bold text-sm font-[family-name:var(--merchant-font)] text-[#111111]">{t("30 jours")}</span>
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}
