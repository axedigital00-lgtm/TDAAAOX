import { ProlongerSession } from "@/components/ProlongerSession";
import "@fontsource-variable/inter/wght.css";
import "@/components/livreur/espace-livreur.css";
import { auth } from "@/lib/auth";
import { ActivationPush } from "@/components/ActivationPush";
import { MenusDeroulants } from "@/components/ui/MenusDeroulants";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Home, List, LogOut, Network } from "lucide-react";
import { NotificationsPanel } from "@/components/livreur/NotificationsPanel";
import { DisponibiliteToggle } from "@/components/livreur/DisponibiliteToggle";
import { I18nProvider } from "@/components/I18nProvider";
import { getLangue, dico } from "@/lib/i18n/serveur";
import { CAPTER_INSTALLATION } from "@/components/ui/installer-app";
import { InstallerApp } from "@/components/ui/InstallerApp";
import { GeoTracker } from "@/components/livreur/GeoTracker";
import { getT } from "@/lib/i18n/serveur";


// Manifeste : installable (écran d'accueil), exigé par iPhone pour les notifications push.
export const metadata = { manifest: "/manifest-livreur.webmanifest" };
export default async function LivreurLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const session = await auth();
  if (!session) redirect("/connexion");

  const role = (session.user as any)?.role;
  if (role !== "livreur") redirect("/dashboard");

  const livreur = await prisma.livreur.findFirst({
    where: { userId: (session.user as any)?.id },
    include: { tenant: { select: { nomBoutique: true } }, agence: { select: { nom: true } } },
  });

  if (!livreur) redirect("/connexion");

  const profilReseau = await prisma.fournisseurLogistique.findUnique({ where: { livreurId: livreur.id }, select: { id: true } });
  const enLivraison = (await prisma.commande.count({ where: { livreurId: livreur.id, statut: "expediee" } })) > 0;

  return (
    <I18nProvider langue={await getLangue()} dico={await dico("livreur")}>
    <div className="axe-livreur">
      <ActivationPush espace="livreur" />
      <MenusDeroulants />
      <ProlongerSession />
      {/* Header premium */}
      <header className="axe-barre sticky top-0 z-50 border-b">
        <div className="max-w-2xl lg:max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo-dark.png" alt={t("Axso")}
              style={{ height: "30px", width: "auto", objectFit: "contain", flexShrink: 0 }}
            />
            <div className="min-w-0">
              <p className="text-white font-semibold text-sm leading-none truncate">{t(livreur.nom.split(" ")[0])}</p>
              <p className="text-gray-500 text-xs truncate">
                {t(livreur.tenant?.nomBoutique) || livreur.agence?.nom || t("Livreur indépendant")}
              </p>
            </div>
          </div>

          {/* Navigation PC (la barre du bas est réservée au mobile) */}
          <nav className="hidden lg:flex items-center gap-1 text-sm">
            <Link href="/livreur" className="flex items-center gap-2 px-3 py-2 rounded-xl text-gray-400 hover:text-[#EDA900] hover:bg-white/5 transition-colors">
              <Home size={16} />{t("Accueil")}
            </Link>
            <Link href="/livreur/commandes" className="flex items-center gap-2 px-3 py-2 rounded-xl text-gray-400 hover:text-[#EDA900] hover:bg-white/5 transition-colors">
              <List size={16} />{t("Livraisons")}
            </Link>
            <Link href="/transporteur" className="flex items-center gap-2 px-3 py-2 rounded-xl text-gray-400 hover:bg-white/5 transition-colors">
              <Network size={16} />{t("Réseau")}
            </Link>
            <Link href="/connexion" className="flex items-center gap-2 px-3 py-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-white/5 transition-colors">
              <LogOut size={16} />{t("Quitter")}
            </Link>
          </nav>

          <div className="flex items-center gap-2 flex-shrink-0">
            <DisponibiliteToggle livreurId={livreur.id} disponible={livreur.disponible} />
            <NotificationsPanel />
          </div>
        </div>
      </header>

      {/* Tracker GPS silencieux */}
      <GeoTracker livreurId={livreur.id} enLivraison={enLivraison} />

      <main className="axe-contenu max-w-2xl lg:max-w-5xl mx-auto px-4 py-5 pb-24 lg:pb-10">
        {!livreur.actif && (
          <div className="mb-5 rounded-2xl border border-[#EDA900]/25 bg-[#EDA900]/10 px-4 py-3 text-sm text-[#EDA900]">
            {livreur.valideAt
              ? t("Votre compte est suspendu. Contactez l'équipe Axso pour le réactiver.")
              : livreur.agence
                ? t("Votre compte est en attente de validation par {0}. Vous recevrez ses courses dès qu'il sera validé.", livreur.agence.nom)
                : t("Votre compte est en attente de validation par l'équipe Axso. Vous recevrez des livraisons dès qu'il sera validé.")}
          </div>
        )}
        {!profilReseau && !livreur.agenceId && (
          <div className="axe-reseau">
            <p><b>{t("Rejoignez le réseau AXSO")}</b>{t("Complétez votre profil pour recevoir des courses de toutes les boutiques.")}</p>
            <Link href="/transporteur">{t("Compléter mon profil")}</Link>
          </div>
        )}
        {children}
        <InstallerApp className="axe-installer" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", height: 46, marginTop: 16, borderRadius: 12, border: "1px solid currentColor", background: "transparent", fontWeight: 600 }} />
      </main>

      {/* Bottom nav */}
      <nav className="axe-barre lg:hidden fixed bottom-0 left-0 right-0 border-t safe-area-bottom">
        <div className="max-w-2xl mx-auto px-4 py-3 grid grid-cols-4">
          <Link href="/livreur" className="flex flex-col items-center gap-1 text-gray-400 hover:text-[#EDA900] transition-colors py-1">
            <Home size={20} />
            <span className="text-[10px]">{t("Accueil")}</span>
          </Link>
          <Link href="/livreur/commandes" className="flex flex-col items-center gap-1 text-gray-400 hover:text-[#EDA900] transition-colors py-1">
            <List size={20} />
            <span className="text-[10px]">{t("Livraisons")}</span>
          </Link>
          <Link href="/transporteur" className="flex flex-col items-center gap-1 text-gray-400 transition-colors py-1">
            <Network size={20} />
            <span className="text-[10px]">{t("Réseau")}</span>
          </Link>
          <Link href="/connexion" className="flex flex-col items-center gap-1 text-gray-500 hover:text-red-400 transition-colors py-1">
            <LogOut size={20} />
            <span className="text-[10px]">{t("Quitter")}</span>
          </Link>
        </div>
      </nav>
    </div>
    </I18nProvider>
  );
}
