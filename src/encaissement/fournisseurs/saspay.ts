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
import { depuisFournisseur, exposant, versFournisseur } from "../../devise";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * SasPay — un agrégateur qui sert dix-huit pays, d'un seul contrat.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL FAUT SAVOIR AVANT DE S'EN SERVIR
 *
 * **Aucune ligne de ce fichier n'a été éprouvée contre l'API.** SasPay a un
 * vrai bac à sable, mais ce dépôt n'y a pas de compte. Il a été écrit d'après
 * deux sources :
 *
 *   — la documentation de SasPay, lue le 5 décembre 2026 dans ses pages
 *     Markdown et dans `docs.saspay.me/api-reference/openapi.json` :
 *     introduction, sandbox, checkout (création, statut), webhooks, formats ;
 *   — les fiches `afrotools` de SasPay, au statut `verified`, et le code de
 *     l'intégration qui les a vérifiées (`afrotools/examples`, `shop-senegal`,
 *     commit `b6f0e4b`). Ce que nous en reprenons est dit comme tel : c'est
 *     mesuré par quelqu'un d'autre, pas par nous.
 *
 * `npm run bac-a-sable-saspay` l'éprouvera avec une clé `sk_test_` : le compte
 * de bac à sable s'ouvre sans KYC, et SasPay l'approuve « immédiatement ».
 *
 * ════════════════════════════════════════════════════════════════════════════
 * C'EST L'ADRESSE QUI CHOISIT L'ENVIRONNEMENT, PAS LA CLÉ
 *
 * Le piège le plus coûteux de ce fournisseur, et il est écrit en toutes
 * lettres. Lu le 5 décembre 2026, `docs.saspay.me/sandbox` :
 *
 *   « Le bascule sandbox/production se fait par l'URL de base appelée
 *     (sandbox-api.saspay.me contre api.saspay.me), jamais par le préfixe
 *     sk_test_/sk_live_ de la clé. [...] Une clé marquée sk_test_ appelée sur
 *     api.saspay.me (production) y traite de l'argent réel. »
 *
 * Et ce n'est pas théorique : la fiche `afrotools` de `create_checkout_session`
 * rapporte un paiement par carte **débité pour de vrai** avec une clé `sk_test_`
 * sur `api.saspay.me`, le 1er novembre 2026.
 *
 * L'adaptateur tire donc l'adresse de `production`, jamais de la clé, et refuse
 * de démarrer quand le préfixe de la clé contredit le drapeau — dans un sens
 * comme dans l'autre.
 */

// ────────────────────────────────────────────────────────────── les unités ──

/**
 * SasPay compte en unités majeures, en chaîne, avec deux décimales.
 *
 * Lu : « Montants : chaînes décimales ("2500.00"), jamais de flottants », et
 * tous les exemples en XOF portent `.00`. On passe donc par des centièmes
 * entiers — deux décimales pour toute devise — puis on écrit la chaîne.
 */
const DECIMALES_SASPAY = 2;

const LIVE = "https://api.saspay.me/api/v1";
const BAC_A_SABLE = "https://sandbox-api.saspay.me/api/v1";

/**
 * Les devises de son catalogue.
 *
 * Lu le 5 décembre 2026, `docs.saspay.me/api-reference/reference/formats`,
 * tableau « Catalogue » : dix-huit pays, douze devises. La carte et la crypto
 * y sont « USD uniquement », avec conversion automatique : on ne les déclare
 * pas, parce que l'abonné les choisit sur la page de SasPay, pas nous.
 */
const DEVISES = [
  "XOF",
  "XAF",
  "CDF",
  "GHS",
  "GNF",
  "KES",
  "MWK",
  "NGN",
  "RWF",
  "TZS",
  "UGX",
  "ZMW",
] as const;

/**
 * L'indicatif téléphonique, vers le code pays qui présélectionne la page.
 *
 * Même tableau. `country` est facultatif : un numéro qu'on ne reconnaît pas
 * laisse simplement l'abonné choisir son pays.
 */
const PAYS: Readonly<Record<string, string>> = {
  "226": "BF",
  "229": "BJ",
  "243": "CD",
  "225": "CI",
  "237": "CM",
  "233": "GH",
  "224": "GN",
  "254": "KE",
  "223": "ML",
  "265": "MW",
  "227": "NE",
  "234": "NG",
  "250": "RW",
  "221": "SN",
  "228": "TG",
  "255": "TZ",
  "256": "UG",
  "260": "ZM",
};

