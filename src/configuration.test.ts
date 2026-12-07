import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { CHAMPS_REQUIS, type NomFournisseur } from "./encaissement/registre";
import { CHAMPS_PASSERELLE, type NomPasserelle } from "./envoi/registre";

/**
 * `.env.example`, et la façon dont un hôte passe ses clés au registre.
 *
 * Deux défauts relevés le 6 décembre 2026, et que rien ne vérifiait :
 *
 *   — `.env.example` ne nommait ni lomi., ni Bictorys, ni la passerelle
 *     Android, tous trois branchés ;
 *   — six exemples, dans la documentation et dans deux commentaires du code,
 *     passaient `process.env` tel quel au registre. Le registre attend
 *     `cleApi` ; l'environnement porte `RESEND_CLE_API`. Mesuré : un
 *     environnement complet, nommé comme `.env.example`, y est déclaré vide —
 *     l'hôte qui recopiait l'exemple voyait son application refuser de
 *     démarrer. Faux depuis la 0.6.0 : les champs s'appelaient déjà `sid`, et
 *     le même commit écrivait `TWILIO_SID` dans `.env.example`.
 */

const racine = fileURLToPath(new URL("..", import.meta.url));

/**
 * Le préfixe de chacun dans `.env.example`. Le type exige une entrée par
 * fournisseur et par passerelle : en ajouter un sans préfixe ne compile pas.
 */
const PREFIXE: Readonly<Record<NomFournisseur | NomPasserelle, string>> = {
  flutterwave: "FLUTTERWAVE",
  paystack: "PAYSTACK",
  lomi: "LOMI",
  bictorys: "BICTORYS",
  saspay: "SASPAY",
  mtn: "MTN",
  orange: "ORANGE",
  wave: "WAVE",
  moov: "MOOV",
  djamo: "DJAMO",
  resend: "RESEND",
  brevo: "BREVO",
  twilio: "TWILIO",
  "passerelle-android": "SMS",
  expo: "EXPO",
  "orange-sms": "ORANGE_SMS",
  africastalking: "AFRICASTALKING",
  fcm: "FCM",
  webpush: "WEBPUSH",
};

/** `cleSecrete` → `CLE_SECRETE`, la convention du fichier. */
const enMajuscules = (champ: string): string =>
  champ.replace(/[A-Z]/g, (lettre) => `_${lettre}`).toUpperCase();

/** Les noms que `.env.example` déclare, en commentaire ou non. */
const declares = new Set(
  readFileSync(join(racine, ".env.example"), "utf8")
    .split(/\r?\n/)
    .map((ligne) => /^#?\s*([A-Z][A-Z0-9_]*)=/.exec(ligne)?.[1])
    .filter((nom): nom is string => nom !== undefined),
);

const CHAMPS: Readonly<Record<NomFournisseur | NomPasserelle, readonly string[]>> = {
  ...CHAMPS_REQUIS,
  ...CHAMPS_PASSERELLE,
};

describe(".env.example", () => {
  it("nomme chaque champ requis de chaque fournisseur et de chaque passerelle", () => {
    // Un fournisseur branché sans sa ligne ici, c'est un hôte qui ouvre le
    // fichier, ne le trouve pas, et invente un nom — qui ne sera pas celui
    // que la documentation emploie.
    const absents = Object.entries(CHAMPS).flatMap(([nom, champs]) =>
      champs
        .map((champ) => `${PREFIXE[nom as keyof typeof PREFIXE]}_${enMajuscules(champ)}`)
        .filter((variable) => !declares.has(variable)),
    );

    expect(absents).toEqual([]);
  });

  it("se lit vraiment : le témoin d'un nom connu est trouvé", () => {
    // Sans ce témoin, une expression qui ne trouverait rien laisserait passer
    // le test précédent sur un fichier vide.
    expect(declares.has("TWILIO_SID")).toBe(true);
    expect(declares.has("WAVE_CLE_API")).toBe(true); // commentée
    expect(declares.size).toBeGreaterThan(40);
  });
});

describe("les exemples de la documentation", () => {
  // Le registre attend des champs nommés (`cleApi`), pas les noms de
  // l'environnement (`RESEND_CLE_API`). Lui passer `process.env` tel quel
  // déclare vide une configuration complète.
  const BRUT =
    /(?:champsManquants|fournisseur|transporteur\w*)\(\s*"[^"]+",\s*process\.env\s*\)|identifiants:\s*process\.env\b/;

  const fichiers = [
    "README.md",
    "CONTRIBUTING.md",
    ...readdirSync(join(racine, "docs"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => join("docs", f)),
    ...readdirSync(join(racine, "src"), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !f.endsWith("configuration.test.ts"))
      .map((f) => join("src", f)),
  ];

  it("ne passent jamais process.env tel quel au registre", () => {
    const fautifs = fichiers.flatMap((f) =>
      readFileSync(join(racine, f), "utf8")
        .split(/\r?\n/)
        .flatMap((ligne, i) => (BRUT.test(ligne) ? [`${f}:${i + 1}`] : [])),
    );

    expect(fautifs).toEqual([]);
  });

  it("lisent bien la documentation : le témoin est dans la liste", () => {
    expect(fichiers).toContain(join("docs", "relances.md"));
    expect(fichiers).toContain(join("src", "envoi", "limite.ts"));
  });
});
