/**
 * Ndank — l'adaptateur SasPay, contre le vrai bac à sable de SasPay.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * UN VRAI BAC À SABLE, À UNE AUTRE ADRESSE
 *
 * Lu le 5 décembre 2026, `docs.saspay.me/sandbox` : un environnement
 * « entièrement séparé », un compte à part, sans KYC, approuvé immédiatement,
 * et des numéros dont le dernier chiffre décide du résultat — `0` réussit,
 * `1` échoue, `9` reste en attente.
 *
 * Ce script ne parle qu'à `sandbox-api.saspay.me`. Toute autre adresse lève
 * avant le réseau, même si l'adaptateur se trompait.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL TRANCHE
 *
 *   1. que la liste des sessions renvoie notre `metadata` — l'adaptateur s'en
 *      sert pour ne pas créer deux sessions ;
 *   2. dans quel ordre elle les rend — si c'est du plus ancien au plus récent,
 *      le balayage borné à trois pages ne suffira pas chez un gros marchand ;
 *   3. qu'un montant revient en « 2000.00 », et qu'une session annulée se lit
 *      `CANCELLED`.
 *
 * Et en second passage, après un paiement fait à la main :
 *
 *   4. le constat, par l'identifiant et par la référence ;
 *   5. que le `data.id` du webhook est bien le `transaction_id` de la route de
 *      statut — c'est ce qui empêche de compter deux fois. Il le lit dans le
 *      journal de livraison, si un point de réception est configuré dans le
 *      tableau de bord du bac à sable ;
 *   6. ce que vaut `data.type` : la documentation dit `PAIEMENT` à un endroit,
 *      `PAYIN` à un autre.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE SCRIPT N'A ENCORE PARLÉ QU'À UN FAUX
 *
 * Mesuré le 5 décembre 2026, contre un faux `fetch` qui imite les réponses de
 * l'`openapi.json` de SasPay : les deux passages vont au bout, chaque session
 * créée est annulée en sortant, et chaque défaut qu'on lui injecte — une liste
 * sans `metadata`, un journal sans livraison, un `data.id` qui n'est pas le
 * `transaction_id` — sort en `✗` ou en `·`, jamais en `✓`.
 *
 * Ce que vaut l'adaptateur contre le vrai SasPay, seul ce script lancé avec
 * une vraie clé `sk_test_` le dira.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * USAGE (PowerShell)
 *
 *   $env:SASPAY_CLE_SECRETE = "sk_test_…"
 *   npm run bac-a-sable-saspay
 *
 * Pour aller jusqu'au paiement :
 *
 *   $env:SASPAY_GARDER = "1"          # ne pas annuler la session
 *   npm run bac-a-sable-saspay        # ouvrez le lien, payez avec un numéro
 *                                     # qui finit par 0
 *   $env:SASPAY_REFERENCE = "…"; $env:SASPAY_SESSION = "…"
 *   npm run bac-a-sable-saspay        # le second passage
 */
import { fournisseur } from "../dist/encaissement/registre.js";
import { httpParDefaut } from "../dist/http.js";

const CLE = (process.env["SASPAY_CLE_SECRETE"] ?? "").trim();
const GARDER = process.env["SASPAY_GARDER"] === "1";
const REFERENCE_PAYEE = (process.env["SASPAY_REFERENCE"] ?? "").trim();
const SESSION_PAYEE = (process.env["SASPAY_SESSION"] ?? "").trim();

const BASE = "https://sandbox-api.saspay.me/api/v1";

console.log("Ndank — l'adaptateur SasPay, contre le vrai bac à sable de SasPay\n");