/** La fenêtre de rejeu des webhooks : cinq minutes, comme le demande SasPay. */
const DERIVE_MAX_S = 5 * 60;

/** On ne rend pas une session qui expire dans les deux minutes. */
const MARGE_REPRISE_MS = 2 * 60 * 1000;

/** Une session vit un jour : assez pour payer, pas assez pour traîner. */
const VALIDITE_MS = 24 * 60 * 60 * 1000;

/** Le balayage des sessions est borné : trois pages de cent par statut. */
const PAGES_MAX = 3;

export interface ConfigSaspay {
  /** `sk_test_…` pour le bac à sable, `sk_live_…` pour la production. */
  cleSecrete: string;

  /**
   * Le `signing_secret` du point de réception.
   *
   * Lu : il ne s'affiche **qu'une fois**, à la création ou à la rotation, et
   * ne se relit jamais par l'API. Le perdre, c'est en définir un nouveau
   * depuis le tableau de bord.
   */
  secretWebhook: string;

  /** Assumer qu'un appel déplace de l'argent réel. Choisit aussi l'adresse. */
  production?: boolean;

  http?: Http;
}

export const CHAMPS_SASPAY = ["cleSecrete", "secretWebhook"] as const;

// ────────────────────────────────────────────────────────────── les états ──

/**
 * Deux statuts, celui de la session et celui de sa transaction.
 *
 * Lu dans l'OpenAPI : une session vaut `PENDING`, `PAID`, `EXPIRED` ou
 * `CANCELLED` ; une transaction `PENDING`, `SUCCESS`, `FAILED` ou `CANCELLED`.
 * La fiche `afrotools` de la route de statut le dit sans détour : « `success:
 * true` only means the call worked ».
 *
 * `REUSSI` exige `PAID` **et** `SUCCESS`. Un `PAID` sans transaction réussie
 * ne s'est jamais lu nulle part : `INCONNU`, et le brut part au journal.
 *
 * Une session `PENDING` reste `EN_ATTENTE` quel que soit l'état de sa dernière
 * tentative. Lu, page de création : après un échec, « le client voit un
 * bouton "Réessayer" sur place ». La même session peut donc encore aboutir.
 *
 * `CANCELLED` devient `ECHOUE` : rien n'a été payé, et `reconcilier` ne donne
 * rien à un `ECHOUE` — il ne retire rien non plus.
 */
function etatDepuis(
  session: unknown,
  transaction: unknown,
): EtatEncaissement {
  const s = typeof session === "string" ? session.toUpperCase() : "";
  const t = typeof transaction === "string" ? transaction.toUpperCase() : "";

  if (s === "PAID") return t === "SUCCESS" ? "REUSSI" : "INCONNU";
  if (s === "PENDING") return "EN_ATTENTE";
  if (s === "EXPIRED") return "EXPIRE";
  if (s === "CANCELLED") return "ECHOUE";
  return "INCONNU";
}

// ─────────────────────────────────────────────────────────── l'adaptateur ──

type Objet = Record<string, unknown>;

