"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Formulaires « Restez à la page / S'inscrire » des designs AXSO (.news-form, .nl-form :
// un champ e-mail + un lien-bouton qui ne faisait que changer de page). Sur la vraie
// vitrine (jamais dans l'aperçu : monté par le layout hors aperçu), sans quitter la page :
//  1. e-mail → code à 6 chiffres envoyé (POST /api/storefront/[slug]/newsletter) ;
//  2. le même champ demande le code (+ « Renvoyer le code » après 60 s, « Modifier l'e-mail ») ;
//  3. code juste → abonné ajouté aux clients du marchand ET espace client ouvert
//     (même jeton que app/(storefront)/[slug]/mon-compte), message de succès à la place du formulaire.
// Les éléments du design sont réutilisés tels quels : son style est gardé.
const EMBED = "[data-axs-embed-html]";
const FORMULAIRE = `${EMBED} :is(.news-form,.nl-form):has(input[type=email])`;
const ATTENTE_S = 60;

type Etat = { email: string; code: boolean; envoi: boolean; minuteur?: ReturnType<typeof setInterval> };
const etats = new WeakMap<HTMLElement, Etat>();

const champ = (f: HTMLElement) => f.querySelector<HTMLInputElement>("input:not([name=site_web])")!;
const bouton = (f: HTMLElement) => f.querySelector<HTMLElement>("a, button")!;

function zoneMessage(f: HTMLElement): HTMLElement {
  let m = f.nextElementSibling as HTMLElement | null;
  if (!m?.hasAttribute("data-axs-nl-msg")) {
    m = document.createElement("div");
    m.setAttribute("data-axs-nl-msg", "");
    m.setAttribute("role", "status");
    m.setAttribute("aria-live", "polite");
    f.after(m);
  }
  return m;
}

function message(f: HTMLElement, texte: string, erreur = false) {
  const m = zoneMessage(f);
  m.querySelector("[data-axs-nl-texte]")?.remove();
  const p = document.createElement("p");
  p.setAttribute("data-axs-nl-texte", "");
  if (erreur) p.setAttribute("data-erreur", "");
  p.textContent = texte;
  m.prepend(p);
}

function preparer(f: HTMLElement) {
  if (etats.has(f)) return;
  etats.set(f, { email: "", code: false, envoi: false });
  f.setAttribute("data-axs-nl", ""); // repère gardé quand le champ e-mail devient le champ du code
  const piege = document.createElement("input"); // honeypot : invisible, rempli par les robots seulement
  Object.assign(piege, { type: "text", name: "site_web", tabIndex: -1, autocomplete: "off" });
  piege.setAttribute("aria-hidden", "true");
  piege.style.cssText = "position:absolute!important;left:-9999px!important;width:1px;height:1px;opacity:0";
  f.prepend(piege);
  const input = champ(f);
  input.required = true;
  input.autocomplete = "email";
  const b = bouton(f);
  if (b.tagName === "A") { b.setAttribute("role", "button"); b.removeAttribute("href"); b.tabIndex = 0; }
}

function passerAuCode(f: HTMLElement, et: Etat) {
  et.code = true;
  const input = champ(f);
  Object.assign(input, { type: "text", value: "", placeholder: "Code reçu par e-mail", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6 });
  input.setAttribute("aria-label", "Code reçu par e-mail");
  bouton(f).textContent = "Valider";
  message(f, `Code envoyé à ${et.email}. Il expire dans 10 minutes.`);
  const m = zoneMessage(f);
  m.querySelector("[data-axs-nl-actions]")?.remove();
  const actions = document.createElement("p");
  actions.setAttribute("data-axs-nl-actions", "");
  actions.innerHTML = `<button type="button" data-axs-nl-renvoyer disabled></button> · <button type="button" data-axs-nl-modifier>Modifier l'e-mail</button>`;
  m.append(actions);
  const renvoyer = actions.querySelector<HTMLButtonElement>("[data-axs-nl-renvoyer]")!;
  let reste = ATTENTE_S;
  const maj = () => { renvoyer.disabled = reste > 0; renvoyer.textContent = reste > 0 ? `Renvoyer le code (${reste} s)` : "Renvoyer le code"; };
  clearInterval(et.minuteur);
  maj();
  et.minuteur = setInterval(() => { reste--; maj(); if (reste <= 0) clearInterval(et.minuteur); }, 1000);
  input.focus();
}

