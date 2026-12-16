import { NextRequest, NextResponse, after } from "next/server";
import { auth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { MANIFESTE_LIBRAIRIE, appliquerDesign } from "@/lib/axso-design-library";
import { traiterVisuels } from "@/lib/visuels-ia/service";

// Provisionne un thème de la bibliothèque AXSO Design (Templates/*.html)
// pour la boutique du marchand connecté, à partir d'un design précis
// (`fichier`, ex. "aube-site") ou — à défaut — de la catégorie de la
// boutique. Remplace, en un seul appel, ce que faisait auparavant un
// simple `PATCH /api/tenants { themeId: "<un des 16 ids figés>" }` : un
// vrai Theme est créé pour ce tenant (vos vrais produits déjà branchés),
// puis assigné directement — le marchand n'a rien d'autre à faire.
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const tenantId = (session.user as any)?.tenantId;
    if (!tenantId) return NextResponse.json({ error: "Tenant requis" }, { status: 400 });

    const body = await req.json().catch(() => ({}));
    const fichier = typeof body.fichier === "string" ? body.fichier : null;

    if (fichier && !MANIFESTE_LIBRAIRIE.some((e) => e.fichier === fichier)) {
      return NextResponse.json({ error: "Design inconnu" }, { status: 400 });
    }

    const applique = await appliquerDesign(tenantId, fichier || undefined);
    if (!applique) return NextResponse.json({ error: "Tenant introuvable" }, { status: 404 });
    const { theme, slug } = applique;
    // Textes de l'ancien design repris sur le nouveau, tout de suite : le Constructeur attend cette réponse
    // pour recharger la boutique (rien n'écrase les textes adaptés). Au-delà de 45 s, la fin se fait
    // après la réponse (after) ou à la tâche de 5 minutes ; la vitrine les montrera dès qu'ils sont posés.
    const adaptation = traiterVisuels({ tenantId, type: "textes", max: 1, dureeMs: 60_000 }).catch((e) => console.error("[API/THEMES/PROVISIONNER] textes", e));
    after(() => adaptation);
    await Promise.race([adaptation, new Promise((r) => setTimeout(r, 45_000))]);
    revalidatePath(`/${slug}`, "layout");

    return NextResponse.json({ theme }, { status: 201 });
  } catch (e) {
    console.error("[API/THEMES/PROVISIONNER]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
