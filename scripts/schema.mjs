/**
 * Ndank — le schéma du niveau 2, validé par les deux Prisma que les hôtes
 * emploient.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI DEUX VERSIONS
 *
 * Les hôtes recopient nos modèles dans leur propre schéma, avec leur propre
 * Prisma. Le 5 décembre 2026, Baobart et Ndank App étaient en Prisma 6 ; un
 * hôte qui démarre installe Prisma 7. Les modèles doivent passer les deux.
 *
 * Le bloc `datasource`, lui, ne peut pas : mesuré ce jour-là, Prisma 7.10.1
 * refuse `url` dans le schéma, et Prisma 6.19.3 l'exige. Le fichier livré est
 * donc écrit pour Prisma 7, et ce script en fait une copie, `url` ajoutée,
 * pour la passer à Prisma 6.
 *
 * Les deux CLI déclarent le même binaire `prisma` : on appelle chacune par
 * son chemin, pour ne pas dépendre de celle que npm aura liée en dernier.
 *
 *   npm run schema
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const schema = join(racine, "prisma", "schema.prisma");

const CLI = {
  "Prisma 7": join(racine, "node_modules", "prisma", "build", "index.js"),
  "Prisma 6": join(racine, "node_modules", "prisma6", "build", "index.js"),
};

function versionDe(cli) {
  const paquet = join(dirname(dirname(cli)), "package.json");
  return JSON.parse(readFileSync(paquet, "utf8")).version;
}

function valider(nom, fichier, env = {}) {
  const r = spawnSync(process.execPath, [CLI[nom], "validate", "--schema", fichier], {
    cwd: racine,
    env: { ...process.env, CHECKPOINT_DISABLE: "1", ...env },
    encoding: "utf8",
  });
  const sortie = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const ok = r.status === 0;
  console.log(`  ${ok ? "✓" : "✗"} ${nom} (${versionDe(CLI[nom])})`);
  if (!ok) console.log(sortie.trim().replace(/^/gm, "      "));
  return ok;
}

console.log("Ndank — le schéma, validé par Prisma 7 et par Prisma 6\n");

const texte = readFileSync(schema, "utf8");

// Une seule ligne `provider` dans le bloc `datasource` : on ajoute `url`
// juste après. Si le bloc change de forme, on le dit au lieu de deviner.
// `\r?` : le fichier est en CRLF dans une copie Windows, en LF sur la CI.
const bloc = /(datasource db \{\r?\n  provider = "postgresql"(\r?\n))(\})/;
if (!bloc.test(texte)) {
  console.log("  ✗ le bloc `datasource` n'a plus la forme attendue : ce script est à revoir.");
  process.exit(1);
}

const dossier = mkdtempSync(join(tmpdir(), "ndank-schema-"));
const pourPrisma6 = join(dossier, "schema.prisma");
writeFileSync(pourPrisma6, texte.replace(bloc, `$1  url      = env("DATABASE_URL")$2$3`));

let ok = false;
try {
  const v7 = valider("Prisma 7", schema);
  // `validate` résout `env("DATABASE_URL")` avant d'analyser : une adresse
  // factice suffit, rien ne s'y connecte.
  const v6 = valider("Prisma 6", pourPrisma6, {
    DATABASE_URL: process.env["DATABASE_URL"] || "postgresql://ndank:ndank@localhost:5432/ndank",
  });
  ok = v7 && v6;
} finally {
  rmSync(dossier, { recursive: true, force: true });
}

console.log(ok ? "\n→ les modèles passent les deux versions" : "\n→ échec");
process.exit(ok ? 0 : 1);