if (CLE === "") {
  console.log("SASPAY_CLE_SECRETE absente. Rien n'a été appelé.");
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

// ── le bac à sable, et rien d'autre ────────────────────────────────────────

const http = async (requete) => {
  if (!requete.url.startsWith(`${BASE}/`)) {
    throw new Error(`Refusé avant le réseau : ${requete.url} n'est pas le bac à sable.`);
  }
  return httpParDefaut(requete);
};

/** Un appel brut, pour ce que l'adaptateur ne fait pas : annuler, lister, lire le journal. */
async function brut(methode, chemin) {
  const r = await http({
    methode,
    url: `${BASE}${chemin}`,
    entetes: { Authorization: `Bearer ${CLE}`, Accept: "application/json" },
  });
  let lu = null;
  try {
    lu = JSON.parse(r.corps);
  } catch {
    /* rien */
  }
  const data = lu && typeof lu === "object" && "data" in lu ? lu.data : lu;
  return { statut: r.statut, data };
}

// ── 1. les garde-fous ──────────────────────────────────────────────────────
console.log("▸ Les garde-fous");

const refuse = (identifiants) => {
  try {
    fournisseur("saspay", identifiants, http);
    return false;
  } catch {
    return true;
  }
};

verifier(
  "une clé sk_live_ sans `production` est refusée",
  refuse({ cleSecrete: "sk_live_x", secretWebhook: "x" }),
);
verifier(
  "une clé sk_test_ avec `production` est refusée — elle débiterait pour de vrai",
  refuse({ cleSecrete: "sk_test_x", secretWebhook: "x", production: true }),
);

const sas = fournisseur("saspay", { cleSecrete: CLE, secretWebhook: "inutilisé-ici" }, http);

// ── second passage : un paiement fait à la main ────────────────────────────
if (REFERENCE_PAYEE !== "" && SESSION_PAYEE !== "") {
  console.log(`\n▸ Le paiement de ${REFERENCE_PAYEE}`);

  const parId = await sas.constater(REFERENCE_PAYEE, SESSION_PAYEE);
  console.log(`  statut  : ${JSON.stringify(parId.brut?.statut)}`);
  verifier("par l'identifiant, il est REUSSI", parId.etat === "REUSSI", parId.etat);
  verifier("le montant est relu", parId.montant > 0, String(parId.montant));

  const parReference = await sas.constater(REFERENCE_PAYEE);
  verifier("par la référence seule, il est REUSSI", parReference.etat === "REUSSI", parReference.etat);
  verifier(
    "les deux chemins rendent le même identifiant",
    parReference.identifiantFournisseur === parId.identifiantFournisseur,
    `${parReference.identifiantFournisseur} contre ${parId.identifiantFournisseur}`,
  );

  // Lu le 5 décembre 2026, `openapi.json` de SasPay, `GET /webhook-logs/` :
  // « pas de filtre disponible », une livraison porte `transaction` (l'id de
  // la transaction) et `payload` (le corps envoyé). L'exemple de la doc n'a
  // pas de `metadata` dans son `payload` — d'où les deux façons de chercher.
  console.log("\n▸ Le webhook, dans le journal de livraison");
  const livraisons = [];
  for (let page = 1; page <= 3; page++) {
    const journal = await brut("GET", `/webhook-logs/?page=${page}&page_size=100`);
    const lot = Array.isArray(journal.data?.results)
      ? journal.data.results
      : Array.isArray(journal.data)
        ? journal.data
        : [];
    livraisons.push(...lot);
    if (!journal.data?.next || lot.length === 0) break;
  }
  const parMetadata = livraisons.find(
    (l) => l?.payload?.data?.metadata?.ndank_reference === REFERENCE_PAYEE,
  );
  const parTransaction = livraisons.find(
    (l) => l?.transaction === parId.identifiantFournisseur,
  );
  const la = parMetadata ?? parTransaction;

  if (la === undefined) {
    sauter(
      "data.id contre transaction_id",
      `aucune livraison ne porte cette référence ni cette transaction (${livraisons.length} lues) : ` +
        "configurez un point de réception dans le tableau de bord du bac à sable",
    );
  } else {
    const data = la.payload?.data ?? {};
    console.log(`  trouvée par : ${parMetadata ? "la metadata" : "le champ transaction"}`);
    console.log(`  event       : ${JSON.stringify(la.payload?.event)}`);
    console.log(`  data.type   : ${JSON.stringify(data.type)}`);
    console.log(`  metadata    : ${JSON.stringify(data.metadata)}`);
    console.log(`  amount      : ${JSON.stringify(data.amount)}`);
    verifier(
      "le data.id du webhook est le transaction_id du constat",
      data.id === parId.identifiantFournisseur,
      `${data.id} contre ${parId.identifiantFournisseur}`,
    );
    verifier(
      "le webhook porte notre metadata — sans elle, l'adaptateur l'ignore",
      data.metadata?.ndank_reference === REFERENCE_PAYEE,
      JSON.stringify(data.metadata),
    );
    verifier(
      "son type n'est pas un retrait",
      data.type !== "RETRAIT" && data.type !== "PAYOUT",
      JSON.stringify(data.type),
    );
  }
} else {
  // ── 2. inviter ─────────────────────────────────────────────────────────
  const jour = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const REFERENCE = `${jour}-1-essai${Date.now().toString(36).slice(-6)}`;
  console.log(`\n▸ Référence de ce passage : ${REFERENCE}`);

  const demande = {
    reference: REFERENCE,
    montant: 2000,
    devise: "XOF",
    libelle: "Essai Ndank",
    abonne: { nom: "Essai Ndank", courriel: null, telephone: "+2290197234560" },
    retour: "https://exemple.bj/ndank/retour",
  };

  const creees = [];

  try {
    console.log("\n▸ inviter");
    const invitation = await sas.inviter(demande);
    const id = invitation.identifiantFournisseur;
    creees.push(id);

    console.log(`  session : ${id}`);
    console.log(`  lien    : ${invitation.url}`);
    verifier("il rend un lien", typeof invitation.url === "string" && invitation.url !== "");
    verifier(
      "le lien est celui du checkout de bac à sable",
      invitation.url?.startsWith("https://sandbox-checkout.saspay.me/") === true,
      invitation.url ?? "",
    );
    verifier(
      "l'expiration posée revient",
      invitation.expireLe !== null && invitation.expireLe.getTime() > Date.now(),
      String(invitation.expireLe),
    );

    console.log("\n▸ inviter, une seconde fois — la même référence");
    const seconde = await sas.inviter(demande);
    if (seconde.identifiantFournisseur !== id) creees.push(seconde.identifiantFournisseur);
    verifier(
      "il reprend la session au lieu d'en créer une autre",
      seconde.identifiantFournisseur === id,
      "la liste ne renvoie peut-être pas `metadata` : voir plus bas",
    );

    console.log("\n▸ La liste des sessions");
    const autre = await sas.inviter({ ...demande, reference: `${REFERENCE}b` });
    creees.push(autre.identifiantFournisseur);
    const liste = await brut("GET", "/checkout-sessions/?status=PENDING&page=1&page_size=100");
    const resultats = Array.isArray(liste.data?.results) ? liste.data.results : [];
    const ici = resultats.find((s) => s.id === id);
    console.log(`  metadata relue : ${JSON.stringify(ici?.metadata)}`);
    verifier(
      "la liste renvoie notre metadata",
      ici?.metadata?.ndank_reference === REFERENCE,
      JSON.stringify(ici?.metadata),
    );
    const rangA = resultats.findIndex((s) => s.id === id);
    const rangB = resultats.findIndex((s) => s.id === autre.identifiantFournisseur);
    console.log(
      `  ordre : la plus récente est au rang ${rangB}, l'autre au rang ${rangA} ` +
        `(${rangB < rangA ? "du plus récent au plus ancien" : "du plus ancien au plus récent"})`,
    );

    console.log("\n▸ constater");
    const parId = await sas.constater(REFERENCE, id);
    console.log(`  statut  : ${JSON.stringify(parId.brut?.statut)}`);
    console.log(`  amount  : ${JSON.stringify(parId.brut?.session?.amount)}`);
    verifier("une session ouverte est EN_ATTENTE", parId.etat === "EN_ATTENTE", parId.etat);
    verifier("le montant relu est 2000", parId.montant === 2000, String(parId.montant));

    const parReference = await sas.constater(REFERENCE);
    verifier(
      "par la référence seule, il retrouve la session",
      parReference.brut?.session?.id === id,
      JSON.stringify(parReference.brut?.session?.id),
    );

    if (GARDER) {
      console.log("\n▸ Session gardée ouverte");
      console.log(`  Ouvrez : ${invitation.url}`);
      console.log("  Payez avec un numéro qui finit par 0, puis relancez avec :");
      console.log(`  $env:SASPAY_REFERENCE = "${REFERENCE}"; $env:SASPAY_SESSION = "${id}"`);
      creees.splice(creees.indexOf(id), 1);
    } else {
      console.log("\n▸ annuler, puis constater");
      const annulee = await brut("POST", `/checkout-sessions/${id}/cancel/`);
      verifier("SasPay accepte l'annulation", annulee.statut >= 200 && annulee.statut < 300, String(annulee.statut));
      creees.splice(creees.indexOf(id), 1);
      const apres = await sas.constater(REFERENCE, id);
      verifier("une session annulée est ECHOUE", apres.etat === "ECHOUE", apres.etat);
      sauter("le paiement", "relancez avec SASPAY_GARDER=1 pour le mener à la main");
    }
  } catch (e) {
    echecs += 1;
    console.log(`\n  ✗ ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    for (const id of creees) {
      if (!id) continue;
      const r = await brut("POST", `/checkout-sessions/${id}/cancel/`).catch((e) => ({ statut: String(e) }));
      console.log(`  (session ${id} annulée en sortant : ${r.statut})`);
    }
  }
}

console.log(`\n${passes} vérifiées, ${echecs} en échec, ${sautes} hors de portée.`);
process.exit(echecs === 0 ? 0 : 1);
