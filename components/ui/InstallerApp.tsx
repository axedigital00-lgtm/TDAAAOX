"use client";
// Bouton « Installer l'application » : absent si AXSO est déjà installé ou si le navigateur ne sait pas le
// faire. Sur iPhone, Safari n'a pas d'installation automatique : on explique le geste.
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useT } from "@/components/I18nProvider";

type Invite = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const fenetre = () => window as unknown as { __axsoInstall?: Invite | null };

export function InstallerApp({ className, style, icone = 16 }: { className?: string; style?: React.CSSProperties; icone?: number }) {
  const t = useT();
  const [etat, setEtat] = useState<"rien" | "pret" | "ios">("rien");
  const [aide, setAide] = useState(false);
  useEffect(() => {
    const voir = () => {
      const installee = matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      setEtat(installee ? "rien" : fenetre().__axsoInstall ? "pret" : ios ? "ios" : "rien");
    };
    voir();
    window.addEventListener("axso-install", voir);
    return () => window.removeEventListener("axso-install", voir);
  }, []);
  if (etat === "rien") return null;
  const installer = async () => {
    if (etat === "ios") return setAide((a) => !a);
    const i = fenetre().__axsoInstall;
    if (!i) return;
    await i.prompt();
    await i.userChoice.catch(() => null);
    fenetre().__axsoInstall = null; // une invitation ne sert qu'une fois
    setEtat("rien");
  };
  return (
    <>
      <button type="button" className={className} style={style} onClick={installer}><Download size={icone} aria-hidden />{" "}{t("Installer l'application")}</button>
      {aide && <p role="status" style={{ margin: "8px 0 0", fontSize: 13.5, lineHeight: 1.45 }}>{t("Dans Safari : touchez Partager, puis « Sur l'écran d'accueil ».")}</p>}
    </>
  );
}