function revenirEmail(f: HTMLElement, et: Etat) {
  clearInterval(et.minuteur);
  et.code = false;
  const input = champ(f);
  Object.assign(input, { type: "email", value: et.email, placeholder: input.dataset.axsNlPlaceholder ?? "Votre adresse e-mail", inputMode: "email", autocomplete: "email", maxLength: 254 });
  input.setAttribute("aria-label", "Adresse e-mail");
  bouton(f).textContent = bouton(f).dataset.axsNlLibelle ?? "S'inscrire";
  zoneMessage(f).replaceChildren();
  input.focus();
}

async function envoyer(f: HTMLElement, slug: string, renvoi = false) {
  const et = etats.get(f)!;
  if (et.envoi) return;
  const input = champ(f), b = bouton(f);
  input.dataset.axsNlPlaceholder ??= input.placeholder;
  b.dataset.axsNlLibelle ??= b.textContent ?? "";
  const valeur = input.value.trim();
  const corps: Record<string, string> = { site_web: f.querySelector<HTMLInputElement>("input[name=site_web]")?.value ?? "" };
  if (et.code && !renvoi) {
    if (!/^\d{6}$/.test(valeur)) return message(f, "Entrez le code à 6 chiffres reçu par e-mail.", true);
    Object.assign(corps, { email: et.email, code: valeur });
  } else {
    const email = renvoi ? et.email : valeur.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return message(f, "Entrez une adresse e-mail valide.", true);
    et.email = email;
    corps.email = email;
  }
  et.envoi = true;
  f.setAttribute("aria-busy", "true");
  try {
    const res = await fetch(`/api/storefront/${encodeURIComponent(slug)}/newsletter`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return message(f, data.error || "Inscription impossible, réessayez.", true);
    if (!corps.code) return passerAuCode(f, et);
    clearInterval(et.minuteur);
    if (data.token) localStorage.setItem(`axso_buyer_token_${slug}`, data.token);
    const fini = document.createElement("p");
    fini.setAttribute("data-axs-nl-succes", "");
    fini.innerHTML = `Merci, vous êtes inscrit(e) ! Votre espace client est ouvert : <a href="/${encodeURIComponent(slug)}/mon-compte">Mon compte</a>`;
    zoneMessage(f).remove();
    f.replaceWith(fini);
  } catch {
    message(f, "Connexion impossible, réessayez.", true);
  } finally {
    et.envoi = false;
    f.removeAttribute("aria-busy");
  }
}

export function NewsletterDesign({ slug }: { slug: string }) {
  const chemin = usePathname();
  useEffect(() => { document.querySelectorAll<HTMLElement>(FORMULAIRE).forEach(preparer); }, [chemin]);

  useEffect(() => {
    // Capture : passe avant la navigation du lien-bouton du design.
    const clic = (e: MouseEvent) => {
      const cible = e.target as Element | null;
      const msg = cible?.closest("[data-axs-nl-msg] button");
      if (msg) {
        const f = msg.closest("[data-axs-nl-msg]")!.previousElementSibling as HTMLElement;
        const et = f && etats.get(f);
        if (!et) return;
        if (msg.hasAttribute("data-axs-nl-modifier")) revenirEmail(f, et); else void envoyer(f, slug, true);
        return;
      }
      const f = cible?.closest<HTMLElement>("[data-axs-nl]");
      if (!f || !etats.has(f) || !cible!.closest("a, button") || cible!.closest("input")) return;
      e.preventDefault(); e.stopPropagation();
      void envoyer(f, slug);
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      const f = (e.target as Element | null)?.closest<HTMLElement>("[data-axs-nl]");
      if (!f || !etats.has(f)) return;
      e.preventDefault();
      void envoyer(f, slug);
    };
    document.addEventListener("click", clic, true);
    document.addEventListener("keydown", touche, true);
    return () => { document.removeEventListener("click", clic, true); document.removeEventListener("keydown", touche, true); };
  }, [slug]);

  return <style>{`[data-axs-nl][aria-busy]{opacity:.6;pointer-events:none}`
    + `[data-axs-nl-msg] p,[data-axs-nl-succes]{margin:10px 0 0;font-size:14px;line-height:1.5}[data-axs-nl-msg] p[data-erreur]{color:#d93025;font-weight:600}`
    + `[data-axs-nl-msg] button{background:none;border:0;padding:0;color:inherit;font:inherit;text-decoration:underline;cursor:pointer}[data-axs-nl-msg] button:disabled{opacity:.55;cursor:default;text-decoration:none}`
    + `[data-axs-nl-succes]{font-weight:600}[data-axs-nl-succes] a{color:inherit;text-decoration:underline}`}</style>;
}
