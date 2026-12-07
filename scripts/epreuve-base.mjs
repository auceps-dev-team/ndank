/**
 * Ndank — le niveau 2 contre un vrai PostgreSQL, sous Prisma 6 et sous Prisma 7.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE LES AUTRES ÉPREUVES NE VOIENT PAS
 *
 * Les tests du niveau 2 tournent contre un faux client. Il imite Prisma, mais
 * il accepte ce que Prisma refuse : une valeur hors de l'énumération, un champ
 * que le modèle n'a pas. `epreuve-prisma` ne vérifie que les types, et le type
 * `ClientNdank` est volontairement lâche. Aucun des deux ne pose une requête.
 *
 * Mesuré le 6 décembre 2026, la première fois que ce scénario a tourné : trois
 * requêtes du niveau 2 étaient refusées par la base, sous Prisma 6 comme sous
 * Prisma 7 — `compterRelances`, `envois` et `signaturesRefusees`. Les trois
 * passaient tous les tests depuis la 0.13.0.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL FAIT
 *
 *   1. un PostgreSQL jetable dans Docker, sur un port libre, retiré en sortant ;
 *   2. pour chaque version de Prisma que le dépôt valide — celles de
 *      `node_modules/prisma` et `node_modules/prisma6` —, un projet jetable créé
 *      par `mkdtemp`, qui installe cette version et Ndank **par son nom**,
 *      donc depuis `dist/` ;
 *   3. le schéma livré, poussé dans une base neuve ; le client généré — par
 *      `prisma-client-js` pour Prisma 6, par le nouveau `prisma-client` pour
 *      Prisma 7, avec l'adaptateur `@prisma/adapter-pg` ;
 *   4. `epreuve-base-scenario.mjs`, le même fichier pour les deux : la
 *      souscription, le passage quotidien, le paiement manuel en transaction,
 *      les gestes, le tableau de bord, le journal et les signaux ;
 *   5. chaque étape doit passer, et rendre la même chose sous les deux
 *      versions — identifiants et horodatages du jour mis à part.
 *
 * Il demande Docker et le réseau (deux `npm install`). Comptez deux minutes.
 *
 *   npm run epreuve-base
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const IMAGE = process.env["NDANK_EPREUVE_IMAGE"] ?? "postgres:17-alpine";

const versionDe = (paquet) =>
  JSON.parse(readFileSync(join(racine, "node_modules", paquet, "package.json"), "utf8")).version;

const VERSIONS = [
  { nom: "Prisma 6", version: versionDe("prisma6"), majeure: 6 },
  { nom: "Prisma 7", version: versionDe("prisma"), majeure: 7 },
];

const lancer = (commande, args, options = {}) =>
  spawnSync(commande, args, { encoding: "utf8", ...options });

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function exiger(r, quoi) {
  if (r.status !== 0) {
    throw new Error(`${quoi} a échoué (code ${r.status}) :\n${(r.stderr || r.stdout || "").trim().slice(-1500)}`);
  }
  return r.stdout;
}

console.log("Ndank — le niveau 2 contre un vrai PostgreSQL\n");

if (lancer("docker", ["version", "--format", "{{.Server.Version}}"]).status !== 0) {
  console.log("Docker est absent ou arrêté. Rien n'a été lancé.");
  process.exit(1);
}

// Le client du générateur `prisma-client` est du TypeScript, chargé tel quel :
// il faut un Node qui retire les types lui-même. Mesuré le 7 décembre 2026 :
// Node 24.16 répond `strip`. Mieux vaut le dire ici qu'au milieu du scénario.
if (!process.features?.typescript) {
  console.log(`Node ${process.version} ne charge pas le TypeScript : Prisma 7 ne peut pas être éprouvé ici.`);
  process.exit(1);
}

// ── la base ────────────────────────────────────────────────────────────────

const conteneur = exiger(
  lancer("docker", [
    "run", "-d", "--rm",
    "-e", "POSTGRES_USER=ndank",
    "-e", "POSTGRES_PASSWORD=ndank",
    "-p", "127.0.0.1::5432",
    IMAGE,
  ]),
  "docker run",
).trim();

const dossiers = [];
let echecs = 0;

try {
  const port = exiger(lancer("docker", ["port", conteneur, "5432/tcp"]), "docker port")
    .trim()
    .split(/\r?\n/)[0]
    .split(":")
    .pop();

  // `-h 127.0.0.1` : par TCP. Pendant son initialisation, l'image démarre un
  // premier serveur qui n'écoute que sur un socket local, puis le redémarre ;
  // un `pg_isready` sans hôte répondrait trop tôt.
  let pret = false;
  for (let i = 0; i < 60 && !pret; i++) {
    pret = lancer("docker", ["exec", conteneur, "pg_isready", "-h", "127.0.0.1", "-U", "ndank", "-d", "postgres"]).status === 0;
    if (!pret) await dormir(1000);
  }
  if (!pret) throw new Error("PostgreSQL n'a pas répondu en soixante secondes.");
  console.log(`  ${IMAGE}, port ${port}\n`);

  // ── une version de Prisma, dans son propre projet ─────────────────────────

  const resultats = {};

  for (const v of VERSIONS) {
    const dossier = mkdtempSync(join(tmpdir(), `ndank-base-${v.majeure}-`));
    dossiers.push(dossier);
    mkdirSync(join(dossier, "prisma"));

    const dependances = {
      ndank: `file:${racine}`,
      prisma: v.version,
      "@prisma/client": v.version,
      ...(v.majeure >= 7 ? { "@prisma/adapter-pg": v.version } : {}),
    };
    writeFileSync(
      join(dossier, "package.json"),
      JSON.stringify({ name: "epreuve", private: true, type: "module", dependencies: dependances }, null, 2),
    );

    process.stdout.write(`▸ ${v.nom} (${v.version}) : installation… `);
    exiger(
      lancer("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", "--prefer-offline"], {
        cwd: dossier,
        shell: process.platform === "win32",
      }),
      "npm install",
    );

    let schema = readFileSync(join(racine, "prisma", "schema.prisma"), "utf8");
    const avant = schema;
    if (v.majeure >= 7) {
      // Le générateur qu'un hôte en Prisma 7 emploie, et la configuration qui
      // porte désormais l'URL.
      schema = schema.replace(
        /generator client \{[\s\S]*?\}/,
        'generator client {\n  provider            = "prisma-client"\n  output              = "../client"\n  moduleFormat        = "esm"\n  importFileExtension = "ts"\n}',
      );
      writeFileSync(
        join(dossier, "prisma.config.ts"),
        'import { defineConfig, env } from "prisma/config";\n' +
          'export default defineConfig({ schema: "prisma/schema.prisma", datasource: { url: env("DATABASE_URL") } });\n',
      );
      writeFileSync(
        join(dossier, "client.mjs"),
        'import { PrismaClient } from "./client/client.ts";\n' +
          'import { PrismaPg } from "@prisma/adapter-pg";\n' +
          "export const fabriquer = () =>\n" +
          "  new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });\n",
      );
    } else {
      schema = schema.replace(
        /(datasource db \{\r?\n\s*provider\s*=\s*"postgresql"(\r?\n))(\})/,
        '$1  url      = env("DATABASE_URL")$2$3',
      );
      writeFileSync(
        join(dossier, "client.mjs"),
        'import { PrismaClient } from "@prisma/client";\nexport const fabriquer = () => new PrismaClient();\n',
      );
    }
    if (schema === avant) throw new Error(`${v.nom} : le schéma n'a pas pu être adapté.`);
    writeFileSync(join(dossier, "prisma", "schema.prisma"), schema);
    copyFileSync(join(racine, "scripts", "epreuve-base-scenario.mjs"), join(dossier, "scenario.mjs"));

    const env = {
      ...process.env,
      DATABASE_URL: `postgresql://ndank:ndank@127.0.0.1:${port}/ndank${v.majeure}`,
      CHECKPOINT_DISABLE: "1",
    };
    const cli = join("node_modules", "prisma", "build", "index.js");

    process.stdout.write("schéma… ");
    exiger(
      lancer(process.execPath, [cli, "db", "push", ...(v.majeure >= 7 ? [] : ["--skip-generate"])], { cwd: dossier, env }),
      "prisma db push",
    );
    exiger(lancer(process.execPath, [cli, "generate"], { cwd: dossier, env }), "prisma generate");

    process.stdout.write("scénario.\n");
    const r = lancer(process.execPath, ["scenario.mjs"], { cwd: dossier, env });
    const ligne = (r.stdout ?? "").split(/\r?\n/).find((l) => l.startsWith("RESULTATS "));
    if (!ligne) throw new Error(`${v.nom} : le scénario n'a rien rendu.\n${(r.stderr || r.stdout).slice(-1500)}`);
    resultats[v.nom] = JSON.parse(ligne.slice("RESULTATS ".length));
  }

  // ── la comparaison ────────────────────────────────────────────────────────

  // Les identifiants générés et les horodatages du jour diffèrent d'une base à
  // l'autre sans rien dire du comportement.
  const maintenant = Date.now();
  const neutre = (valeur) =>
    JSON.stringify(valeur, (_k, x) => {
      if (typeof x !== "string") return x;
      if (/^c[a-z0-9]{20,30}$/.test(x)) return "<id>";
      const t = /^\d{4}-\d\d-\d\dT/.test(x) ? Date.parse(x) : NaN;
      if (!Number.isNaN(t) && Math.abs(t - maintenant) < 86_400_000) return "<maintenant>";
      return x;
    });

  const [a, b] = VERSIONS.map((v) => resultats[v.nom]);
  console.log("");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    const nom = (x ?? y).nom;
    const tous = x?.ok && y?.ok;
    const memes = neutre(x) === neutre(y);
    if (!tous || !memes) echecs += 1;
    console.log(`  ${tous && memes ? "✓" : "✗"} ${nom}`);
    for (const [v, r] of [[VERSIONS[0], x], [VERSIONS[1], y]]) {
      if (r && !r.ok) console.log(`      ${v.nom} : ${r.erreur}`);
    }
    if (tous && !memes) {
      console.log(`      ${VERSIONS[0].nom} : ${neutre(x.valeur).slice(0, 300)}`);
      console.log(`      ${VERSIONS[1].nom} : ${neutre(y.valeur).slice(0, 300)}`);
    }
  }
} catch (e) {
  echecs += 1;
  console.log(`\n  ✗ ${e.message}`);
} finally {
  lancer("docker", ["stop", conteneur]);
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
}

console.log(
  echecs === 0
    ? `\n✓ Le niveau 2 tourne contre PostgreSQL, à l'identique sous ${VERSIONS.map((v) => `${v.nom} (${v.version})`).join(" et ")}.`
    : `\n✗ ${echecs} écart${echecs > 1 ? "s" : ""}.`,
);
process.exit(echecs === 0 ? 0 : 1);
