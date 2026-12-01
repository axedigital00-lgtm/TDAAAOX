// Sans stockage Blob (poste local) : images générées écrites hors du dépôt. Jamais sur Cloudflare.
import { randomUUID } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

export const localPossible = () => !process.env.BLOB_READ_WRITE_TOKEN && process.env.AXSO_RUNTIME !== "workers" && !process.env.AWS_LAMBDA_FUNCTION_NAME;
const dossier = () => join(tmpdir(), "axso-visuels");
const RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

export async function ecrireLocal(donnees: Buffer, ext: string) {
  const nom = `${randomUUID()}.${ext === "jpeg" ? "jpg" : ext}`;
  if (!RE.test(nom)) throw new Error("format d'image");
  await mkdir(dossier(), { recursive: true });
  await writeFile(join(dossier(), nom), donnees);
  return `/api/visuels-ia/local/${nom}`;
}
export const lireLocal = (nom: string) => (localPossible() && RE.test(nom) ? readFile(join(dossier(), nom)).catch(() => null) : Promise.resolve(null));
