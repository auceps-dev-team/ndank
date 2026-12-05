import {
  ErreurFournisseur,
  SignatureInvalide,
  httpParDefaut,
  type Demande,
  type Encaissement,
  type Entetes,
  type EtatEncaissement,
  type Http,
  type Invitation,
  type Issue,
} from "../port";
import { depuisFournisseur, versFournisseur } from "../../devise";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Wave — le premier opérateur direct, et le premier écrit sans aucun appel.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL FAUT SAVOIR AVANT DE S'EN SERVIR
 *
 * **Aucune ligne de ce fichier n'a été éprouvée contre l'API.** Wave ne
 * documente aucun bac à sable : la seule adresse de base est
 * `https://api.wave.com`, et une clé est liée à un vrai portefeuille. L'éprouver
 * demande une clé de production ; ce dépôt n'en a pas.
 *
 * `npm run epreuve-wave` l'éprouvera sans rien payer, le jour où quelqu'un pose
 * une telle clé dans son terminal : il crée une session, la retrouve, la relit,
 * puis l'expire. Le script a lui-même été éprouvé contre un faux Wave, pas
 * contre le vrai.
 *
 * Il a donc été écrit d'après deux sources, et seulement elles :
 *
 *   — la documentation de Wave, lue dans son HTML brut le 5 décembre 2026 :
 *     `docs.wave.com/checkout`, `/webhook`, `/business` ;
 *   — les fiches `afrotools` de Wave (ATSS 1.1), toutes au statut `ready`,
 *     aucune `verified`. Chaque fait repris d'elles a été retrouvé dans les
 *     pages ci-dessus avant d'entrer ici ; ce qui ne l'a pas été est dit comme
 *     tel.
 *
 * C'est l'inverse de lomi., écrit après avoir appelé l'API. Les tests de ce
 * fichier vérifient que l'adaptateur lit ce que **la documentation** dit que
 * Wave envoie — pas ce que Wave envoie. La différence a coûté trois versions à
 * Flutterwave.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL EST
 *
 * Une API de sessions de paiement : on crée une session, Wave rend une adresse
 * `wave_launch_url`, l'abonné l'ouvre et valide dans son application. Le
 * statut se relit par l'identifiant de la session, ou par la référence qu'on a
 * posée dans `client_reference`. Les webhooks sont signés.
 */

// ────────────────────────────────────────────────────────────── les unités ──

/**
 * Wave compte en unités de la devise, et en chaîne de caractères.
 *
 * Lu : tous les exemples de `docs.wave.com/checkout` envoient
 * `"amount": "1000"` avec `"currency": "XOF"`. Le franc CFA n'a pas de
 * décimale : `versFournisseur` est l'identité, et l'on convertit en chaîne.
 */
const DECIMALES_WAVE = 0;

const BASE = "https://api.wave.com";

/**
 * Le franc CFA seulement.
 *
 * Wave sert d'autres pays — la Guinée, l'Ouganda, la Gambie, le Cameroun —
 * mais chaque clé est liée à **un** portefeuille, donc à une devise, et la
 * convention des montants n'a été lue qu'en XOF. Un hôte en GNF ou en UGX
 * devra d'abord la vérifier.
 */
const DEVISES = ["XOF"] as const;

/** La fenêtre de rejeu des webhooks : cinq minutes, comme le demande Wave. */
const DERIVE_MAX_S = 5 * 60;

/** `client_reference` : « up to 255 characters » (lu, `docs.wave.com/checkout`). */
const REFERENCE_MAX = 255;

/**
 * Une session ouverte qui expire dans moins de deux minutes ne vaut pas d'être
 * rendue : l'abonné n'aurait pas le temps d'ouvrir son application.
 */
const MARGE_REPRISE_MS = 2 * 60 * 1000;

export interface ConfigWave {
  /**
   * La clé d'API, `wave_sn_prod_…` dans leurs exemples.
   *
   * Liée à un seul portefeuille : « These keys are bound to a single business
   * wallet and can only interact with it » (lu). Un hôte présent dans deux pays
   * a deux portefeuilles, donc deux clés, donc deux adaptateurs.
   */
  cleApi: string;

  /**
   * Le secret du webhook, donné par Wave à l'enregistrement de l'adresse.
   *
   * Ce n'est pas la clé d'API. Il sert aux deux modes que Wave propose : la
   * signature `Wave-Signature`, et le secret partagé en clair. Voir
   * `lireWebhook`.
   */
  secretWebhook: string;

