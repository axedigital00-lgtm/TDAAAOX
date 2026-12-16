"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useT } from "@/components/I18nProvider";

interface Props {
  slug: string;
  placeholder: string;
  cta: string;
  inputStyle: React.CSSProperties;
  buttonStyle: React.CSSProperties;
}

export function NewsletterForm({ slug, placeholder, cta, inputStyle, buttonStyle }: Props) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [siteWeb, setSiteWeb] = useState(""); // honeypot
  const [envoi, setEnvoi] = useState(false);
  const [code, setCode] = useState<string | null>(null); // étape 2 : code reçu par e-mail

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    try {
      const res = await fetch(`/api/storefront/${slug}/newsletter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, site_web: siteWeb, ...(code !== null ? { code } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Inscription impossible");
      // E-mail confirmé par code (app/api/storefront/[slug]/newsletter) : inscrit et connecté à « Mon compte ».
      if (code === null) { setCode(""); toast.success(t("Code envoyé par e-mail")); return; }
      if (data.token) localStorage.setItem(`axso_buyer_token_${slug}`, data.token);
      toast.success(t("Merci, vous êtes inscrit !"));
      setEmail(""); setCode(null);
    } catch (err: any) {
      toast.error(t(err.message));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form onSubmit={envoyer} className="flex flex-col sm:flex-row gap-3 justify-center">
      <input type="text" name="site_web" value={siteWeb} onChange={(e) => setSiteWeb(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {code === null
        ? <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={placeholder} autoComplete="email"
            className="flex-1 px-5 py-3.5 text-base sm:text-sm border focus:outline-none max-w-sm" style={inputStyle} />
        : <input type="text" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("Code reçu par e-mail")} autoComplete="one-time-code"
            className="flex-1 px-5 py-3.5 text-base sm:text-sm border focus:outline-none max-w-sm" style={inputStyle} />}
      <button type="submit" disabled={envoi} className="px-7 py-3.5 text-sm font-semibold transition-all hover:opacity-90 disabled:opacity-50" style={buttonStyle}>
        {code === null ? cta : t("Valider")}
      </button>
    </form>
  );
}