export function saspay(config: ConfigSaspay): Encaissement {
  const http = config.http ?? httpParDefaut;
  const production = config.production === true;
  const base = production ? LIVE : BAC_A_SABLE;

  /**
   * Le cinquième refus de démarrage du dépôt, et le seul qui regarde la clé
   * **et** l'adresse : chez SasPay, l'une ne dit rien de l'autre.
   */
  if (production && !config.cleSecrete.startsWith("sk_live_")) {
    throw new ErreurFournisseur(
      "saspay",
      0,
      "",
      "En production, SasPay attend une clé sk_live_. Une clé sk_test_ " +
        "envoyée à api.saspay.me y traite de l'argent réel, d'après leur " +
        "propre documentation : ce n'est pas un essai, c'est une erreur de " +
        "configuration.",
    );
  }

  if (!production && !config.cleSecrete.startsWith("sk_test_")) {
    throw new ErreurFournisseur(
      "saspay",
      0,
      "",
      "Sans `production`, SasPay appelle son bac à sable, qui attend une clé " +
        "sk_test_. Une clé sk_live_ demande `production: true` : on ne part " +
        "pas en production par accident.",
    );
  }

  async function appeler(
    chemin: string,
    methode: "GET" | "POST",
    corps?: unknown,
  ): Promise<{ statut: number; lu: Objet }> {
    const reponse = await http({
      methode,
      url: `${base}${chemin}`,
      entetes: {
        Authorization: `Bearer ${config.cleSecrete}`,
        Accept: "application/json",
        ...(corps === undefined ? {} : { "Content-Type": "application/json" }),
      },
      corps: corps === undefined ? undefined : JSON.stringify(corps),
    });

    let lu: unknown;
    try {
      lu = reponse.corps === "" ? {} : JSON.parse(reponse.corps);
    } catch {
      throw new ErreurFournisseur(
        "saspay",
        reponse.statut,
        reponse.corps.slice(0, 200),
        "SasPay a répondu autre chose que du JSON",
      );
    }

    const objet = (lu ?? {}) as Objet;

    if (reponse.statut >= 200 && reponse.statut < 300 && objet["success"] !== false) {
      // L'enveloppe `{ success, data, code }` est annoncée pour toutes les
      // réponses, mais les exemples de l'OpenAPI montrent des objets nus. On
      // lit `data` quand il y est, l'objet sinon.
      const data = objet["data"];
      return {
        statut: reponse.statut,
        lu: data !== null && typeof data === "object" && !Array.isArray(data)
          ? (data as Objet)
          : Array.isArray(data)
            ? { results: data }
            : objet,
      };
    }

    throw new ErreurFournisseur(
      "saspay",
      reponse.statut,
      reponse.corps.slice(0, 300),
      expliquer(reponse.statut, objet),
    );
  }

  /**
   * Toutes les sessions qui portent notre référence, payées puis ouvertes.
   *
   * ════════════════════════════════════════════════════════════════════════
   * UN BALAYAGE, PARCE QU'IL N'Y A PAS DE RECHERCHE
   *
   * Lu dans l'OpenAPI : la liste des sessions ne se filtre que par `status` et
   * `currency`, et se pagine par numéro de page. Ni référence, ni métadonnée.
   * On pose donc `metadata.ndank_reference` à la création, et on relit.
   *
   * **L'ordre de la liste n'est pas documenté.** Si elle va du plus récent au
   * plus ancien, trois pages suffisent largement. Si elle va dans l'autre
   * sens, une session récente peut tomber au-delà, chez un marchand qui a
   * payé plus de trois cents sessions. Le webhook reste alors le chemin qui
   * conclut. C'est la première chose que le bac à sable doit trancher.
   */
  async function chercher(reference: string): Promise<Objet[]> {
    const trouvees: Objet[] = [];

    for (const statut of ["PAID", "PENDING"]) {
      for (let page = 1; page <= PAGES_MAX; page++) {
        const q = new URLSearchParams({
          status: statut,
          page: String(page),
          page_size: "100",
        });

        const { lu } = await appeler(`/checkout-sessions/?${q.toString()}`, "GET");
        const liste = Array.isArray(lu["results"]) ? (lu["results"] as Objet[]) : [];

        for (const s of liste) {
          const meta = s["metadata"] as Objet | null | undefined;
          if (meta?.["ndank_reference"] === reference) trouvees.push(s);
        }

        if (!lu["next"] || liste.length === 0) break;
      }
    }

    return trouvees;
  }

  /**
   * Le statut frais d'une session, ou `null` si SasPay ne la connaît pas.
   *
   * Lu : cette route « revérifie toujours l'état réel côté gateway avant de
   * répondre ». La liste, elle, rend l'état mémorisé.
   */
  async function statut(id: string): Promise<Objet | null> {
    try {
      const { lu } = await appeler(
        `/checkout-sessions/${encodeURIComponent(id)}/status/`,
        "GET",
      );
      return lu;
    } catch (e) {
      if (e instanceof ErreurFournisseur && e.statut === 404) return null;
      throw e;
    }
  }

  /** Ce qu'on rend d'une session, une fois son statut frais en main. */
  function issueDe(reference: string, session: Objet, frais: Objet): Issue {
    const etat = etatDepuis(frais["status"], frais["transaction_status"]);
    const devise = typeof session["currency"] === "string" ? session["currency"] : "XOF";
    const paye = Date.parse(String(session["paid_at"] ?? ""));

    return {
      reference,
      etat,
      montant: lireMontant(session["amount"], devise) ?? 0,
      devise,
      // Voir `lireWebhook` : c'est l'identifiant de la **transaction** qui
      // déduplique, parce que c'est le seul que le webhook porte.
      identifiantFournisseur:
        etat === "REUSSI" && typeof frais["transaction_id"] === "string"
          ? frais["transaction_id"]
          : typeof session["id"] === "string"
            ? session["id"]
            : null,
      regleLe: etat === "REUSSI" && Number.isFinite(paye) ? new Date(paye) : null,
      brut: { session, statut: frais },
    };
  }

  return {
    nom: "saspay",
    devises: DEVISES,

    /**
     * Crée une session de checkout, ou rend celle qui sert encore.
     *
     * ════════════════════════════════════════════════════════════════════════
     * PAS D'IDEMPOTENCE SUR CETTE ROUTE
     *
     * Lu, page de création : « `Idempotency-Key` n'est pas pris en charge sur
     * cet endpoint — un double-clic ou un retry réseau peut créer deux
     * sessions distinctes. » Sans conséquence tant que personne ne paie les
     * deux — et c'est précisément ce qu'on veut empêcher.
     *
     * On cherche donc avant de créer, comme pour lomi. et Wave :
     *
     *   — une session déjà payée     → on ne crée rien, on le dit ;
     *   — une session encore ouverte → on la rend, si elle porte le même
     *                                  montant et ne va pas expirer ;
     *   — sinon                      → une nouvelle, qui expire dans un jour.
     *
     * ════════════════════════════════════════════════════════════════════════
     * LE COURRIEL ET LE NOM SONT EXIGÉS
     *
     * `customer_email` et `customer_name` sont requis. Un abonné Ndank peut
     * n'avoir ni l'un ni l'autre : on reprend le repli de Flutterwave, une
     * adresse qui dit qu'il n'y en a pas. **Non vérifié chez SasPay** : leur
     * validation pourrait la refuser.
     */
    async inviter(demande: Demande): Promise<Invitation> {
      if (!(DEVISES as readonly string[]).includes(demande.devise)) {
        throw new ErreurFournisseur(
          "saspay",
          0,
          demande.devise,
          `SasPay ne sert pas le ${demande.devise}. Devises : ${DEVISES.join(", ")}.`,
        );
      }

      const existantes = await chercher(demande.reference);

      const payee = existantes.find(
        (s) => String(s["status"]).toUpperCase() === "PAID",
      );
      if (payee !== undefined) {
        return {
          reference: demande.reference,
          identifiantFournisseur: typeof payee["id"] === "string" ? payee["id"] : null,
          url: null,
          instruction: "Ce paiement a déjà été reçu par SasPay.",
          etat: "REUSSI",
          expireLe: null,
        };
      }

      const ouverte = existantes.find((s) => {
        if (String(s["status"]).toUpperCase() !== "PENDING") return false;
        if (typeof s["checkout_url"] !== "string" || s["checkout_url"] === "") return false;
        if (s["currency"] !== demande.devise) return false;
        // Le prix a pu changer : l'ancienne session ferait payer l'ancien tarif.
        if (lireMontant(s["amount"], demande.devise) !== demande.montant) return false;
        if (s["expires_at"] === null || s["expires_at"] === undefined) return true;
        const expire = Date.parse(String(s["expires_at"]));
        return Number.isFinite(expire) && expire - Date.now() > MARGE_REPRISE_MS;
      });
      if (ouverte !== undefined) return lireInvitation(demande.reference, ouverte);

      const pays = paysDe(demande.abonne.telephone);
      const nom = demande.abonne.nom?.trim() || "Abonné";
      const courriel =
        demande.abonne.courriel ??
        `${(demande.abonne.telephone ?? demande.reference).replace(/\D/g, "") || "abonne"}@sans-adresse.ndank`;

      const { lu } = await appeler("/checkout-sessions/", "POST", {
        amount: versSaspay(demande.montant, demande.devise),
        currency: demande.devise,
        description: demande.libelle,
        customer_email: courriel,
        customer_name: nom,
        ...(demande.abonne.telephone ? { customer_phone: demande.abonne.telephone } : {}),
        ...(pays ? { country: pays } : {}),
        return_url: demande.retour,
        metadata: { ndank_reference: demande.reference },
        expires_at: new Date(Date.now() + VALIDITE_MS).toISOString(),
      });

      return lireInvitation(demande.reference, lu);
    },

    /**
     * Relit l'état d'un paiement.
     *
     * Avec l'identifiant de la session, deux appels : le statut frais, puis
     * le détail, qui seul porte le montant. Lu, et c'est la leçon de Bictorys :
     * la route de statut rend `{id, slug, status, transaction_*}` **sans
     * montant**. Un succès sans montant deviendrait un incident.
     *
     * Sans identifiant — le cas du routeur, qui n'a que `?ref=` —, on balaie
     * les sessions par référence, puis on relit le statut frais de la
     * meilleure : la payée, sinon la plus récente.
     *
     * Rien trouvé n'est pas un échec : `EN_ATTENTE`, et la relance suit son
     * cours.
     */
    async constater(
      reference: string,
      identifiantFournisseur?: string | null,
    ): Promise<Issue> {
      if (identifiantFournisseur != null && identifiantFournisseur !== "") {
        const frais = await statut(identifiantFournisseur);
        // Un 404 : ce n'était pas un identifiant de session — peut-être celui
        // d'une transaction, venu d'un webhook. On retombe sur la référence.
        if (frais !== null) {
          const { lu: session } = await appeler(
            `/checkout-sessions/${encodeURIComponent(identifiantFournisseur)}/`,
            "GET",
          );
          return issueDe(reference, session, frais);
        }
      }

      const sessions = await chercher(reference);
      const quand = (s: Objet): number => {
        const t = Date.parse(String(s["created_at"] ?? ""));
        return Number.isFinite(t) ? t : 0;
      };

      const choisie =
        sessions.find((s) => String(s["status"]).toUpperCase() === "PAID") ??
        (sessions.length > 0
          ? sessions.reduce((a, b) => (quand(b) > quand(a) ? b : a))
          : undefined);

      if (choisie !== undefined && typeof choisie["id"] === "string") {
        const frais = await statut(choisie["id"]);
        if (frais !== null) return issueDe(reference, choisie, frais);
      }

      return {
        reference,
        etat: "EN_ATTENTE",
        montant: 0,
        devise: "XOF",
        identifiantFournisseur: null,
        regleLe: null,
        brut: null,
      };
    },

    /**
     * Lit un webhook, et refuse ce qui n'est pas signé.
     *
     * ════════════════════════════════════════════════════════════════════════
     * UNE VRAIE SIGNATURE, ET TOUJOURS ACTIVE
     *
     * Lu, page des webhooks : `X-Webhook-Signature` est le HMAC-SHA256, en hexa
     * minuscule, de `${X-Webhook-Timestamp}.${corps brut}`. Elle lie le corps
     * **et** l'horodatage ; on refuse au-delà de cinq minutes, comme ils le
     * demandent. Pas de repli en clair, pas d'option à activer. Bictorys et
     * Wave signent de la même façon, mais pas toujours : chez Bictorys, la
     * signature est désactivée par défaut ; chez Wave, l'hôte peut lui
     * préférer un secret en clair.
     *
     * ════════════════════════════════════════════════════════════════════════
     * LE WEBHOOK NE PORTE NI LA SESSION, NI NOTRE RÉFÉRENCE — SAUF EN MÉTADONNÉE
     *
     * L'exemple de `transaction.success` donne `id` (la transaction),
     * `reference` (« TXN-… », la leur), les montants, le réseau. Rien qui
     * désigne la session, ni nous.
     *
     * `data.metadata` revient pourtant, à l'identique de ce qu'on a posé à la
     * création. **Ce n'est pas documenté par SasPay** : c'est mesuré par
     * `afrotools` en bac à sable le 23 novembre 2026 (afrotools#215). On s'en
     * sert, et un webhook sans `ndank_reference` est ignoré poliment : le
     * constat par référence conclura à sa place.
     *
     * ════════════════════════════════════════════════════════════════════════
     * C'EST L'IDENTIFIANT DE LA TRANSACTION QUI DÉDUPLIQUE
     *
     * `reconcilier` ne compte pas deux fois le même `identifiantFournisseur`.
     * Le webhook ne porte que celui de la transaction ; `constater` rend donc
     * le même — le `transaction_id` de la route de statut — et non celui de la
     * session. Sinon, un paiement confirmé par les deux chemins serait crédité
     * deux fois.
     *
     * Que `data.id` et `transaction_id` désignent bien la même chose, nous ne
     * l'avons pas mesuré. C'est ce que compare l'intégration qui a vérifié la
     * fiche — `s.transaction_id === data.id`, `shop-senegal`, commit
     * `b6f0e4b`. Lu dans leur code ; c'est la deuxième chose que le bac à
     * sable doit trancher.
     *
     * ════════════════════════════════════════════════════════════════════════
     * ET C'EST `amount` QUI COMPTE, MALGRÉ LEUR CONSEIL
     *
     * Lu : « utilisez `charged` [...] et `net_amount` [...] — jamais `amount`
     * seul ». Pour une comptabilité, oui. Ndank pose une autre question :
     * l'abonné a-t-il payé le prix ? `amount` est le prix demandé, quel que
     * soit le mode de frais. `net_amount` lui ferait perdre des jours quand le
     * marchand absorbe les frais ; `charged` lui en donnerait de trop quand
     * c'est l'abonné qui les paie.
     */
    lireWebhook(corps: string, entetes: Entetes): Issue | null {
      if (!verifierSaspay(corps, entetes, config.secretWebhook)) {
        throw new SignatureInvalide("saspay");
      }

      let evenement: Objet;
      try {
        evenement = JSON.parse(corps) as Objet;
      } catch {
        throw new ErreurFournisseur(
          "saspay",
          0,
          corps.slice(0, 200),
          "Webhook authentifié mais illisible",
        );
      }

      // Les échecs et les annulations ne concluent rien : la session reste
      // ouverte, et l'abonné peut réessayer sur la même page.
      if (evenement["event"] !== "transaction.success") return null;

      const data = (evenement["data"] ?? {}) as Objet;

      // Un retrait réussi déclenche le même événement. Mais on n'écarte que
      // les retraits nommés : SasPay se contredit sur le nom d'un encaissement
      // — `PAIEMENT` sur la page des webhooks, `PAYIN` dans l'exemple du
      // journal de livraison, tous deux lus le 5 décembre 2026. Exiger l'un
      // ferait ignorer en silence chaque webhook portant l'autre. C'est notre
      // métadonnée qui dit que le paiement est à nous.
      if (data["type"] === "RETRAIT" || data["type"] === "PAYOUT") return null;

      const meta = data["metadata"] as Objet | null | undefined;
      const reference = meta?.["ndank_reference"];
      if (typeof reference !== "string" || reference === "") return null;

      const devise = typeof data["currency"] === "string" ? data["currency"] : "XOF";

      return {
        reference,
        etat: String(data["status"]).toUpperCase() === "SUCCESS" ? "REUSSI" : "INCONNU",
        montant: lireMontant(data["amount"], devise) ?? 0,
        devise,
        identifiantFournisseur: typeof data["id"] === "string" ? data["id"] : null,
        regleLe: null,
        brut: evenement,
      };
    },
  };
}