  /**
   * Le secret de signature des **requêtes**, `wave_sn_AKS_…`, si la clé a été
   * créée avec cette option.
   *
   * L'option est permanente pour une clé : sans ce secret, chaque appel prend
   * un `401 missing-signature`. Sans l'option, laissez ce champ vide.
   */
  secretSignature?: string;

  /**
   * **Obligatoire, et toujours.** Wave ne documente aucun bac à sable : toute
   * clé Wave déplace de l'argent réel. Voir le garde-fou plus bas.
   */
  production?: boolean;

  http?: Http;
}

export const CHAMPS_WAVE = ["cleApi", "secretWebhook"] as const;

// ────────────────────────────────────────────────────────────── les états ──

/**
 * Deux champs, et il faut lire les deux.
 *
 * Lu dans `docs.wave.com/checkout` : `checkout_status` vaut `open`,
 * `complete` ou `expired` ; `payment_status` vaut `processing`, `cancelled`
 * ou `succeeded`. La page des webhooks ajoute `failed` aux deux, dans
 * l'événement d'échec.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * UN ÉCHEC N'EST JAMAIS DÉFINITIF TANT QUE LA SESSION EST OUVERTE
 *
 * « You may receive multiple failures before a success » (lu, page des
 * webhooks). Un solde insuffisant, puis un rechargement, puis un succès : la
 * même session. On rend donc `EN_ATTENTE` sur une session ouverte, quelle que
 * soit la dernière tentative.
 *
 * `complete` avec `cancelled` est traduit en `ECHOUE` d'après la fiche
 * `afrotools` (« means that the payment failed »). La documentation de Wave ne
 * le dit pas en ces termes : elle écrit seulement que `when_completed` est
 * l'heure où la session « either succeeded or expired ». C'est sans risque —
 * `reconcilier` ne donne rien à un `ECHOUE`, il ne retire rien non plus.
 *
 * `REUSSI` exige les deux à la fois. Un `succeeded` sur une session qui ne
 * serait pas `complete` ne s'est jamais lu nulle part : `INCONNU`, et le brut
 * part au journal.
 */
function etatDepuis(
  checkout: string | undefined,
  paiement: string | undefined,
): EtatEncaissement {
  const c = (checkout ?? "").toLowerCase();
  const p = (paiement ?? "").toLowerCase();

  if (p === "succeeded") return c === "complete" ? "REUSSI" : "INCONNU";
  if (c === "expired") return "EXPIRE";
  if (c === "complete" && p === "cancelled") return "ECHOUE";
  if (c === "open" || c === "failed") return "EN_ATTENTE";
  return "INCONNU";
}

// ─────────────────────────────────────────────────────────── l'adaptateur ──

