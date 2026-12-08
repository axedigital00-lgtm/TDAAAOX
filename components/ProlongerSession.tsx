"use client";
// Session glissante : à chaque retour sur un espace connecté, /api/auth/session
// signe à nouveau le jeton et repousse son échéance de 7 jours (session.maxAge, lib/auth.ts).
// Sans visite pendant 7 jours, le cookie expire : il faut se reconnecter.
import { useEffect } from "react";

const CLE = "axso:session-prolongee";
const INTERVALLE = 60 * 60 * 1000; // au plus une fois par heure

export function ProlongerSession() {
  useEffect(() => {
    try { if (Date.now() - Number(localStorage.getItem(CLE) || 0) < INTERVALLE) return; } catch { /* stockage indisponible */ }
    fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
      .then(() => { try { localStorage.setItem(CLE, String(Date.now())); } catch { /* idem */ } })
      .catch(() => {});
  }, []);
  return null;
}
