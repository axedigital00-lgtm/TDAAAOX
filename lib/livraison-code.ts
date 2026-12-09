import { distanceM } from "./logistique/suivi";

// Preuve de remise : règles pures, partagées par lib/cycle-livraison.ts, les écrans de course et les tests.
// Règle du fondateur : personne ne passe une commande à « livrée » sans le code du client (ou son QR).
// Seule porte de sortie : après MAX_ESSAIS_CODE codes faux, le marchand, depuis l'interface, avec un motif.

export const MAX_ESSAIS_CODE = 5;
export const MOTIF_MIN = 5;
// Seuils de proximité du livreur avec le client (mètres).
export const SEUIL_PROCHE_M = 500;
export const SEUIL_ARRIVE_M = 80;

// Contenu du QR montré par le client : préfixé pour qu'un autre QR scanné par erreur ne soit jamais lu comme un code.
const QR = /^AXSO-LIV:([^:\s]+):(\d{4})$/;
export const contenuQrCode = (numero: string, code: string) => `AXSO-LIV:${numero}:${code}`;
/** Le code lu dans un QR de remise, ou null (autre QR, autre commande). */
export function lireQrCode(texte: string, numero?: string | null): string | null {
  const m = QR.exec(texte.trim());
  if (!m || (numero && m[1] !== numero)) return null;
  return m[2];
}

export type ActeurCode = "livreur" | "marchand_interface" | "marchand_axia";
export type RefusCode = { issue: "refuse"; status: number; code: string; error: string };
export type DecisionCode = { issue: "accepte"; force: boolean } | { issue: "incorrect" } | RefusCode;

const BLOQUE_LIVREUR: RefusCode = { issue: "refuse", status: 423, code: "code_bloque", error: "Trop de codes incorrects : demandez à la boutique de confirmer la livraison" };
const BLOQUE_MARCHAND: RefusCode = { issue: "refuse", status: 423, code: "code_bloque", error: "Trop de codes incorrects : pour confirmer la livraison toi-même, indique le motif (vérification faite avec le client)." };
const BLOQUE_AXIA: RefusCode = { issue: "refuse", status: 423, code: "code_bloque", error: "Trop de codes incorrects : seul le marchand peut confirmer cette livraison, depuis la fiche commande, en indiquant un motif." };

/** Peut-on passer à « livrée » ? « incorrect » : l'appelant compte l'essai puis appelle refusApresEssai. */
export function deciderCodeLivraison(p: { attendu: string | null; essais: number; code?: string | null; motif?: string | null; acteur: ActeurCode }): DecisionCode {
  if (!p.attendu) return { issue: "accepte", force: false }; // commande partie avant le code de remise
  if (p.essais >= MAX_ESSAIS_CODE) {
    if (p.acteur !== "marchand_interface") return p.acteur === "livreur" ? BLOQUE_LIVREUR : BLOQUE_AXIA;
    return (p.motif?.trim().length ?? 0) >= MOTIF_MIN ? { issue: "accepte", force: true } : BLOQUE_MARCHAND;
  }
  const code = String(p.code ?? "").trim();
  if (!code) return {
    issue: "refuse", status: 400, code: "code_requis",
    error: p.acteur === "marchand_axia"
      ? "Le code de livraison du client est obligatoire pour marquer « livrée » : il se saisit (ou se scanne) sur l'écran de course ou la fiche commande, jamais par Stella."
      : "Code de livraison requis : demandez au client son code à 4 chiffres ou scannez son QR.",
  };
  return code === p.attendu ? { issue: "accepte", force: false } : { issue: "incorrect" };
}

export function refusApresEssai(essais: number, acteur: ActeurCode): RefusCode {
  const restants = Math.max(0, MAX_ESSAIS_CODE - essais);
  if (restants) return { issue: "refuse", status: 400, code: "code_incorrect", error: `Code incorrect — ${restants} essai(s) restant(s)` };
  return acteur === "livreur" ? BLOQUE_LIVREUR : acteur === "marchand_axia" ? BLOQUE_AXIA : BLOQUE_MARCHAND;
}

/** Étape de proximité à annoncer (une seule fois chacune) pour une distance au client. */
export function etapeProximite(distanceM: number, deja: { proche?: boolean; arrive?: boolean }): "livreur_proche" | "livreur_arrive" | null {
  if (distanceM <= SEUIL_ARRIVE_M && !deja.arrive) return "livreur_arrive";
  if (distanceM <= SEUIL_PROCHE_M && !deja.proche && !deja.arrive) return "livreur_proche";
  return null;
}

export type PositionLivreur = { lat: number; lng: number; updatedAt: string; proche?: boolean; arrive?: boolean };

/** Nouvelle position à enregistrer (drapeaux proche/arrivé conservés) et l'étape à annoncer, s'il y en a une. */
export function suivrePosition(precedente: unknown, pos: { lat: number; lng: number }, client: { lat: number | null; lng: number | null }, maintenant: Date) {
  const prec = (precedente && typeof precedente === "object" ? precedente : {}) as Partial<PositionLivreur>;
  const deja = { proche: !!prec.proche, arrive: !!prec.arrive };
  const etape = client.lat != null && client.lng != null ? etapeProximite(distanceM(pos, { lat: client.lat, lng: client.lng }), deja) : null;
  const position: PositionLivreur = {
    lat: pos.lat, lng: pos.lng, updatedAt: maintenant.toISOString(),
    ...(deja.proche || etape ? { proche: true } : {}),
    ...(deja.arrive || etape === "livreur_arrive" ? { arrive: true } : {}),
  };
  return { position, etape };
}