export function wave(config: ConfigWave): Encaissement {
  const http = config.http ?? httpParDefaut;

  /**
   * Le quatrième refus de démarrage du dépôt, et le seul qui ne regarde pas la
   * clé : il n'y a rien à regarder.
   *
   * Flutterwave, lomi. et Bictorys distinguent une clé de test d'une clé de
   * production par un préfixe. Chez Wave, les pages lues — `business`,
   * `checkout`, `webhook` et `payout` le 1er octobre 2026, les trois premières
   * de nouveau le 5 décembre — ne décrivent ni bac à sable, ni mode test, ni
   * autre adresse que celle de production. (« staging » et « test
   * environments » y paraissent, mais pour étiqueter les adresses IP de
   * l'hôte.) **Ce n'est pas la preuve qu'il n'en existe aucun** — seulement
   * qu'aucune page lue n'en parle. En attendant, on traite toute clé Wave comme
   * ce qu'elle est dans les exemples : `wave_sn_prod_…`.
   */
  if (config.production !== true) {
    throw new ErreurFournisseur(
      "wave",
      0,
      "",
      "Wave ne documente aucun bac à sable : toute clé Wave est liée à un vrai " +
        "portefeuille. Activez `production` pour assumer qu'un appel déplace " +
        "de l'argent réel.",
    );
  }

  function signer(corps: string): string {
    const t = Math.floor(Date.now() / 1000).toString();
    const v1 = createHmac("sha256", config.secretSignature!)
      .update(`${t}${corps}`, "utf8")
      .digest("hex");
    return `t=${t},v1=${v1}`;
  }

  async function appeler(
    chemin: string,
    methode: "GET" | "POST",
    corps?: unknown,
  ): Promise<unknown> {
    const brut = corps === undefined ? "" : JSON.stringify(corps);

    const reponse = await http({
      methode,
      url: `${BASE}${chemin}`,
      entetes: {
        Authorization: `Bearer ${config.cleApi}`,
        ...(corps === undefined ? {} : { "Content-Type": "application/json" }),
        // Lu : « For GET requests that have no body, use an empty string as
        // the body when constructing the signature payload. »
        ...(config.secretSignature ? { "Wave-Signature": signer(brut) } : {}),
      },
      corps: corps === undefined ? undefined : brut,
    });

    let lu: unknown;
    try {
      lu = JSON.parse(reponse.corps);
    } catch {
      throw new ErreurFournisseur(
        "wave",
        reponse.statut,
        reponse.corps.slice(0, 200),
        "wave a répondu autre chose que du JSON",
      );
    }

    if (reponse.statut >= 200 && reponse.statut < 300) return lu;

    const erreur = (lu ?? {}) as Record<string, unknown>;
    const code = typeof erreur["code"] === "string" ? erreur["code"] : "";
    const message = typeof erreur["message"] === "string" ? erreur["message"] : "";

    throw new ErreurFournisseur(
      "wave",
      reponse.statut,
      reponse.corps.slice(0, 300),
      expliquer(reponse.statut, code, message),
    );
  }

  /** Toutes les sessions qui portent notre référence. */
  async function chercher(
    reference: string,
  ): Promise<Array<Record<string, unknown>>> {
    const lu = (await appeler(
      `/v1/checkout/sessions/search?client_reference=${encodeURIComponent(reference)}`,
      "GET",
    )) as Record<string, unknown>;

    const resultat = lu["result"];
    return Array.isArray(resultat)
      ? (resultat as Array<Record<string, unknown>>)
      : [];
  }

  return {
    nom: "wave",
    devises: DEVISES,

    /**
     * Crée une session de paiement, ou rend celle qui sert encore.
     *
     * ════════════════════════════════════════════════════════════════════════
     * ON CHERCHE AVANT DE CRÉER, ET C'EST LE POINT
     *
     * La référence de versement est **stable sur tout le cycle** — c'est ce qui
     * empêche de compter deux fois. L'abonné qui abandonne à neuf heures et
     * revient à midi présente donc la même référence.
     *
     * Or Wave ne documente aucun en-tête d'idempotence sur la création d'une
     * session (lu : la page `checkout` n'en parle pas ; la question est
     * ouverte dans la fiche `afrotools`). Et une session expire — trente
     * minutes par défaut d'après la fiche ; la page de Wave montre seulement
     * `when_expires`, sans durée.
     *
     * C'est exactement le cas de lomi., et la même réparation : on cherche par
     * `client_reference` avant de créer.
     *
     *   — une session déjà payée     → on ne crée rien, on le dit ;
     *   — une session encore ouverte → on la rend, si elle porte le même
     *                                  montant et ne va pas expirer dans les
     *                                  deux minutes ;
     *   — sinon                      → une nouvelle.
     *
     * Le montant compte : entre neuf heures et midi, le prix a pu changer, et
     * l'ancienne session ferait payer l'ancien tarif.
     */
    async inviter(demande: Demande): Promise<Invitation> {
      if (demande.reference.length > REFERENCE_MAX) {
        throw new ErreurFournisseur(
          "wave",
          0,
          demande.reference.slice(0, 60),
          `Wave limite client_reference à ${REFERENCE_MAX} caractères.`,
        );
      }

      // Lu : « You must provide a fully-qualified address using https as the
      // scheme. » Le dire ici coûte moins qu'un aller-retour refusé.
      if (!demande.retour.startsWith("https://")) {
        throw new ErreurFournisseur(
          "wave",
          0,
          demande.retour,
          "Wave exige une adresse de retour en https.",
        );
      }

      const existantes = await chercher(demande.reference);

      const payee = existantes.find(
        (s) => etatDepuis(s["checkout_status"] as string, s["payment_status"] as string) === "REUSSI",
      );
      if (payee !== undefined) {
        // Rien à payer une seconde fois. Sans adresse, le routeur affiche une
        // page d'attente qui relit l'état — et le trouvera réglé.
        return {
          reference: demande.reference,
          identifiantFournisseur: (payee["id"] as string) ?? null,
          url: null,
          instruction: "Ce paiement a déjà été reçu par Wave.",
          etat: "REUSSI",
          expireLe: null,
        };
      }

      const entier = versFournisseur(demande.montant, demande.devise, DECIMALES_WAVE);
      const montant = String(entier);

      const encoreOuverte = existantes.find((s) => {
        if (s["checkout_status"] !== "open") return false;
        if (typeof s["wave_launch_url"] !== "string") return false;
        // Le prix a pu changer depuis : une session ouverte à l'ancien montant
        // ferait payer l'abonné à l'ancien tarif. On en ouvre une autre.
        if (lireMontant(s["amount"]) !== entier || s["currency"] !== demande.devise) {
          return false;
        }
        const expire = Date.parse(String(s["when_expires"] ?? ""));
        return Number.isFinite(expire) && expire - Date.now() > MARGE_REPRISE_MS;
      });
      if (encoreOuverte !== undefined) {
        return lireInvitation(demande.reference, encoreOuverte);
      }

      const creee = (await appeler("/v1/checkout/sessions", "POST", {
        amount: montant,
        currency: demande.devise,
        client_reference: demande.reference,
        success_url: demande.retour,
        error_url: demande.retour,
        // `restrict_payer_mobile` existe, et protège des arnaques. On ne le
        // pose pas : quelqu'un d'autre peut payer pour l'abonné, et un numéro
        // mal formé ferait échouer une session que rien n'empêchait d'aboutir.
      })) as Record<string, unknown>;

      return lireInvitation(demande.reference, creee);
    },

    /**
     * Relit l'état d'un paiement.
     *
     * Avec l'identifiant de la session, un appel. Sans lui — c'est le cas de
     * l'abonné qui revient de la page de paiement avec `?ref=` pour tout
     * bagage — on cherche par `client_reference`.
     *
     * ════════════════════════════════════════════════════════════════════════
     * UNE RÉFÉRENCE, PLUSIEURS SESSIONS
     *
     * Puisque `inviter` en crée une nouvelle quand l'ancienne a expiré, une
     * même référence peut en porter plusieurs. On rend celle qui a réussi s'il
     * y en a une, sinon la plus récente. Et quand la session nommée est morte,
     * on regarde ses sœurs : l'abonné a peut-être payé la suivante.
     */
    async constater(
      reference: string,
      identifiantFournisseur?: string | null,
    ): Promise<Issue> {
      if (identifiantFournisseur != null && identifiantFournisseur !== "") {
        const session = (await appeler(
          `/v1/checkout/sessions/${encodeURIComponent(identifiantFournisseur)}`,
          "GET",
        )) as Record<string, unknown>;

        const issue = lireSession(reference, session, session);
        if (issue.etat === "REUSSI" || issue.etat === "EN_ATTENTE") return issue;

        const soeur = choisir(reference, await chercher(reference));
        return soeur?.etat === "REUSSI" ? soeur : issue;
      }

      return (
        choisir(reference, await chercher(reference)) ?? {
          reference,
          etat: "EN_ATTENTE",
          montant: 0,
          devise: "XOF",
          identifiantFournisseur: null,
          regleLe: null,
          brut: null,
        }
      );
    },

    /**
     * Lit un webhook, et refuse ce qui n'est pas authentifié.
     *
     * ════════════════════════════════════════════════════════════════════════
     * DEUX MODES, CHOISIS À L'ENREGISTREMENT, ET ILS NE SE VALENT PAS
     *
     * Lu le 5 décembre 2026, `docs.wave.com/webhook` :
     *
     *   Signing Secret   Wave-Signature: t=<secondes>,v1=<hex>[,v1=<hex>]
     *                    HMAC-SHA256 de `${t}${corps brut}` — « recommended »
     *   Shared Secret    Authorization: Bearer <secret>, en clair
     *
     * Le premier lie le corps et protège du rejeu : on refuse au-delà de cinq
     * minutes, comme Wave le demande. Plusieurs `v1=` peuvent arriver « during
     * key rotation » : un seul suffit.
     *
     * Le second ne prouve que la connaissance du secret, comme le repli de
     * Bictorys ou le `verif-hash` de Flutterwave. Un montant réécrit en route
     * passerait. On l'accepte, parce que refuser un mode que Wave propose
     * rejetterait tous les paiements d'un hôte qui l'a choisi ; c'est la
     * réconciliation qui protège, comme ailleurs.
     *
     * ════════════════════════════════════════════════════════════════════════
     * L'ÉVÉNEMENT D'ÉCHEC NE PORTE PAS NOTRE RÉFÉRENCE
     *
     * L'exemple de `checkout.session.payment_failed` ne contient que `id`,
     * `payment_status`, `checkout_status` et `last_payment_error` — ni
     * `client_reference`, ni montant. Et un échec n'est pas définitif. On
     * l'ignore donc poliment : la session reste ouverte, la relance suit son
     * cours.
     */
    lireWebhook(corps: string, entetes: Entetes): Issue | null {
      if (!verifierWave(corps, entetes, config.secretWebhook)) {
        throw new SignatureInvalide("wave");
      }

      let evenement: Record<string, unknown>;
      try {
        evenement = JSON.parse(corps) as Record<string, unknown>;
      } catch {
        throw new ErreurFournisseur(
          "wave",
          0,
          corps.slice(0, 200),
          "Webhook authentifié mais illisible",
        );
      }

      if (evenement["type"] !== "checkout.session.completed") return null;

      const session = (evenement["data"] ?? {}) as Record<string, unknown>;
      const reference = session["client_reference"];
      if (typeof reference !== "string" || reference === "") return null;

      return lireSession(reference, session, evenement);
    },
  };
}

