// WhatsApp Business : Cloud API officielle de Meta, sinon lien wa.me que le marchand envoie lui-même.
// Les messages des étapes de commande (client, livreur) sont dans lib/notifications-commande.ts.
import { suivreFetch } from "./services-suivi/compteur";

// Envoie via WhatsApp Business Cloud API (Meta)
async function envoyerViaCloudAPI(telephone: string, message: string): Promise<boolean> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return false;

  const numero = telephone.replace(/\D/g, "");
  if (!numero || numero.length < 8) return false;

  try {
    const res = await suivreFetch("whatsapp", () => fetch(
      `https://graph.facebook.com/v21.0/${phoneId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: numero,
          type: "text",
          text: { body: message, preview_url: true },
        }),
      }
    ));
    return res.ok;
  } catch {
    return false;
  }
}

// Point d'envoi unique (le paramètre tenantId est gardé pour les appelants).
async function envoyerMessage(telephone: string, message: string, _tenantId?: string): Promise<boolean> {
  return envoyerViaCloudAPI(telephone, message);
}

/** Message libre envoyé automatiquement (relances, lib/relances.ts) : vrai si parti. */
export const envoyerWhatsApp = (telephone: string, message: string, tenantId: string) => envoyerMessage(telephone, message, tenantId);

// Construit un lien wa.me cliquable pour le marchand (fallback sans API)
export function buildWhatsAppLink(telephone: string, message: string): string | null {
  const numero = telephone.replace(/\D/g, "");
  if (!numero || numero.length < 8) return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(message)}`;
}
