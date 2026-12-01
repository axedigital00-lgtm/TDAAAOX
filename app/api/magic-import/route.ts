// Magic Import — génération catalogue IA + import en masse
import { NextResponse, after } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hasGemini, hasDeepSeek, completionAuto } from "@/lib/llm-client";
import { demanderImagesProduits, traiterVisuels } from "@/lib/visuels-ia/service";
import { slugify } from "@/lib/utils";
import { z } from "zod";

const schemaGen = z.object({
  description: z.string().min(5).max(600),
  nombreProduits: z.number().min(3).max(20).default(8),
});

function buildPrompt(description: string, nb: number, pays: string, devise: string) {
  return `Tu es un expert e-commerce. Génère exactement ${nb} fiches produits premium pour cette boutique : "${description}".

RÉPONDS UNIQUEMENT avec un tableau JSON valide. Zéro texte avant ou après. Commence par [ et termine par ].

Format strict :
[
  {
    "nom": "Nom précis du produit",
    "description": "Description vendeuse et convaincante en français (80-120 mots). Inclure les bénéfices, la qualité et l'usage.",
    "prix": 0,
    "prixCompare": 0,
    "categorie": "Catégorie précise du produit",
    "tags": ["tag1", "tag2", "tag3", "tag4"],
    "imagePrompt": "Ultra-detailed product photography prompt in English: describe the product on white background, studio lighting, 8K, photorealistic, specific colors and materials",
    "stock": 0
  }
]

Règles strictes :
- Pays cible : ${pays}, devise : ${devise}
- Prix réalistes pour le marché local (pas trop élevés ni trop bas)
- prixCompare : 0 (pas de faux prix barré : le marchand le saisira s'il a une vraie promotion)
- stock : 0 (n'invente jamais de stock : le marchand saisira son stock réel)
- imagePrompt EN ANGLAIS, ultra-détaillé pour Flux.1-dev
- Descriptions percutantes en français, orientées vente
- Produits variés et complémentaires (éviter doublons)
- tags : mots-clés SEO pertinents en minuscules`;
}

// POST — générer catalogue IA
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
    const tenantId = (session.user as any)?.tenantId;
    if (!tenantId) return NextResponse.json({ message: "Boutique introuvable" }, { status: 404 });

    const body = schemaGen.parse(await request.json());
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { pays: true, devise: true },
    });

    const pays = tenant?.pays || "SN";
    const devise = tenant?.devise || "XOF";

    if (!hasGemini() && !hasDeepSeek()) {
      return NextResponse.json({ message: "Aucune clé IA configurée (GEMINI_API_KEY ou NVIDIA_API_KEY)." }, { status: 503 });
    }

    const result = await completionAuto(
      [{ role: "user", content: buildPrompt(body.description, body.nombreProduits, pays, devise) }],
      6000
    );

    const jsonMatch = result.text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return NextResponse.json({ message: "L'IA n'a pas retourné de catalogue JSON valide" }, { status: 500 });
    }

    let produits: any[] = JSON.parse(jsonMatch[0]);

    // Les photos sont créées après l'import, en arrière-plan (lib/visuels-ia) : l'analyse répond vite.
    produits = produits.map((p, i) => ({ ...p, imageUrl: "", slug: slugify(p.nom) + "-" + Date.now().toString(36) + i, devise }));

    return NextResponse.json({ produits, total: produits.length });
  } catch (err: any) {
    console.error("[MAGIC-IMPORT/POST]", err);
    if (err instanceof z.ZodError) return NextResponse.json({ message: "Format invalide" }, { status: 400 });
    return NextResponse.json({ message: err.message || "Erreur génération" }, { status: 500 });
  }
}

// PUT — import en masse des produits sélectionnés
export async function PUT(request: Request) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
    const tenantId = (session.user as any)?.tenantId;
    if (!tenantId) return NextResponse.json({ message: "Boutique introuvable" }, { status: 404 });

    const { produits } = await request.json();
    if (!Array.isArray(produits) || produits.length === 0) {
      return NextResponse.json({ message: "Aucun produit sélectionné" }, { status: 400 });
    }

    let created = 0;
    const errors: string[] = [];
    const sansPhoto: { id: string; nom: string; categorie: string | null }[] = [];

    for (const p of produits) {
      try {
        const slug = p.slug || `${slugify(p.nom)}-${Date.now().toString(36)}`;
        const cree = await prisma.produit.create({
          data: {
            tenantId,
            nom: String(p.nom || "Produit"),
            slug,
            description: String(p.description || ""),
            prix: Number(p.prix) || 0,
            prixCompare: p.prixCompare && Number(p.prixCompare) > Number(p.prix) ? Number(p.prixCompare) : null,
            // Stock strict : celui fourni, sinon 0 (invendable tant que le marchand ne le saisit pas).
            stock: Math.max(0, Math.floor(Number(p.stock) || 0)),
            categorie: String(p.categorie || "Général"),
            tags: Array.isArray(p.tags) ? p.tags : [],
            images: p.imageUrl ? [String(p.imageUrl)] : [],
            actif: true,
          },
        });
        if (!cree.images.length) sansPhoto.push({ id: cree.id, nom: cree.nom, categorie: cree.categorie });
        created++;
      } catch (e: any) {
        errors.push(p.nom || "inconnu");
      }
    }

    if (sansPhoto.length) after(async () => {
      try { await demanderImagesProduits(tenantId, sansPhoto); await traiterVisuels({ tenantId, dureeMs: 40_000 }); }
      catch (e) { console.warn("[MAGIC-IMPORT] images:", e instanceof Error ? e.message : e); }
    });
    return NextResponse.json({
      created,
      errors: errors.length,
      message: `${created} produit${created > 1 ? "s" : ""} importé${created > 1 ? "s" : ""} avec succès`
        + (produits.some((p: any) => !(Number(p.stock) > 0)) ? " — les produits sans stock sont à 0 et invendables : renseigne ton stock réel." : ""),
    });
  } catch (err: any) {
    console.error("[MAGIC-IMPORT/PUT]", err);
    return NextResponse.json({ message: err.message || "Erreur import" }, { status: 500 });
  }
}
