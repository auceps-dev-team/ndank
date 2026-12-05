/**
 * Ndank — un vrai client Prisma 7, passé au niveau 2 sans conversion.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CE SCRIPT REMPLACE
 *
 * `src/prisma/client.ts` affirme que l'hôte passe « son `PrismaClient` — qui
 * la satisfait structurellement ». C'était vrai en Prisma 6, constaté à
 * l'installation dans Baobart. Pour Prisma 7, qui génère son client autrement
 * — un autre générateur, un dossier de sortie obligatoire, un adaptateur de
 * pilote —, rien ne le vérifiait : c'était un souvenir.
 *
 * Il génère donc un client Prisma 7 à partir de nos modèles, et fait compiler
 * ce qu'un hôte écrit : les trois points d'entrée du niveau 2, importés **par
 * le nom du paquet**, donc depuis `dist/` — ce que l'hôte reçoit, pas la
 * source. Et un témoin négatif, qui doit échouer : sans lui, un contrôle qui
 * accepterait tout passerait pour un contrôle qui réussit.
 *
 * Il suppose `npm run build` fait.
 *
 *   node scripts/epreuve-prisma.mjs
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
// Dans le dépôt et hors de `node_modules` : c'est ce qui permet d'importer
// `ndank/prisma` par le nom du paquet, comme un hôte.
const dossier = join(racine, ".epreuve-prisma");
const prisma = join(racine, "node_modules", "prisma", "build", "index.js");
const tsc = join(racine, "node_modules", "typescript", "bin", "tsc");

let echecs = 0;
const verifier = (quoi, condition, detail = "") => {
  if (!condition) echecs += 1;
  console.log(`  ${condition ? "✓" : "✗"} ${quoi}`);
  if (!condition && detail) console.log(detail.trim().replace(/^/gm, "      "));
};

const lancer = (args) => {
  const r = spawnSync(process.execPath, args, {
    cwd: dossier,
    env: { ...process.env, CHECKPOINT_DISABLE: "1" },
    encoding: "utf8",
  });
  return { ok: r.status === 0, sortie: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

console.log("Ndank — un client Prisma 7, passé au niveau 2\n");

if (!existsSync(join(racine, "dist", "prisma", "adaptateur.d.ts"))) {
  console.log("  ✗ dist/ absent : lancez `npm run build` d'abord.");
  process.exit(1);
}

rmSync(dossier, { recursive: true, force: true });
mkdirSync(dossier);

try {
  // ── le client, généré comme le prescrit Prisma 7 ────────────────────────
  const schema = readFileSync(join(racine, "prisma", "schema.prisma"), "utf8");
  const generateur = /provider = "prisma-client-js"/;
  if (!generateur.test(schema)) throw new Error("le générateur du schéma a changé : ce script est à revoir.");
  writeFileSync(
    join(dossier, "schema.prisma"),
    schema.replace(generateur, 'provider = "prisma-client"\n  output   = "./client"'),
  );

  const version = JSON.parse(
    readFileSync(join(racine, "node_modules", "prisma", "package.json"), "utf8"),
  ).version;
  const genere = lancer([prisma, "generate", "--schema", "schema.prisma"]);
  verifier(`Prisma ${version} génère un client depuis nos modèles`, genere.ok, genere.sortie);
  if (!genere.ok) throw new Error("génération impossible");

  // ── ce qu'un hôte écrit ─────────────────────────────────────────────────
  writeFileSync(
    join(dossier, "hote.ts"),
    `import type { PrismaClient } from "./client/client";
import { portsPrisma } from "ndank/prisma";
import { journalPrisma } from "ndank/prisma/journal";
import { signauxPrisma } from "ndank/prisma/sante";

declare const prisma: PrismaClient;

export const ports = portsPrisma(prisma, {} as Parameters<typeof portsPrisma>[1]);
export const journal = journalPrisma(prisma, {} as Parameters<typeof journalPrisma>[1]);
export const signaux = signauxPrisma(
  prisma,
  {} as Parameters<typeof signauxPrisma>[1],
  {} as Parameters<typeof signauxPrisma>[2],
);
`,
  );

  // Le témoin : un client auquel il manque une table doit être refusé.
  writeFileSync(
    join(dossier, "temoin.ts"),
    `import type { PrismaClient } from "./client/client";
import { portsPrisma } from "ndank/prisma";

declare const prisma: Omit<PrismaClient, "versement">;

export const ports = portsPrisma(prisma, {} as Parameters<typeof portsPrisma>[1]);
`,
  );

  const options = (fichier) =>
    JSON.stringify({
      compilerOptions: {
        module: "ESNext",
        moduleResolution: "bundler",
        target: "ES2023",
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        types: ["node"],
      },
      files: [fichier],
    });
  writeFileSync(join(dossier, "tsconfig.hote.json"), options("hote.ts"));
  writeFileSync(join(dossier, "tsconfig.temoin.json"), options("temoin.ts"));

  const hote = lancer([tsc, "-p", "tsconfig.hote.json"]);
  verifier(
    "portsPrisma, journalPrisma et signauxPrisma acceptent ce client tel quel",
    hote.ok,
    hote.sortie,
  );

  const temoin = lancer([tsc, "-p", "tsconfig.temoin.json"]);
  verifier(
    "le témoin, privé de `versement`, est refusé — le contrôle mord",
    !temoin.ok && /versement/.test(temoin.sortie),
    temoin.ok ? "il a compilé : le contrôle n'en est pas un" : temoin.sortie,
  );
} catch (e) {
  echecs += 1;
  console.log(`  ✗ ${e instanceof Error ? e.message : String(e)}`);
} finally {
  rmSync(dossier, { recursive: true, force: true });
}

console.log(echecs === 0 ? "\n→ un hôte en Prisma 7 branche le niveau 2 sans conversion" : "\n→ échec");
process.exit(echecs === 0 ? 0 : 1);
