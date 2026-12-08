// API Route — Gestion des produits
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { creerProduit } from "@/lib/produits";
import { z } from "zod";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ message: "Non autorisé" }, { status: 401 });

    const tenantId = (session.user as any)?.tenantId;
    // Sans boutique (admin, livreur) : un filtre tenantId vide ouvrirait toutes les boutiques.
    if (!tenantId) return NextResponse.json({ error: "Non autorisé", message: "Non autorisé" }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "20");
    const search = searchParams.get("search") || "";
    const actif = searchParams.get("actif");

    const where: any = { tenantId };
    if (search) where.nom = { contains: search, mode: "insensitive" };
    if (actif !== null) where.actif = actif === "true";

    const [produits, total] = await Promise.all([
      prisma.produit.findMany({
        where,
        include: { variantes: true, _count: { select: { avis: true } } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.produit.count({ where }),
    ]);

    return NextResponse.json({ produits, total, page, limit });
  } catch (err) {
    return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ message: "Non autorisé" }, { status: 401 });

    const tenantId = (session.user as any)?.tenantId;
    // Sans boutique (admin, livreur) : un filtre tenantId vide ouvrirait toutes les boutiques.
    if (!tenantId) return NextResponse.json({ error: "Non autorisé", message: "Non autorisé" }, { status: 401 });
    // Même création que Stella (ajouter_produit) : lib/produits.ts.
    const produit = await creerProduit(tenantId, await request.json());
    if (!produit) return NextResponse.json({ message: "Un produit avec ce slug existe déjà" }, { status: 400 });
    return NextResponse.json({ produit }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ message: "Données invalides", erreurs: err.issues }, { status: 400 });
    }
    // Code-barres unique par boutique (@@unique([tenantId, codeBarres])).
    if ((err as any)?.code === "P2002") return NextResponse.json({ message: "Ce code-barres est déjà utilisé par un autre produit de ta boutique", error: "Ce code-barres est déjà utilisé par un autre produit de ta boutique" }, { status: 409 });
    return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
  }
}