// ──────────────────────────────────────────────────────────── les erreurs ──

/**
 * Les erreurs qui demandent un geste précis, dites en clair.
 *
 * Lu, introduction : `error` vaut `{message, code}` pour une erreur métier, ou
 * `{champ: [messages]}` pour une erreur de validation.
 */
function expliquer(statut: number, objet: Objet): string {
  const erreur = (objet["error"] ?? objet) as Objet;
  const code = typeof erreur["code"] === "string" ? erreur["code"] : "";
  const message =
    typeof erreur["message"] === "string"
      ? erreur["message"]
      : Object.entries(erreur)
          .filter(([, v]) => Array.isArray(v))
          .map(([champ, v]) => `${champ} : ${(v as unknown[]).join(", ")}`)
          .join(" ; ");

  const dit = `SasPay a répondu ${statut}${code ? ` ${code}` : ""}${message ? ` : ${message}` : ""}`;

  if (code === "api_key_scope_forbidden") {
    return `${dit}. Cette clé n'a pas le scope PAYIN : créez-en une avec PAYIN ou BOTH.`;
  }
  if (statut === 401) return `${dit}. Vérifiez \`cleSecrete\`.`;
  if (statut === 429) {
    return `${dit}. SasPay limite à trois cents requêtes par minute et par compte.`;
  }
  return dit;
}

