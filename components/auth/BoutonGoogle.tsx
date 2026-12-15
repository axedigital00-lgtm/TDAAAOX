"use client";
// « Continuer avec Google » : affiché seulement si le fournisseur Google est configuré
// (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET), d'après la liste native de NextAuth.
import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { useT } from "@/components/I18nProvider";

export function BoutonGoogle({ retour, texte = "Continuer avec Google", className = "", style }: { retour: string; texte?: string; className?: string; style?: React.CSSProperties }) {
  const t = useT();
  const [actif, setActif] = useState(false);
  useEffect(() => {
    fetch("/api/auth/providers").then((r) => r.json()).then((p) => setActif(!!p?.google)).catch(() => {});
  }, []);
  if (!actif) return null;
  return (
    <button type="button" onClick={() => signIn("google", { redirectTo: retour })} className={className}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, width: "100%", height: 52, borderRadius: 999, border: "1px solid #DADCE0", background: "#fff", color: "#1F1F1F", fontWeight: 600, fontSize: 15, cursor: "pointer", ...style }}>
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.7 17.8 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z" />
        <path fill="#FBBC05" d="M10.6 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.6l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l8-6.1z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.2-13.4-9.9l-8 6.1C6.6 42.6 14.6 48 24 48z" />
      </svg>
      {t(texte)}
    </button>
  );
}
