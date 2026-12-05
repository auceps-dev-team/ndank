/**
 * Ndank — le transporteur Africa's Talking, contre leur vrai bac à sable.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL TRANCHE
 *
 * Le transporteur est écrit d'après leur SDK Node et leur centre d'aide, lus le
 * 5 décembre 2026. Ce script vérifie, contre `api.sandbox.africastalking.com` :
 *
 *   1. qu'un SMS rédigé par Ndank part — un code 100, 101 ou 102, et un
 *      `messageId` ;
 *   2. ce que le bac à sable répond à un numéro mal formé, et à une mauvaise
 *      clé — et que la cause sort, nommée, au lieu d'un `false` muet ;
 *   3. que le texte arrive tel qu'on l'a voulu, `%` remplacé : cela, seul le
 *      simulateur le montre. Ouvrez `simulator.africastalking.com`, entrez le
 *      numéro d'essai, et lisez.
 *
 * Il ne parle qu'au bac à sable : le nom d'utilisateur est forcé à `sandbox`,
 * et toute autre adresse lève avant le réseau.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE SCRIPT N'A ENCORE PARLÉ QU'À UN FAUX
 *
 * Mesuré le 5 décembre 2026, contre un faux `fetch` qui rend les réponses que
 * citent leur centre d'aide et la fiche `afrotools` : le parcours va au bout,
 * et un refus injecté sort en `✗`. Ce que vaut le transporteur contre le vrai
 * service, seul ce script lancé avec une vraie clé de bac à sable le dira.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * USAGE (PowerShell)
 *
 *   # La clé de l'application « sandbox », dans le tableau de bord du bac à
 *   # sable — pas celle de production.
 *   $env:AFRICASTALKING_CLE_API = "atsk_…"
 *   $env:AFRICASTALKING_NUMERO_ESSAI = "+254711000000"   # celui du simulateur
 *   npm run bac-a-sable-africastalking
 */
import { transporteurSms } from "../dist/envoi/registre.js";
import { redigerSms } from "../dist/envoi/redaction.js";
import { httpParDefaut } from "../dist/http.js";

const CLE = (process.env["AFRICASTALKING_CLE_API"] ?? "").trim();
const NUMERO = (process.env["AFRICASTALKING_NUMERO_ESSAI"] ?? "").trim();
const BAC_A_SABLE = "https://api.sandbox.africastalking.com/";

console.log("Ndank — le transporteur Africa's Talking, contre leur bac à sable\n");

if (CLE === "" || NUMERO === "") {
  console.log(
    "AFRICASTALKING_CLE_API ou AFRICASTALKING_NUMERO_ESSAI absente. Rien n'a été appelé.",
  );
  process.exit(0);
}

let echecs = 0;
let passes = 0;

const verifier = (quoi, condition, detail = "") => {
  condition ? (passes += 1) : (echecs += 1);
  console.log(
    `  ${condition ? "✓" : "✗"} ${quoi}${!condition && detail ? ` — ${detail}` : ""}`,
  );
};

/** Le bac à sable, et rien d'autre ; et la dernière réponse, pour l'afficher. */
let derniere = null;
const http = async (requete) => {
  if (!requete.url.startsWith(BAC_A_SABLE)) {
    throw new Error(`Refusé avant le réseau : ${requete.url} n'est pas le bac à sable.`);
  }
  derniere = await httpParDefaut(requete);
  return derniere;
};

const MESSAGE = {
  cle: "essai:1",
  destinataire: "Awa",
  offre: "Pass -50%",
  montant: "2 000 F CFA",
  lien: "https://exemple.bj/ndank/valider/essai",
  joursRestants: 1,
  dernier: true,
};
const OU = { nom: "Awa", courriel: null, telephone: NUMERO, appareils: [] };

const sms = (identifiants) =>
  transporteurSms("africastalking", { utilisateur: "sandbox", cleApi: CLE, ...identifiants }, http);

/** Ce qu'a levé un envoi, ou `null` s'il est parti. */
async function tenter(transporteur, ou) {
  derniere = null;
  try {
    return { remise: await transporteur.envoyer(ou, redigerSms(MESSAGE)), erreur: null };
  } catch (e) {
    return { remise: null, erreur: e };
  }
}

// ── 1. le garde-fou ────────────────────────────────────────────────────────
console.log("▸ Le garde-fou");
const versProduction = await tenter(
  transporteurSms("africastalking", { utilisateur: "baobart", cleApi: CLE }, http),
  OU,
);
verifier(
  "un autre nom d'utilisateur que `sandbox` ne quitte pas la machine",
  /Refusé avant le réseau/.test(String(versProduction.erreur?.message)),
  String(versProduction.erreur?.message ?? "il est parti"),
);

// ── 2. un vrai envoi ───────────────────────────────────────────────────────
console.log(`\n▸ Un SMS rédigé par Ndank, vers ${NUMERO}`);
const texte = redigerSms(MESSAGE).texte;
console.log(`  rédigé  : ${JSON.stringify(texte)}`);
const envoi = await tenter(sms({}), OU);
console.log(`  HTTP    : ${derniere?.statut}`);
console.log(`  réponse : ${derniere?.corps?.slice(0, 400)}`);
verifier("il part", envoi.remise?.parti === true, String(envoi.erreur?.message ?? ""));
verifier(
  "il rend un messageId",
  typeof envoi.remise?.reference === "string" && envoi.remise.reference !== "",
  JSON.stringify(envoi.remise?.reference),
);
console.log("  → Dans le simulateur, le message doit lire « Pass -50 pour cent », sans %.");

// ── 3. ce qui est refusé ───────────────────────────────────────────────────
// Assez long pour passer `enE164`, trop court pour exister : c'est au bac à
// sable de le refuser, et c'est sa réponse qu'on veut voir.
console.log("\n▸ Un numéro mal formé");
const mauvaisNumero = await tenter(sms({}), { ...OU, telephone: "+225123" });
console.log(`  HTTP    : ${derniere?.statut ?? "aucun appel"}`);
console.log(`  réponse : ${derniere?.corps?.slice(0, 300) ?? "—"}`);
console.log(
  `  mesuré  : ${mauvaisNumero.erreur ? `levé — ${mauvaisNumero.erreur.message}` : `rendu ${JSON.stringify(mauvaisNumero.remise)}`}`,
);
verifier(
  "il n'est pas compté comme parti",
  mauvaisNumero.remise?.parti !== true,
  JSON.stringify(mauvaisNumero.remise),
);

console.log("\n▸ Une mauvaise clé");
const mauvaiseCle = await tenter(
  transporteurSms("africastalking", { utilisateur: "sandbox", cleApi: "pas-une-cle" }, http),
  OU,
);
console.log(`  HTTP    : ${derniere?.statut}`);
console.log(`  réponse : ${derniere?.corps?.slice(0, 300)}`);
verifier(
  "elle lève en nommant la passerelle",
  mauvaiseCle.erreur?.name === "ErreurPasserelle" && /africastalking/.test(mauvaiseCle.erreur.message),
  String(mauvaiseCle.erreur?.message ?? JSON.stringify(mauvaiseCle.remise)),
);

console.log(`\n${passes} vérifiées, ${echecs} en échec.`);
process.exit(echecs === 0 ? 0 : 1);