// ──────────────────────────────────────────────────────────── les lectures ──

/** Ce qu'on tire d'une session créée ou retrouvée. */
function lireInvitation(reference: string, session: Objet): Invitation {
  const url = session["checkout_url"];

  if (typeof url !== "string" || url === "") {
    throw new ErreurFournisseur(
      "saspay",
      0,
      JSON.stringify(session).slice(0, 200),
      "SasPay a rendu une session sans checkout_url. Sans elle, il n'y a " +
        "nulle part où envoyer l'abonné.",
    );
  }

  const expire = Date.parse(String(session["expires_at"] ?? ""));

  return {
    reference,
    identifiantFournisseur: typeof session["id"] === "string" ? session["id"] : null,
    url,
    instruction: null,
    etat: "EN_ATTENTE",
    expireLe: Number.isFinite(expire) ? new Date(expire) : null,
  };
}

/** Un montant Ndank, écrit comme SasPay l'attend : `"2000.00"`. */
function versSaspay(mineures: number, devise: string): string {
  const centiemes = versFournisseur(mineures, devise, DECIMALES_SASPAY);
  return `${Math.trunc(centiemes / 100)}.${String(centiemes % 100).padStart(2, "0")}`;
}

/**
 * Un montant SasPay, ramené aux unités Ndank — ou `null`.
 *
 * Une chaîne d'au plus deux décimales. Pour une devise sans subdivision, la
 * partie décimale doit être nulle : `"2000.50"` n'est pas un prix en XOF.
 * (SasPay en produit pourtant pour ses frais — `"37.50"` dans leur exemple de
 * transaction —, mais jamais sur `amount`, qui reprend ce qu'on a envoyé.)
 *
 * Ce qui ne se lit pas rend `null`, que l'appelant traduit en zéro — et
 * `reconcilier` fait d'un zéro un incident plutôt qu'un crédit.
 */
