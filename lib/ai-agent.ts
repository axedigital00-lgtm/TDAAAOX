import { completionAuto } from "./llm-client";
import { detecterCategorie, selectionnerGabaritLibrairie } from "./axso-design-manifest";
import { lireFiche, type Fiche } from "./visuels-ia/regles";
import { slugify } from "./utils";

export interface PlanProduit {
  nom: string;
  description: string;
  prix: number;
  stock: number;
  categorie: string;
  type?: "physique" | "digital";
}

export interface PlanLivraison {
  locale: number;
  nationale: number;
  gratuite: number;
}

export interface PlanSection {
  type: "features" | "gallery" | "cta-band" | "stats" | "richtext";
  label: string;
  config: Record<string, any>;
}

export interface PlanBoutique {
  nomBoutique: string;
  slug: string;
  categorie: string;
  pays: string;
  devise: string;
  // Fichier de la bibliothèque AXSO Design (ex: "aube-site") choisi
  // automatiquement d'après `categorie` — voir selectionnerGabaritLibrairie.
  // Ce n'est plus l'IA qui choisit un thème parmi un enum figé : le champ
  // est calculé après coup dans analyserBusinessEtCreerPlan (ci-dessous).
  themeId: string;
  description: string;
  produits: PlanProduit[];
  livraison: PlanLivraison;
  sections?: PlanSection[];
  // Ce que vend la boutique, pour ses images et ses textes (lib/visuels-ia).
  contexte?: Fiche;
}

export { PAYS_DEVISES, PAYS_AFRICAINS, PAYS_OPTIONS, deviseDuPays } from "./devise-convert";
import { PAYS_DEVISES } from "./devise-convert";

const PROMPT_ANALYSTE = `Tu es Stella, l'agent IA d'Axso — la plateforme e-commerce africaine propulsée par l'IA.
Tu aides les entrepreneurs d'Afrique et de la diaspora à lancer leur boutique en ligne.
Analyse la description du business et génère un plan de boutique complet en JSON.

Règles strictes :
- pays : code ISO 2 lettres (ex: SN, FR, US, MA, NG, DE, BR, AE, etc.) — détecte le pays depuis la description
- devise : adapte à la devise locale du pays (EUR pour France, USD pour USA, XOF pour Sénégal, GBP pour UK, etc.)
- slug : lettres minuscules, chiffres, tirets seulement (ex: mode-aminata, tech-paris, shop-dubai)
- Propose 3 à 5 produits représentatifs avec des prix réalistes en devise locale
- Si la boutique vend des produits digitaux (ebooks, formations, templates, musique, logiciels, NFT, etc.), mets "type": "digital" sur chaque produit
- Pour les produits physiques, omets le champ type (il sera "physique" par défaut)
- stock : 0, sauf si la description donne une quantité réelle — n'invente jamais de stock (le marchand le saisira)
- Prix livraison locale adaptés au pays et au contexte (0 si digital)
- Crée entre 2 et 4 sections pertinentes pour la boutique
- Pour les sections "gallery", génère 3 descriptions d'images précises en anglais (tu ne mets que le texte descriptif, l'image sera générée automatiquement)
- contexte : guide les images de la boutique. Pars UNIQUEMENT de ce que le marchand dit vendre, jamais d'un autre métier. Champs d'images en anglais, concrets et visuels (forme, matière, couleur, lieu) : pour un objet rare ou local, décris-le au lieu de seulement le nommer. Si la description est vague, reste neutre. Ni marque, ni texte écrit, ni promesse.
- contexte.univers : 3 ou 4 rayons réellement différents, titre de 14 caractères au plus (1 ou 2 mots simples)
- contexte.produits : une clé par produit proposé (nom exact), valeur = description visuelle en anglais
- Réponds UNIQUEMENT avec le JSON, aucun texte avant ou après

Format JSON attendu :
{
  "nomBoutique": "...",
  "slug": "...",
  "categorie": "...",
  "pays": "...",
  "devise": "...",
  "description": "...",
  "messageIA": "Message chaleureux expliquant le plan en 2-3 phrases avec des emojis",
  "produits": [
    { "nom": "...", "description": "...", "prix": 0, "stock": 0, "categorie": "...", "type": "physique" }
  ],
  "livraison": { "locale": 0, "nationale": 0, "gratuite": 0 },
  "contexte": {
    "activite": "ce que vend la boutique, en français, une phrase",
    "activiteEn": "what the shop sells, in English",
    "ambiance": "mood in English",
    "aEviter": "unrelated things that must never appear, in English",
    "banniere": "wide hero scene in English",
    "apropos": "scene telling the craft or daily life of this business, in English",
    "univers": [{ "titre": "nom de rayon court en français", "description": "image in English" }],
    "galerie": ["image 1 in English", "image 2", "image 3"],
    "produits": { "<nom exact du produit>": "visual description in English" }
  },
  "sections": [
    {
      "type": "features",
      "label": "Nos avantages",
      "config": {
        "titre": "Pourquoi nous choisir ?",
        "items": [
          { "icone": "🚀", "titre": "Livraison rapide", "description": "..." },
          { "icone": "✨", "titre": "Qualité garantie", "description": "..." },
          { "icone": "🔒", "titre": "Paiement sécurisé", "description": "..." }
        ]
      }
    },
    {
      "type": "gallery",
      "label": "Galerie",
      "config": {
        "titre": "Notre univers",
        "imagePrompts": ["detailed description of image 1 in english", "detailed description of image 2 in english", "detailed description of image 3 in english"]
      }
    }
  ]
}`;

