// Lien d'invitation Partenaire /p/{jeton} (généré par l'admin) : mémorise l'invitation (cookie distinct de axso_parrain) puis envoie vers
// l'inscription. Le compte créé ensuite devient Partenaire Axso (lib/parrainage.ts, devenirPartenaire).
import { NextRequest, NextResponse } from "next/server";
import { liensPartenaire } from "@/lib/parrainage";
import { codeValide, COOKIE_PARTENAIRE, DUREE_COOKIE_JOURS } from "@/lib/parrainage-regles";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  const reponse = NextResponse.redirect(new URL("/inscription", process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin), 302);
  if (!codeValide(code)) return reponse;
  const lien = (await liensPartenaire()).find((l) => l.code === code);
  if (lien && !lien.revoque) reponse.cookies.set(COOKIE_PARTENAIRE, code, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: "/", maxAge: DUREE_COOKIE_JOURS * 86400 });
  return reponse;
}