// ──────────────────────────────────────────────────────────── les erreurs ──

/**
 * Les codes qui demandent un geste précis, dits en clair.
 *
 * Tous lus dans le tableau des erreurs d'authentification de
 * `docs.wave.com/checkout` et `/business`, le 5 décembre 2026.
 */
function expliquer(statut: number, code: string, message: string): string {
  const dit = `Wave a répondu ${statut}${code ? ` ${code}` : ""}${message ? ` : ${message}` : ""}`;

  switch (code) {
    case "ip-not-allowed":
      return (
        `${dit}. L'adresse IP de ce serveur n'est pas sur la liste blanche de ` +
        "l'API. Attention : cette liste s'active dès la première adresse ajoutée " +
        "et ne se désactive plus depuis le portail — « Contact your Wave " +
        "account manager if you need to turn it off »."
      );
    case "missing-signature":
      return (
        `${dit}. Cette clé a été créée avec la signature des requêtes : ` +
        "renseignez `secretSignature` (wave_sn_AKS_…)."
      );
    case "invalid-signature":
    case "expired-signature-timestamp":
    case "invalid-signature-timestamp":
      return (
        `${dit}. Vérifiez \`secretSignature\`, et l'horloge du serveur : Wave ` +
        "refuse un horodatage de plus de cinq minutes, ou de plus de trente " +
        "secondes dans le futur."
      );
    case "no-matching-api-key":
    case "api-key-revoked":
      return `${dit}. Vérifiez \`cleApi\`.`;
    default:
      return dit;
  }
}

