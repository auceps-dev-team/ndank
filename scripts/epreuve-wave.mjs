/**
 * Ndank — l'adaptateur Wave, contre le vrai Wave.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * IL N'Y A PAS DE BAC À SABLE : CE SCRIPT TOUCHE LA PRODUCTION
 *
 * D'où son nom, qui n'est pas « bac-a-sable-wave ». Lu le 5 décembre 2026 dans
 * `docs.wave.com` (business, checkout, webhook) : aucun bac à sable, aucun mode
 * test, une seule adresse — celle de production. Une clé Wave est liée à un
 * vrai portefeuille.
 *
 * Il est donc construit pour ne rien pouvoir déplacer :
 *
 *   — **une liste fermée de quatre routes**, toutes du Checkout. Payout,
 *     remboursement, solde : un appel hors liste lève avant le réseau, que la
 *     clé y ait droit ou non ;
 *   — **il crée des sessions, ne paie jamais, et les expire toutes**, y compris
 *     quand une vérification lève en route ;
 *   — **il n'affiche ni le lien entier ni le corps des réponses.**
 *
 * Une session créée puis expirée ne déplace rien. Payer est le seul geste qui
 * coûte, et il n'est pas dans ce script.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL TRANCHE — et que les tests contre des faux ne peuvent pas trancher
 *
 *   1. la forme rendue de `amount`. L'adaptateur envoie "2000", et relit
 *      "2000" comme "2000.00". Lu le 5 décembre 2026, `docs.wave.com/checkout` :
 *      « Decimal places are not allowed for XOF currency amounts » — mais la
 *      règle générale, trois lignes plus haut, admet « trailing zeroes ».
 *      L'adaptateur accepte les deux par prudence ; le script affiche celle
 *      que Wave rend vraiment, et tout autre forme fait échouer le montant ;
 *   2. la recherche par `client_reference` : retrouve-t-elle la session qu'on
 *      vient de créer, tout de suite ?
 *   3. les états d'une session ouverte non payée, puis expirée ;
 *   4. si `success_url` sur un domaine qui n'est pas le vôtre passe.
 *
 * Ce qu'il ne tranche pas : le paiement lui-même, et le webhook — qui demande
 * une adresse enregistrée dans le portail Wave Business.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * AVANT DE LE LANCER
 *
 *   — créez une clé **limitée à l'API Checkout**, rien d'autre. Lu le
 *     5 décembre 2026, `docs.wave.com/business` : le portail permet de
 *     « define which specific APIs each key has access to » ;
 *   — **n'ajoutez pas d'adresse IP** à la liste blanche de l'API pour cet
 *     essai : lu le 5 décembre 2026, elle s'active dès la première adresse et
 *     « cannot be disabled through the portal ».
 *
 * Posez la clé dans votre propre terminal, jamais dans un fichier suivi :
 *
 *   $env:WAVE_CLE_API = "wave_sn_prod_…"
 *   $env:WAVE_SECRET_SIGNATURE = "wave_sn_AKS_…"   # seulement si la clé signe
 *   npm run epreuve-wave
 */
import { fournisseur } from "../dist/encaissement/registre.js";
import { httpParDefaut } from "../dist/http.js";
import { createHmac } from "node:crypto";

const CLE = (process.env["WAVE_CLE_API"] ?? "").trim();
const SIGNATURE = (process.env["WAVE_SECRET_SIGNATURE"] ?? "").trim();
const MONTANT = Number.parseInt(process.env["WAVE_MONTANT"] ?? "100", 10);

console.log("Ndank — l'adaptateur Wave, contre le vrai Wave\n");

if (CLE === "") {
  console.log("WAVE_CLE_API absente. Rien n'a été appelé.");
  process.exit(0);
}

let echecs = 0;
let passes = 0;
let sautes = 0;

const verifier = (quoi, condition, detail = "") => {
  condition ? (passes += 1) : (echecs += 1);
  console.log(
    `  ${condition ? "✓" : "✗"} ${quoi}${!condition && detail ? ` — ${detail}` : ""}`,
  );
};

const sauter = (quoi, pourquoi) => {
  sautes += 1;
  console.log(`  · ${quoi} — ${pourquoi}`);
};

// ── ce que le script a le droit d'appeler, et rien d'autre ────────────────

const BASE = "https://api.wave.com";

const AUTORISE = [
  ["POST", /^\/v1\/checkout\/sessions$/],
  ["GET", /^\/v1\/checkout\/sessions\/search\?client_reference=[^&]+$/],
  ["GET", /^\/v1\/checkout\/sessions\/cos-[A-Za-z0-9_-]+$/],
  ["POST", /^\/v1\/checkout\/sessions\/cos-[A-Za-z0-9_-]+\/expire$/],
];

/** Toutes les sessions créées pendant ce passage, pour les expirer à la fin. */
const creees = new Set();

const http = async (requete) => {
  const chemin = requete.url.startsWith(BASE) ? requete.url.slice(BASE.length) : null;
  const permis =
    chemin !== null &&
    AUTORISE.some(([m, motif]) => m === requete.methode && motif.test(chemin));

  if (!permis) {
    throw new Error(
      `Refusé avant le réseau : ${requete.methode} ${requete.url} n'est pas dans la liste.`,
    );
  }

  const reponse = await httpParDefaut(requete);

  if (requete.methode === "POST" && chemin === "/v1/checkout/sessions") {
    try {
      const id = JSON.parse(reponse.corps)["id"];
      if (typeof id === "string") creees.add(id);
    } catch {
      /* l'adaptateur dira ce qui ne va pas */
    }
  }

  return reponse;
};