function lireMontant(brut: unknown, devise: string): number | null {
  if (typeof brut !== "string") return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(brut.trim());
  if (!m) return null;

  const centiemes =
    Number.parseInt(m[1]!, 10) * 100 + Number.parseInt((m[2] ?? "0").padEnd(2, "0"), 10);

  if (exposant(devise) === 0 && centiemes % 100 !== 0) return null;
  return depuisFournisseur(centiemes, devise, DECIMALES_SASPAY);
}

/** Le code pays d'un numéro, ou `null`. */
function paysDe(telephone: string | null): string | null {
  if (telephone === null) return null;
  const chiffres = telephone.trim().replace(/^\+|^00/, "").replace(/\D/g, "");
  return PAYS[chiffres.slice(0, 3)] ?? null;
}

// ─────────────────────────────────────────────────────────── la signature ──

/**
 * Vérifie un webhook SasPay : signature et âge, les deux.
 *
 * Voir `lireWebhook` pour ce qu'elle couvre.
 */
export function verifierSaspay(
  corps: string,
  entetes: Entetes,
  secret: string,
  maintenant: Date = new Date(),
): boolean {
  if (secret === "") return false;

  // Node et `fetch` rendent les en-têtes en minuscules ; un hôte qui les
  // recopie à la main peut garder leur casse d'origine.
  const lire = (nom: string): string => {
    const bas = nom.toLowerCase();
    for (const [cle, valeur] of Object.entries(entetes)) {
      if (cle.toLowerCase() === bas && valeur !== undefined) return valeur;
    }
    return "";
  };

  const signature = lire("x-webhook-signature").trim().toLowerCase();
  const horodatage = lire("x-webhook-timestamp").trim();

  if (signature === "" || !/^\d+$/.test(horodatage)) return false;

  // Sans cette borne, un webhook capté une fois se rejouerait indéfiniment.
  const pose = Number.parseInt(horodatage, 10);
  if (Math.abs(Math.floor(maintenant.getTime() / 1000) - pose) > DERIVE_MAX_S) {
    return false;
  }

  const attendu = createHmac("sha256", secret)
    .update(`${horodatage}.${corps}`, "utf8")
    .digest("hex");

  try {
    return timingSafeEqual(Buffer.from(signature, "utf8"), Buffer.from(attendu, "utf8"));
  } catch {
    // Une longueur fausse est une signature fausse.
    return false;
  }
}