// ──────────────────────────────────────────────────────────── les lectures ──

/** Ce qu'on tire d'une session fraîchement créée ou retrouvée. */
function lireInvitation(
  reference: string,
  session: Record<string, unknown>,
): Invitation {
  const url = session["wave_launch_url"];

  if (typeof url !== "string" || url === "") {
    throw new ErreurFournisseur(
      "wave",
      0,
      JSON.stringify(session).slice(0, 200),
      "Wave a rendu une session sans wave_launch_url. Sans elle, il n'y a " +
        "nulle part où envoyer l'abonné.",
    );
  }

  const expire = Date.parse(String(session["when_expires"] ?? ""));

  return {
    reference,
    identifiantFournisseur: (session["id"] as string) ?? null,
    // Lu : à ouvrir dans le navigateur de l'abonné, jamais dans une vue web
    // intégrée — la bascule vers l'application Wave n'y fonctionne pas. Le
    // routeur redirige ; c'est ce qu'il faut.
    url,
    instruction: null,
    etat: "EN_ATTENTE",
    expireLe: Number.isFinite(expire) ? new Date(expire) : null,
  };
}

/**
 * Un montant Wave, en unités entières du franc CFA — ou `null`.
 *
 * Une chaîne, pas un nombre. Lu le 5 décembre 2026, `docs.wave.com/checkout` :
 * « Decimal places are not allowed for XOF currency amounts », mais la règle
 * générale des montants, juste au-dessus, admet « between zero and two decimal
 * places » et « trailing zeroes ». On lit donc « 2000 » et « 2000.00 », et rien
 * d'autre : « 2000.50 » n'est pas un montant en XOF.
 *
 * Ce qui ne se lit pas rend `null`, que l'appelant traduit en zéro — et
 * `reconcilier` fait d'un zéro un incident plutôt qu'un crédit (garde testée
 * depuis la 0.24.4). Refuser « 2000.00 » aurait fait la même chose à un abonné
 * qui a payé : c'est pour cela qu'on l'accepte.
 */