// Tente d'extraire et parser le JSON du texte retourné par le modèle
function extraireJSON(texte: string): any {
  const json = texte.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("L'IA n'a pas retourné de plan JSON valide");
  return JSON.parse(json);
}

export async function analyserBusinessEtCreerPlan(
  description: string
): Promise<PlanBoutique & { messageIA: string }> {

  const messages = [
    { role: "system" as const, content: PROMPT_ANALYSTE },
    { role: "user" as const, content: description },
  ];

  // Essaie jusqu'à 2 fois avec la chaîne de fallback automatique
  let texte = "";
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await completionAuto(messages, 4000, true);
      texte = result.text;
      // Vérifie que la réponse contient bien du JSON avant d'accepter
      if (texte.includes("{")) break;
    } catch (e: any) {
      lastError = e;
    }
  }

  let plan: any = null;
  try { plan = extraireJSON(texte); } catch { /* réponse absente ou illisible */ }
  // Aucun modèle ne répond : la boutique est créée sans IA, l'inscription n'est jamais bloquée.
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    console.warn("[inscription] plan sans IA :", lastError?.message?.slice(0, 120) ?? "réponse illisible");
    plan = planSansIA(description);
  }
  plan = completerPlan(plan, description);

  // Corriger la devise selon le pays (carte mondiale)
  if (plan.pays && PAYS_DEVISES[plan.pays]) {
    plan.devise = PAYS_DEVISES[plan.pays];
  }

  // Design de la bibliothèque AXSO Design le plus proche de la catégorie —
  // déterministe, aucun appel IA supplémentaire (voir Templates/*.html).
  plan.themeId = selectionnerGabaritLibrairie(plan.categorie || "").fichier;

  // Aucune image générée ici : l'analyse doit répondre vite pendant l'inscription.
  // Les visuels des produits sont générés après la création de la boutique
  // (app/api/ai/onboarding, phase « executer », en arrière-plan).
  if (Array.isArray(plan.sections)) {
    plan.sections = plan.sections.map((section: any) =>
      section.type === "gallery" && Array.isArray(section.config?.imagePrompts)
        ? { ...section, config: { ...section.config, images: [], imagePrompts: undefined } }
        : section);
  }

  return plan;
}

/** Plan créé sans modèle : catégorie par mots-clés, texte du marchand, aucun produit ni prix inventé. */
export function planSansIA(description: string): PlanBoutique & { messageIA: string } {
  const vente = description.split('. Nom de boutique choisi')[0].trim().slice(0, 300);
  const nom = description.match(/Nom de boutique choisi par le marchand: "([^"]+)"/)?.[1]?.trim() || "Ma boutique";
  const pays = description.match(/Pays: [^(]*\(([A-Z]{2})\)/)?.[1] ?? "CM";
  return {
    nomBoutique: nom, slug: slugify(nom) || "boutique", categorie: detecterCategorie(vente), pays, devise: PAYS_DEVISES[pays] ?? "XAF",
    themeId: "", description: vente, produits: [], livraison: { locale: 0, nationale: 0, gratuite: 0 }, sections: [],
    messageIA: "Ta boutique est prête à être créée. Ajoute ensuite tes produits, leurs photos et leurs prix.",
  };
}