/**
 * Expire une session. L'adaptateur n'a pas ce verbe : Ndank n'en a pas besoin.
 *
 * Lu : `POST /v1/checkout/sessions/:id/expire`, sans corps — « preventing it
 * from being completed by any user ». La signature éventuelle porte donc sur
 * un corps vide, comme pour un GET.
 */
async function expirer(id) {
  const t = Math.floor(Date.now() / 1000);
  const entetes = { Authorization: `Bearer ${CLE}` };
  if (SIGNATURE !== "") {
    entetes["Wave-Signature"] =
      `t=${t},v1=${createHmac("sha256", SIGNATURE).update(`${t}`).digest("hex")}`;
  }
  return http({
    methode: "POST",
    url: `${BASE}/v1/checkout/sessions/${id}/expire`,
    entetes,
  });
}

// ── 1. le garde-fou ───────────────────────────────────────────────────────
console.log("▸ Le garde-fou");

let refuse = false;
try {
  fournisseur("wave", { cleApi: CLE, secretWebhook: "x" }, http);
} catch {
  refuse = true;
}
verifier("sans `production`, l'adaptateur refuse de démarrer", refuse);

const wave = fournisseur(
  "wave",
  {
    cleApi: CLE,
    secretWebhook: "inutilisé-ici",
    ...(SIGNATURE !== "" ? { secretSignature: SIGNATURE } : {}),
    production: true,
  },
  http,
);

const jour = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const REFERENCE = `${jour}-1-essai${Date.now().toString(36).slice(-6)}`;
console.log(`\n▸ Référence de ce passage : ${REFERENCE}`);

const demande = {
  reference: REFERENCE,
  montant: MONTANT,
  devise: "XOF",
  libelle: "Essai Ndank",
  abonne: { nom: "Essai Ndank", courriel: null, telephone: null },
  retour: "https://exemple.sn/ndank/retour",
};

try {
  // ── 2. inviter ──────────────────────────────────────────────────────────
  console.log("\n▸ inviter — une session, jamais payée");

  const invitation = await wave.inviter(demande);
  const id = invitation.identifiantFournisseur;

  console.log(`  session : ${id}`);
  console.log(`  lien    : ${invitation.url?.slice(0, 32)}…`);

  verifier("il rend un lien https", invitation.url?.startsWith("https://") === true);
  verifier("il rend un identifiant `cos-`", typeof id === "string" && id.startsWith("cos-"));
  verifier("l'état est EN_ATTENTE", invitation.etat === "EN_ATTENTE", invitation.etat);
  verifier(
    "l'expiration est dans le futur",
    invitation.expireLe !== null && invitation.expireLe.getTime() > Date.now(),
    String(invitation.expireLe),
  );

  // ── 3. la reprise ───────────────────────────────────────────────────────
  console.log("\n▸ inviter, une seconde fois — la même référence");

  const seconde = await wave.inviter(demande);
  verifier(
    "il reprend la session ouverte au lieu d'en créer une autre",
    seconde.identifiantFournisseur === id && creees.size === 1,
    `${creees.size} sessions créées. Voir la forme de \`amount\` ` +
      "à l'étape suivante, et si la recherche retrouve la session.",
  );

  // ── 4. constater ────────────────────────────────────────────────────────
  console.log("\n▸ constater — par l'identifiant, puis par la référence");

  const parId = await wave.constater(REFERENCE, id);
  console.log(`  état   : ${parId.etat}`);
  console.log(
    `  amount : ${JSON.stringify(parId.brut?.amount)} (${typeof parId.brut?.amount})`,
  );
  console.log(`  checkout_status : ${parId.brut?.checkout_status}`);
  console.log(`  payment_status  : ${parId.brut?.payment_status}`);

  verifier("une session ouverte non payée est EN_ATTENTE", parId.etat === "EN_ATTENTE", parId.etat);
  verifier(
    `le montant relu est ${MONTANT}`,
    parId.montant === MONTANT,
    `relu ${parId.montant} — l'adaptateur n'accepte que "2000" ou "2000.00"`,
  );

  const parReference = await wave.constater(REFERENCE);
  verifier(
    "la recherche par référence retrouve la session",
    parReference.identifiantFournisseur === id,
    String(parReference.identifiantFournisseur),
  );

  // ── 5. l'expiration ─────────────────────────────────────────────────────
  console.log("\n▸ expirer, puis constater");

  const expiree = await expirer(id);
  verifier("Wave accepte l'expiration", expiree.statut >= 200 && expiree.statut < 300, String(expiree.statut));
  creees.delete(id);

  const apres = await wave.constater(REFERENCE, id);
  console.log(`  checkout_status : ${apres.brut?.checkout_status}`);
  console.log(`  payment_status  : ${apres.brut?.payment_status}`);
  verifier("une session expirée est EXPIRE", apres.etat === "EXPIRE", apres.etat);

  // ── 6. ce qui reste hors de portée ──────────────────────────────────────
  console.log("\n▸ Hors de portée de ce script");
  sauter("le paiement", "payer déplace de l'argent réel");
  sauter("le webhook", "il demande une adresse enregistrée dans le portail Wave Business");
} catch (e) {
  echecs += 1;
  console.log(`\n  ✗ ${e instanceof Error ? e.message : String(e)}`);
} finally {
  // Rien ne doit rester ouvert, quoi qu'il se soit passé plus haut.
  for (const id of creees) {
    try {
      const r = await expirer(id);
      console.log(`  (session ${id} expirée en sortant : ${r.statut})`);
    } catch (e) {
      echecs += 1;
      console.log(`  ✗ session ${id} NON expirée — à expirer depuis le portail : ${e}`);
    }
  }
}

console.log(
  `\n${passes} vérifiées, ${echecs} en échec, ${sautes} hors de portée.`,
);
process.exit(echecs === 0 ? 0 : 1);