function lireMontant(brut: unknown): number | null {
  if (typeof brut !== "string") return null;
  const m = /^(\d+)(?:\.0{1,2})?$/.exec(brut.trim());
  return m ? Number.parseInt(m[1]!, 10) : null;
}

/** Ce qu'on tire d'une session, qu'elle vienne d'un GET ou d'un webhook. */
function lireSession(
  reference: string,
  s: Record<string, unknown>,
  brut: unknown,
): Issue {
  const devise = (s["currency"] as string) ?? "XOF";
  const etat = etatDepuis(
    s["checkout_status"] as string | undefined,
    s["payment_status"] as string | undefined,
  );

  const lu = lireMontant(s["amount"]) ?? 0;

  const quand = Date.parse(String(s["when_completed"] ?? ""));

  return {
    reference,
    etat,
    montant: depuisFournisseur(lu, devise, DECIMALES_WAVE),
    devise,
    identifiantFournisseur: (s["id"] as string) ?? null,
    regleLe: etat === "REUSSI" && Number.isFinite(quand) ? new Date(quand) : null,
    brut,
  };
}

/** Parmi les sessions d'une référence : celle qui a réussi, sinon la dernière. */
function choisir(
  reference: string,
  sessions: Array<Record<string, unknown>>,
): Issue | null {
  if (sessions.length === 0) return null;

  const lues = sessions.map((s) => ({ s, issue: lireSession(reference, s, s) }));
  const reussie = lues.find((l) => l.issue.etat === "REUSSI");
  if (reussie !== undefined) return reussie.issue;

  const quand = (s: Record<string, unknown>): number => {
    const t = Date.parse(String(s["when_created"] ?? ""));
    return Number.isFinite(t) ? t : 0;
  };

  return lues.reduce((a, b) => (quand(b.s) > quand(a.s) ? b : a)).issue;
}

// ─────────────────────────────────────────────────────────── la signature ──

/**
 * Vérifie l'authenticité d'un webhook Wave, dans l'un ou l'autre mode.
 *
 * Voir `lireWebhook` pour ce que chacun vaut.
 */
export function verifierWave(
  corps: string,
  entetes: Entetes,
  secret: string,
  maintenant: Date = new Date(),
): boolean {
  if (secret === "") return false;

  const lire = (nom: string): string =>
    entetes[nom] ?? entetes[nom.toLowerCase()] ?? "";

  const signature = lire("wave-signature");

  if (signature !== "") {
    let t = "";
    const v1: string[] = [];

    for (const morceau of signature.split(",")) {
      const egal = morceau.indexOf("=");
      if (egal === -1) continue;
      const cle = morceau.slice(0, egal).trim();
      const valeur = morceau.slice(egal + 1).trim();
      if (cle === "t") t = valeur;
      else if (cle === "v1") v1.push(valeur);
    }

    if (!/^\d+$/.test(t) || v1.length === 0) return false;

    // Sans cette borne, un webhook capté une fois se rejouerait indéfiniment.
    const pose = Number.parseInt(t, 10);
    if (Math.abs(Math.floor(maintenant.getTime() / 1000) - pose) > DERIVE_MAX_S) {
      return false;
    }

    const attendu = createHmac("sha256", secret)
      .update(`${t}${corps}`, "utf8")
      .digest("hex");

    return v1.some((recu) => egales(recu, attendu));
  }

  // Le second mode : le secret en clair. Il ne prouve rien du corps.
  const autorisation = lire("authorization");
  return autorisation !== "" && egales(autorisation, `Bearer ${secret}`);
}

/** Comparaison à durée constante ; une longueur fausse est une valeur fausse. */
function egales(recu: string, attendu: string): boolean {
  try {
    return timingSafeEqual(Buffer.from(recu, "utf8"), Buffer.from(attendu, "utf8"));
  } catch {
    return false;
  }
}
