"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserCheck, ChevronDown, Bike, Car, User, Check, Building2, Store } from "lucide-react";
import { useT } from "@/components/I18nProvider";
import { livreurCouvre } from "@/lib/livraison-reglages";

// type : "boutique" (mes livreurs) ou "independant" (inscrit sur la plateforme, validé par AXSO).
type Livreur = { id: string; nom: string; vehicule: string; zone: string | null; disponible?: boolean; coursesEnCours?: number; type?: "boutique" | "independant" };
// Agence de livraison vérifiée : la course lui est confiée, elle choisit le livreur parmi les siens.
type Agence = { id: string; nom: string; zones?: string | null };

interface Props {
  commandeId: string;
  livreurActuelId: string | null;
  livreurActuelNom?: string;
  livreurs: Livreur[];
  agences?: Agence[];
  agenceActuelle?: { id: string; nom: string } | null;
  statut?: string;
  villeCommande?: string | null; // « Akwa, Douala » : les livreurs de la zone passent en tête
}

const VEHICULE_ICON: Record<string, any> = {
  moto: Bike, voiture: Car, velo: Bike, a_pied: User,
};

export function AssignerLivreur({ commandeId, livreurActuelId, livreurActuelNom, livreurs: tous, agences = [], agenceActuelle = null, statut, villeCommande }: Props) {
  const livreurs = [...tous].sort((a, b) => Number(livreurCouvre(b.zone, villeCommande)) - Number(livreurCouvre(a.zone, villeCommande)));
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [recherche, setRecherche] = useState("");
  const [loading, setLoading] = useState(false);
  const [livreurId, setLivreurId] = useState(livreurActuelId);
  const [livreurNom, setLivreurNom] = useState(livreurActuelNom);
  const [agence, setAgence] = useState(agenceActuelle);
  // Messages WhatsApp que l'envoi automatique n'a pas pu faire partir (boutique sans WhatsApp connecté)
  const [aEnvoyer, setAEnvoyer] = useState<{ livreur: string | null; client: string | null }>({ livreur: null, client: null });

  // Pas d'assignation possible si déjà livré ou annulé
  if (statut && ["livree", "annulee"].includes(statut)) {
    return livreurNom ? (
      <span className="text-green-400 text-xs flex items-center gap-1">
        <UserCheck size={11} /> {t(livreurNom)}
      </span>
    ) : <span className="text-gray-600 text-xs">—</span>;
  }

  async function envoyer(corps: { livreurId: string | null } | { agenceId: string }) {
    setLoading(true);
    setOpen(false);
    try {
      const res = await fetch(`/api/commandes/${commandeId}/assigner`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      // La carte « Livreur » de la page est rendue côté serveur : sans ça elle reste sur l'ancien livreur.
      router.refresh();
      return data;
    } catch (err: any) {
      toast.error(t(err?.message) || t("Erreur lors de l'assignation"));
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function assigner(id: string | null, nom?: string) {
    const data = await envoyer({ livreurId: id });
    if (!data) return;
    setLivreurId(id);
    setLivreurNom(nom);
    setAgence(null);
    setAEnvoyer({ livreur: data.whatsappLivreurUrl ?? null, client: data.whatsappClientUrl ?? null });
    toast.success(id ? t("Assigné à {0}", nom) : t("Vous livrez vous-même cette commande"));
  }

  async function confier(a: Agence) {
    if (!(await envoyer({ agenceId: a.id }))) return;
    setAgence({ id: a.id, nom: a.nom });
    setLivreurId(null);
    setLivreurNom(undefined);
    setAEnvoyer({ livreur: null, client: null });
    toast.success(t("Course confiée à {0} : l'agence choisit le livreur", a.nom));
  }

  const filtre = (texte: string) => !recherche || texte.toLowerCase().includes(recherche.toLowerCase());
  const visibles = livreurs.filter((l) => filtre(`${l.nom} ${l.zone ?? ""}`));
  const miens = visibles.filter((l) => l.type !== "independant");
  const independants = visibles.filter((l) => l.type === "independant");
  const agencesVisibles = agences.filter((a) => filtre(`${a.nom} ${a.zones ?? ""}`));
  const moiMeme = !livreurId && !agence;

  const titreSection = (texte: string) => (
    <p className="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{t(texte)}</p>
  );
  const ligneLivreur = (l: Livreur) => (
    <button
      key={l.id}
      onClick={() => assigner(l.id, l.nom)}
      className={`w-full px-3 py-3 text-left hover:bg-gray-50 transition-colors ${l.id === livreurId ? "bg-amber-50" : ""}`}
    >
      <p className="text-gray-800 text-sm font-medium flex items-center gap-1.5">
        {(() => { const V = VEHICULE_ICON[l.vehicule] ?? User; return <V size={12} className="flex-shrink-0" />; })()}
        {t(l.nom)}
        {l.disponible !== undefined && (
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${l.disponible ? "bg-green-400" : "bg-gray-500"}`} />
        )}
        {livreurCouvre(l.zone, villeCommande) && <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-[#FFF7ED] text-[#D4911A]">{t("Même zone")}</span>}
        {l.id === livreurId && <Check size={10} className="ml-auto text-[#F5A623]" />}
      </p>
      {(l.zone || l.coursesEnCours !== undefined) && (
        <p className="text-gray-500 text-xs mt-0.5 ml-5">
          {l.zone && t(l.zone)}
          {l.zone && l.coursesEnCours !== undefined && " · "}
          {l.coursesEnCours !== undefined && (
            <span className={l.coursesEnCours >= 3 ? "text-red-500 font-semibold" : ""}>
              {l.coursesEnCours === 0 ? t("Libre") : t("{0} course(s) en cours", l.coursesEnCours)}
            </span>
          )}
        </p>
      )}
    </button>
  );

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        disabled={loading}
        className="flex items-center gap-1.5 text-xs border border-gray-200 text-gray-600 hover:border-[#F5A623]/40 hover:text-gray-900 px-2.5 py-1.5 rounded-lg transition-all max-w-[240px]"
      >
        {livreurId ? (
          <>
            <UserCheck size={11} className="text-green-400 flex-shrink-0" />
            <span className="truncate">{t(livreurNom)}</span>
          </>
        ) : agence ? (
          <>
            <Building2 size={11} className="text-[#D4911A] flex-shrink-0" />
            <span className="truncate">{t("{0} · livreur à choisir par l'agence", agence.nom)}</span>
          </>
        ) : (
          <span className="text-gray-500">{t("Je livre moi-même · changer")}</span>
        )}
        <ChevronDown size={10} className="flex-shrink-0 ml-auto" />
      </button>

      {(aEnvoyer.livreur || aEnvoyer.client) && (
        <div className="mt-1.5 flex flex-col gap-1">
          {aEnvoyer.livreur && <a href={aEnvoyer.livreur} target="_blank" rel="noopener noreferrer" className="text-[10px] text-green-600 underline">{t("Prévenir le livreur sur WhatsApp")}</a>}
          {aEnvoyer.client && <a href={aEnvoyer.client} target="_blank" rel="noopener noreferrer" className="text-[10px] text-green-600 underline">{t("Prévenir le client sur WhatsApp")}</a>}
        </div>
      )}

      {open && (
        <div className="absolute left-0 top-full mt-1 w-[min(22rem,calc(100vw-2rem))] max-h-[min(28rem,70vh)] overflow-y-auto bg-white border border-gray-100 rounded-xl shadow-xl z-50">
          {tous.length + agences.length > 8 && (
            <input
              autoFocus value={recherche} onChange={(e) => setRecherche(e.target.value)}
              placeholder={t("Rechercher un livreur ou une agence")} aria-label={t("Rechercher un livreur ou une agence")}
              className="sticky top-0 w-full px-3 py-2.5 text-sm border-b border-gray-100 bg-white outline-none"
            />
          )}

          {titreSection("Moi-même")}
          <button
            onClick={() => (moiMeme ? setOpen(false) : assigner(null))}
            className={`w-full px-3 py-3 text-left hover:bg-gray-50 transition-colors text-sm font-medium text-gray-800 flex items-center gap-1.5 ${moiMeme ? "bg-amber-50" : ""}`}
          >
            <Store size={12} className="flex-shrink-0" />{t("Je livre moi-même")}
            {moiMeme && <Check size={10} className="ml-auto text-[#F5A623]" />}
          </button>

          {titreSection("Mes livreurs")}
          {miens.length ? miens.map(ligneLivreur) : <p className="px-3 pb-2 text-xs text-gray-500">{t("Aucun livreur dans votre équipe")}</p>}

          {titreSection("Indépendants")}
          {independants.length ? independants.map(ligneLivreur) : <p className="px-3 pb-2 text-xs text-gray-500">{t("Aucun livreur indépendant disponible")}</p>}

          {titreSection("Agences")}
          {agencesVisibles.length ? agencesVisibles.map((a) => (
            <button
              key={a.id}
              onClick={() => (agence?.id === a.id ? setOpen(false) : confier(a))}
              className={`w-full px-3 py-3 text-left hover:bg-gray-50 transition-colors ${agence?.id === a.id ? "bg-amber-50" : ""}`}
            >
              <p className="text-gray-800 text-sm font-medium flex items-center gap-1.5">
                <Building2 size={12} className="flex-shrink-0" />{a.nom}
                {agence?.id === a.id && <Check size={10} className="ml-auto text-[#F5A623]" />}
              </p>
              <p className="text-gray-500 text-xs mt-0.5 ml-5">{a.zones ? `${a.zones} · ` : ""}{t("L'agence choisit le livreur")}</p>
            </button>
          )) : <p className="px-3 pb-3 text-xs text-gray-500">{t("Aucune agence vérifiée pour l'instant")}</p>}
        </div>
      )}
    </div>
  );
}