/** Réponse de l'IA incomplète ou mal typée : chaque champ exigé ensuite par la création est rempli. */
export function completerPlan(p: any, description: string): PlanBoutique & { messageIA: string } {
  const base = planSansIA(description);
  const texte = (v: unknown, repli: string) => (typeof v === "string" && v.trim() ? v.trim() : repli);
  const montant = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  return {
    ...p,
    nomBoutique: texte(p.nomBoutique, base.nomBoutique), slug: texte(p.slug, base.slug), categorie: texte(p.categorie, base.categorie),
    pays: /^[A-Z]{2}$/.test(p.pays ?? "") ? p.pays : base.pays, devise: texte(p.devise, base.devise),
    description: texte(p.description, base.description), messageIA: texte(p.messageIA, base.messageIA), themeId: "",
    produits: (Array.isArray(p.produits) ? p.produits : []).filter((x: any) => typeof x?.nom === "string" && x.nom.trim()).slice(0, 5).map((x: any) => ({
      nom: x.nom.trim().slice(0, 120), description: texte(x.description, ""), prix: montant(x.prix), stock: 0, categorie: texte(x.categorie, texte(p.categorie, base.categorie)), ...(x.type === "digital" && { type: "digital" as const }),
    })),
    livraison: { locale: montant(p.livraison?.locale), nationale: montant(p.livraison?.nationale), gratuite: montant(p.livraison?.gratuite) },
    sections: (Array.isArray(p.sections) ? p.sections : []).filter((s: any) => typeof s?.type === "string" && typeof s?.label === "string" && s.config && typeof s.config === "object"),
    contexte: lireFiche(p.contexte),
  };
}

// Outils pour le copilote dashboard (tool use — moteur Gemini)
interface CopiloteTool {
  name: string;
  description: string;
  input_schema: Record<string, any>;
}

export const OUTILS_COPILOTE: CopiloteTool[] = [
  {
    name: "ajouter_produit",
    description: "Ajoute un nouveau produit à la boutique du marchand",
    input_schema: {
      type: "object" as const,
      properties: {
        nom: { type: "string", description: "Nom du produit" },
        description: { type: "string", description: "Description du produit" },
        prix: { type: "number", description: "Prix en devise locale" },
        stock: { type: "number", description: "Quantité en stock" },
        categorie: { type: "string", description: "Catégorie du produit" },
      },
      required: ["nom", "prix", "categorie"],
    },
  },
  {
    name: "creer_code_promo",
    description: "Crée un code promo pour la boutique",
    input_schema: {
      type: "object" as const,
      properties: {
        code: { type: "string", description: "Code promo (ex: PROMO20)" },
        type: { type: "string", enum: ["pourcentage", "montant_fixe"], description: "Type de réduction" },
        valeur: { type: "number", description: "Valeur de la réduction" },
        minCommande: { type: "number", description: "Montant minimum de commande" },
      },
      required: ["code", "type", "valeur"],
    },
  },
  {
    name: "modifier_theme",
    description: "Change le design visuel de la boutique — provisionne un nouveau design de la bibliothèque AXSO Design adapté à une catégorie/ambiance, avec les vrais produits du marchand déjà branchés",
    input_schema: {
      type: "object" as const,
      properties: {
        categorie: {
          type: "string",
          description: "Catégorie/ambiance recherchée (ex: 'bijoux', 'mode', 'tech', 'beauté') — sert à choisir le design le plus proche dans la bibliothèque",
        },
      },
      required: ["categorie"],
    },
  },
  {
    name: "lire_statistiques",
    description: "Lit les statistiques de ventes et commandes récentes",
    input_schema: {
      type: "object" as const,
      properties: {
        periode: { type: "string", enum: ["7j", "30j", "90j"], description: "Période d'analyse" },
      },
      required: ["periode"],
    },
  },
];
