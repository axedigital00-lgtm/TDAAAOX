import { NextRequest, NextResponse } from "next/server";
import { signalerInscriptionTransporteur } from "@/lib/logistique/alertes";
import { prevenirAgence } from "@/lib/agences-livraison";
import { prisma } from "@/lib/prisma";
import { hash } from "@/lib/mots-de-passe";
import { z } from "zod";
import { emailDejaPris, normaliserEmail } from "@/lib/unicite-email";

const schema = z.object({
  nom: z.string().min(2),
  email: z.string().trim().email(),
  type: z.enum(["livreur", "societe"]).default("livreur"),
  telephone: z.string().min(8).optional(),
  password: z.string().min(6),
  vehicule: z.enum(["moto", "voiture", "velo", "a_pied"]).default("moto"),
  zone: z.string().optional(),
  ville: z.string().optional(),
  agence: z.string().max(40).optional(), // lien d'invitation d'une agence : le livreur rejoint sa flotte
}).refine((d) => d.type === "societe" || !!d.telephone, { path: ["telephone"] });

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = schema.parse(body);
    data.email = normaliserEmail(data.email);

    const emailPris = await emailDejaPris(data.email, "user");
    if (emailPris) {
      return NextResponse.json({ error: emailPris }, { status: 400 });
    }

    // Une société n'a pas de fiche livreur : son profil se complète sur le portail transporteur.
    if (data.type === "societe") {
      await prisma.user.create({ data: { name: data.nom, email: data.email, password: await hash(data.password, 10), role: "transporteur" } });
      await signalerInscriptionTransporteur({ type: "societe", nom: data.nom, email: data.email }).catch((e) => console.error("[inscription] alerte", e?.message));
      return NextResponse.json({ success: true }, { status: 201 });
    }

    // Invitation d'une agence : le livreur lui est rattaché, l'agence le valide elle-même (espace /agence).
    const agence = data.agence ? await prisma.fournisseurLogistique.findFirst({ where: { id: data.agence, type: "societe", suspendu: false }, select: { id: true } }) : null;
    if (data.agence && !agence) return NextResponse.json({ error: "Lien d'invitation invalide : demandez-en un nouveau à l'agence" }, { status: 400 });

    const { livreur } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: data.nom,
          email: data.email,
          password: await hash(data.password, 10),
          role: "livreur",
        },
      });

      const livreur = await tx.livreur.create({
        data: {
          userId: user.id,
          nom: data.nom,
          telephone: data.telephone!,
          vehicule: data.vehicule,
          zone: data.zone || data.ville || null,
          disponible: true,
          agenceId: agence?.id ?? null,
          actif: false, // validé par un admin (/admin/livreurs), ou par son agence, avant de pouvoir être assigné
        },
      });

      return { livreur };
    });

    if (agence) {
      await prevenirAgence(agence.id, { titre: "Nouveau livreur à valider", message: `${data.nom} a rejoint votre agence.`, lien: "/agence/livreurs", type: "nouvel_inscrit" }).catch(() => {});
      return NextResponse.json({ success: true, livreurId: livreur.id }, { status: 201 });
    }
    await signalerInscriptionTransporteur({ type: "livreur", nom: data.nom, email: data.email, telephone: data.telephone, zone: data.zone || data.ville, vehicule: data.vehicule }).catch((e) => console.error("[inscription] alerte", e?.message));
    return NextResponse.json({ success: true, livreurId: livreur.id }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Données invalides" }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error("[API/LIVREURS/INSCRIPTION]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
