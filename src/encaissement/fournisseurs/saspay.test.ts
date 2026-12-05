import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ErreurFournisseur,
  SignatureInvalide,
  type Demande,
  type Http,
  type Requete,
} from "../port";
import { saspay, verifierSaspay } from "./saspay";

/**
 * Ce que ces tests valent, et ce qu'ils ne valent pas.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * AUCUN CORPS ICI N'A ÉTÉ RENDU PAR SASPAY À CE DÉPÔT
 *
 * Les formes reprennent les exemples de `docs.saspay.me` et de son OpenAPI,
 * lus le 5 décembre 2026, dans l'enveloppe `{ success, data, code }` que les
 * fiches `afrotools` vérifiées ont relevée. Ce qui n'y est pas — l'ordre de la
 * liste des sessions, l'écho de `metadata` dans la liste — est supposé, et dit
 * comme tel là où un test en dépend.
 */

type Objet = Record<string, unknown>;

const CLE = "sk_test_0000000000000000";
const SECRET = "secret-de-signature";
const CONFIG = { cleSecrete: CLE, secretWebhook: SECRET };

const MAINTENANT = new Date("2026-12-05T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(MAINTENANT);
});

afterEach(() => {
  vi.useRealTimers();
});

const DEMANDE: Demande = {
  reference: "20261205-1-abonnement7",
  montant: 2000,
  devise: "XOF",
  libelle: "Pass Créateur",
  abonne: { nom: "Awa", courriel: "awa@exemple.sn", telephone: "+221770000000" },
  retour: "https://exemple.sn/ndank/retour",
};

/** La forme d'une session dans l'OpenAPI, avec notre référence en métadonnée. */
function session(champs: Objet = {}): Objet {
  return {
    id: "c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f",
    slug: "kZ2v9rT4bQxL8mNpYw==",
    checkout_url: "https://sandbox-checkout.saspay.me/checkout/kZ2v9rT4bQxL8mNpYw==",
    amount: "2000.00",
    currency: "XOF",
    description: "Pass Créateur",
    customer_email: "awa@exemple.sn",
    customer_name: "Awa",
    metadata: { ndank_reference: DEMANDE.reference },
    status: "PENDING",
    expires_at: "2026-12-06T09:00:00Z",
    transaction: null,
    paid_at: null,
    created_at: "2026-12-05T09:00:00Z",
    ...champs,
  };
}

const enveloppe = (data: unknown, code = 200): Objet => ({ success: true, data, code });

/**
 * Un faux SasPay qui répond selon l'adresse, pas selon l'ordre des appels.
 *
 * `statuts` donne, par identifiant de session, ce que rend la route de statut ;
 * à défaut, il la déduit de la session.
 */
function fauxSaspay(options: {
  sessions?: Objet[];
  statuts?: Record<string, Objet>;
  creee?: Objet;
  tailleDePage?: number;
  repondre?: (r: Requete) => { statut: number; corps: unknown } | undefined;
} = {}) {
  const vues: Requete[] = [];
  const sessions = options.sessions ?? [];

  const http: Http = async (requete) => {
    vues.push(requete);
    const forcee = options.repondre?.(requete);
    const rendre = (statut: number, corps: unknown) => ({
      statut,
      corps: typeof corps === "string" ? corps : JSON.stringify(corps),
    });
    if (forcee) return rendre(forcee.statut, forcee.corps);

    const u = new URL(requete.url);
    const chemin = u.pathname.replace(/^\/api\/v1/, "");

    if (requete.methode === "POST" && chemin === "/checkout-sessions/") {
      return rendre(201, enveloppe(options.creee ?? session({ id: "neuve" }), 201));
    }

    if (requete.methode === "GET" && chemin === "/checkout-sessions/") {
      const statut = u.searchParams.get("status");
      const page = Number(u.searchParams.get("page") ?? "1");
      const taille = options.tailleDePage ?? 100;
      const filtrees = sessions.filter((s) => statut === null || s["status"] === statut);
      const tranche = filtrees.slice((page - 1) * taille, page * taille);
      const suite = page * taille < filtrees.length ? `${u.origin}${u.pathname}?page=${page + 1}` : null;
      return rendre(200, enveloppe({ count: filtrees.length, next: suite, previous: null, results: tranche }));
    }

    const statutDe = chemin.match(/^\/checkout-sessions\/([^/]+)\/status\/$/);
    if (statutDe) {
      const id = decodeURIComponent(statutDe[1]!);
      const s = sessions.find((x) => x["id"] === id) ?? (options.creee?.["id"] === id ? options.creee : undefined);
      const force = options.statuts?.[id];
      if (!s && !force) return rendre(404, { success: false, error: { message: "Introuvable", code: "not_found" }, code: 404 });
      return rendre(
        200,
        enveloppe(
          force ?? {
            id,
            status: s!["status"],
            transaction_id: s!["status"] === "PAID" ? "9c3f2a10-transaction" : null,
            transaction_status: s!["status"] === "PAID" ? "SUCCESS" : null,
          },
        ),
      );
    }

    const detail = chemin.match(/^\/checkout-sessions\/([^/]+)\/$/);
    if (detail) {
      const id = decodeURIComponent(detail[1]!);
      const s = sessions.find((x) => x["id"] === id);
      if (!s) return rendre(404, { success: false, error: { message: "Introuvable", code: "not_found" }, code: 404 });
      return rendre(200, enveloppe(s));
    }

    return rendre(404, { success: false, error: { message: "route", code: "not_found" }, code: 404 });
  };

  return { http, vues };
}

const creations = (vues: Requete[]): Requete[] =>
  vues.filter((v) => v.methode === "POST" && v.url.endsWith("/checkout-sessions/"));

// ══════════════════════════════════════════════════════════════════════════

describe("saspay — l'adresse, choisie par `production` et non par la clé", () => {
  it("appelle le bac à sable sans `production`", async () => {
    const { http, vues } = fauxSaspay();
    await saspay({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues.every((v) => v.url.startsWith("https://sandbox-api.saspay.me/api/v1/"))).toBe(true);
    expect(vues[0]!.entetes["Authorization"]).toBe(`Bearer ${CLE}`);
  });

  it("appelle la production avec `production` et une clé sk_live_", async () => {
    const { http, vues } = fauxSaspay();
    await saspay({ cleSecrete: "sk_live_x", secretWebhook: SECRET, production: true, http }).inviter(DEMANDE);

    expect(vues.every((v) => v.url.startsWith("https://api.saspay.me/api/v1/"))).toBe(true);
  });

  it("refuse une clé sk_test_ en production : sur api.saspay.me, elle débite pour de vrai", () => {
    expect(() =>
      saspay({ cleSecrete: "sk_test_x", secretWebhook: SECRET, production: true }),
    ).toThrow(/sk_live_/);
  });

  it("refuse une clé sk_live_ sans `production`", () => {
    expect(() => saspay({ cleSecrete: "sk_live_x", secretWebhook: SECRET })).toThrow(
      /production: true/,
    );
  });

  it("refuse une clé sans préfixe connu", () => {
    expect(() => saspay({ cleSecrete: "cle", secretWebhook: SECRET })).toThrow(ErreurFournisseur);
  });
});

describe("saspay — inviter", () => {
  it("cherche par référence, puis crée une session qui porte la référence", async () => {
    const { http, vues } = fauxSaspay();

    const invitation = await saspay({ ...CONFIG, http }).inviter(DEMANDE);

    const listes = vues.filter((v) => v.methode === "GET");
    expect(listes.map((v) => new URL(v.url).searchParams.get("status"))).toEqual(["PAID", "PENDING"]);

    const [creation] = creations(vues);
    const envoye = JSON.parse(creation!.corps!) as Objet;

    expect(envoye["amount"]).toBe("2000.00");
    expect(envoye["currency"]).toBe("XOF");
    expect(envoye["description"]).toBe("Pass Créateur");
    expect(envoye["customer_email"]).toBe("awa@exemple.sn");
    expect(envoye["customer_name"]).toBe("Awa");
    expect(envoye["customer_phone"]).toBe("+221770000000");
    expect(envoye["country"]).toBe("SN");
    expect(envoye["return_url"]).toBe(DEMANDE.retour);
    expect(envoye["metadata"]).toEqual({ ndank_reference: DEMANDE.reference });
    expect(envoye["expires_at"]).toBe("2026-12-06T10:00:00.000Z");
    expect(envoye).not.toHaveProperty("fee_charge_mode");

    expect(invitation.identifiantFournisseur).toBe("neuve");
    expect(invitation.url).toContain("https://");
    expect(invitation.etat).toBe("EN_ATTENTE");
  });

  it("écrit un montant à décimales en centièmes : 20 cedis font « 20.00 »", async () => {
    const { http, vues } = fauxSaspay({ creee: session({ id: "neuve", currency: "GHS", amount: "20.00" }) });

    await saspay({ ...CONFIG, http }).inviter({ ...DEMANDE, devise: "GHS", montant: 2000 });
    expect(JSON.parse(creations(vues)[0]!.corps!)["amount"]).toBe("20.00");
  });

  it("rend la session encore ouverte plutôt que d'en créer une seconde", async () => {
    const { http, vues } = fauxSaspay({ sessions: [session()] });

    const invitation = await saspay({ ...CONFIG, http }).inviter(DEMANDE);

    expect(creations(vues)).toHaveLength(0);
    expect(invitation.identifiantFournisseur).toBe("c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f");
    // Une page par statut : sans `next`, on ne demande pas la suivante.
    expect(vues).toHaveLength(2);
  });

  it("n'en reprend pas une ouverte à un autre montant : le prix a pu changer", async () => {
    const { http, vues } = fauxSaspay({ sessions: [session({ amount: "1500.00" })] });

    await saspay({ ...CONFIG, http }).inviter(DEMANDE);
    expect(creations(vues)).toHaveLength(1);
  });

  it("n'en reprend pas une qui expire dans la minute", async () => {
    const { http, vues } = fauxSaspay({ sessions: [session({ expires_at: "2026-12-05T10:01:00Z" })] });

    await saspay({ ...CONFIG, http }).inviter(DEMANDE);
    expect(creations(vues)).toHaveLength(1);
  });

  it("reprend une session sans date d'expiration", async () => {
    const { http, vues } = fauxSaspay({ sessions: [session({ expires_at: null })] });

    await saspay({ ...CONFIG, http }).inviter(DEMANDE);
    expect(creations(vues)).toHaveLength(0);
  });

  it("ignore les sessions des autres références", async () => {
    const { http, vues } = fauxSaspay({
      sessions: [session({ metadata: { ndank_reference: "autre" } })],
    });

    await saspay({ ...CONFIG, http }).inviter(DEMANDE);
    expect(creations(vues)).toHaveLength(1);
  });

  it("ne fait pas payer deux fois une référence déjà réglée", async () => {
    const { http, vues } = fauxSaspay({ sessions: [session({ status: "PAID" })] });

    const invitation = await saspay({ ...CONFIG, http }).inviter(DEMANDE);

    expect(creations(vues)).toHaveLength(0);
    expect(invitation.etat).toBe("REUSSI");
    expect(invitation.url).toBeNull();
    expect(invitation.instruction).toMatch(/déjà été reçu/);
  });

  it("tourne les pages, et s'arrête à trois", async () => {
    // Une page d'une session, et cinq sessions payées d'autres références.
    const autres = Array.from({ length: 5 }, (_, i) =>
      session({ id: `autre-${i}`, status: "PAID", metadata: { ndank_reference: `x${i}` } }),
    );
    const { http, vues } = fauxSaspay({ sessions: autres, tailleDePage: 1 });

    await saspay({ ...CONFIG, http }).inviter(DEMANDE);

    const pagesPayees = vues.filter(
      (v) => v.methode === "GET" && new URL(v.url).searchParams.get("status") === "PAID",
    );
    expect(pagesPayees.map((v) => new URL(v.url).searchParams.get("page"))).toEqual(["1", "2", "3"]);
  });

  it("se replie sur une adresse qui dit qu'il n'y en a pas, et sur « Abonné »", async () => {
    const { http, vues } = fauxSaspay();

    await saspay({ ...CONFIG, http }).inviter({
      ...DEMANDE,
      abonne: { nom: null, courriel: null, telephone: "+229 01 97 23 45 60" },
    });

    const envoye = JSON.parse(creations(vues)[0]!.corps!) as Objet;
    expect(envoye["customer_email"]).toBe("2290197234560@sans-adresse.ndank");
    expect(envoye["customer_name"]).toBe("Abonné");
    expect(envoye["country"]).toBe("BJ");
  });

  it("n'envoie ni téléphone ni pays quand il n'y a pas de numéro", async () => {
    const { http, vues } = fauxSaspay();

    await saspay({ ...CONFIG, http }).inviter({
      ...DEMANDE,
      abonne: { nom: "Awa", courriel: "awa@exemple.sn", telephone: null },
    });

    const envoye = JSON.parse(creations(vues)[0]!.corps!) as Objet;
    expect(envoye).not.toHaveProperty("customer_phone");
    expect(envoye).not.toHaveProperty("country");
  });

  it("refuse une devise qu'il ne sert pas, sans appeler", async () => {
    const { http, vues } = fauxSaspay();

    await expect(saspay({ ...CONFIG, http }).inviter({ ...DEMANDE, devise: "EUR" })).rejects.toThrow(
      /ne sert pas/,
    );
    expect(vues).toHaveLength(0);
  });

  it("lève plutôt que de rendre une invitation sans lien", async () => {
    const { http } = fauxSaspay({ creee: session({ id: "neuve", checkout_url: "" }) });

    await expect(saspay({ ...CONFIG, http }).inviter(DEMANDE)).rejects.toThrow(/checkout_url/);
  });

  it("lit aussi une liste rendue sans enveloppe", async () => {
    const { http, vues } = fauxSaspay({
      repondre: (r) =>
        r.methode === "GET" && new URL(r.url).searchParams.get("status") === "PENDING"
          ? { statut: 200, corps: { count: 1, next: null, results: [session()] } }
          : undefined,
    });

    await saspay({ ...CONFIG, http }).inviter(DEMANDE);
    expect(creations(vues)).toHaveLength(0);
  });
});

describe("saspay — constater", () => {
  it("relit par l'identifiant : le statut frais, puis le détail pour le montant", async () => {
    const payee = session({ status: "PAID", paid_at: "2026-12-05T09:58:12Z" });
    const { http, vues } = fauxSaspay({ sessions: [payee] });

    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference, payee["id"] as string);

    expect(vues.map((v) => new URL(v.url).pathname)).toEqual([
      `/api/v1/checkout-sessions/${payee["id"]}/status/`,
      `/api/v1/checkout-sessions/${payee["id"]}/`,
    ]);
    expect(issue.etat).toBe("REUSSI");
    expect(issue.montant).toBe(2000);
    expect(issue.devise).toBe("XOF");
    expect(issue.regleLe?.toISOString()).toBe("2026-12-05T09:58:12.000Z");
    // L'identifiant de la transaction, comme dans le webhook — pas celui de la session.
    expect(issue.identifiantFournisseur).toBe("9c3f2a10-transaction");
  });

  it("retombe sur la référence quand l'identifiant n'est pas une session", async () => {
    const { http } = fauxSaspay({ sessions: [session({ status: "PAID" })] });

    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference, "9c3f2a10-transaction");
    expect(issue.etat).toBe("REUSSI");
  });

  it("balaie par référence sans identifiant, et préfère la session payée", async () => {
    const { http } = fauxSaspay({
      sessions: [
        session({ id: "ouverte", created_at: "2026-12-05T09:59:00Z" }),
        session({ id: "payee", status: "PAID", created_at: "2026-12-05T08:00:00Z" }),
      ],
    });

    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference);
    expect(issue.etat).toBe("REUSSI");
    expect((issue.brut as { session: Objet }).session["id"]).toBe("payee");
  });

  it("croit le statut frais plutôt que la liste, qui peut retarder", async () => {
    const { http } = fauxSaspay({
      sessions: [session()],
      statuts: {
        "c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f": {
          status: "PAID",
          transaction_id: "tx-1",
          transaction_status: "SUCCESS",
        },
      },
    });

    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference);
    expect(issue.etat).toBe("REUSSI");
    expect(issue.identifiantFournisseur).toBe("tx-1");
  });

  it("rend EN_ATTENTE quand il ne trouve rien, jamais ECHOUE", async () => {
    const { http } = fauxSaspay();

    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference);
    expect(issue.etat).toBe("EN_ATTENTE");
    expect(issue.montant).toBe(0);
  });

  it("laisse remonter un 500 plutôt que de conclure à l'échec", async () => {
    const { http } = fauxSaspay({
      repondre: () => ({ statut: 500, corps: { success: false, error: { message: "boom", code: "x" }, code: 500 } }),
    });

    await expect(saspay({ ...CONFIG, http }).constater(DEMANDE.reference, "x")).rejects.toThrow(
      ErreurFournisseur,
    );
  });
});

describe("saspay — les états", () => {
  const cas: Array<[Objet, string]> = [
    [{ status: "PAID", transaction_status: "SUCCESS" }, "REUSSI"],
    // Jamais lu nulle part : on ne conclut pas.
    [{ status: "PAID", transaction_status: "PENDING" }, "INCONNU"],
    // Un échec sur une session ouverte : le bouton « Réessayer » reste là.
    [{ status: "PENDING", transaction_status: "FAILED" }, "EN_ATTENTE"],
    [{ status: "EXPIRED", transaction_status: null }, "EXPIRE"],
    [{ status: "CANCELLED", transaction_status: null }, "ECHOUE"],
    [{ status: "BIZARRE", transaction_status: null }, "INCONNU"],
  ];

  for (const [frais, attendu] of cas) {
    it(`traduit ${JSON.stringify(frais)} en ${attendu}`, async () => {
      const { http } = fauxSaspay({
        sessions: [session()],
        statuts: { "c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f": frais },
      });
      const issue = await saspay({ ...CONFIG, http }).constater(
        DEMANDE.reference,
        "c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f",
      );
      expect(issue.etat).toBe(attendu);
    });
  }

  it("ne fabrique pas un prix en XOF d'un montant à centimes", async () => {
    const { http } = fauxSaspay({ sessions: [session({ status: "PAID", amount: "2000.50" })] });
    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference);

    // Zéro : `reconcilier` en fera un incident.
    expect(issue.montant).toBe(0);
  });

  it("lit les centièmes d'une devise qui en a", async () => {
    const { http } = fauxSaspay({
      sessions: [session({ status: "PAID", amount: "20.50", currency: "GHS" })],
    });
    const issue = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference);
    expect(issue.montant).toBe(2050);
  });
});

describe("saspay — les erreurs qui demandent un geste", () => {
  it("nomme le scope PAYIN quand la clé ne l'a pas", async () => {
    const { http } = fauxSaspay({
      repondre: () => ({
        statut: 403,
        corps: {
          success: false,
          error: { message: "Cette clé API n'est pas autorisée pour les opérations payin", code: "api_key_scope_forbidden" },
          code: 403,
        },
      }),
    });

    await expect(saspay({ ...CONFIG, http }).inviter(DEMANDE)).rejects.toThrow(/PAYIN ou BOTH/);
  });

  it("nomme les champs d'une erreur de validation", async () => {
    const { http } = fauxSaspay({
      repondre: (r) =>
        r.methode === "POST"
          ? { statut: 400, corps: { success: false, error: { customer_email: ["Saisissez une adresse e-mail valide."] }, code: 400 } }
          : undefined,
    });

    await expect(saspay({ ...CONFIG, http }).inviter(DEMANDE)).rejects.toThrow(/customer_email/);
  });

  it("lève sur un 200 qui dit `success: false`", async () => {
    // L'enveloppe porte le verdict ; le code HTTP ne suffit pas.
    const { http } = fauxSaspay({
      repondre: () => ({
        statut: 200,
        corps: { success: false, error: { message: "Marchand suspendu", code: "merchant_suspended" }, code: 403 },
      }),
    });

    await expect(saspay({ ...CONFIG, http }).constater(DEMANDE.reference)).rejects.toThrow(
      /merchant_suspended/,
    );
  });

  it("refuse une réponse qui n'est pas du JSON", async () => {
    const { http } = fauxSaspay({ repondre: () => ({ statut: 502, corps: "<html>Bad Gateway</html>" }) });

    await expect(saspay({ ...CONFIG, http }).constater(DEMANDE.reference)).rejects.toThrow(/JSON/);
  });
});

describe("saspay — le webhook", () => {
  /** La forme de `transaction.success` de leur page, plus `metadata`. */
  const evenement = (data: Objet = {}): string =>
    JSON.stringify({
      event: "transaction.success",
      data: {
        id: "9c3f2a10-transaction",
        reference: "TXN-2026-000456",
        type: "PAIEMENT",
        status: "SUCCESS",
        amount: "2000.00",
        fee: "50.00",
        charged: "2050.00",
        net_amount: "2000.00",
        fee_charge_mode: "ADD_ON",
        currency: "XOF",
        country: "SN",
        network: "wave_sn",
        msisdn: "221770000000",
        metadata: { ndank_reference: DEMANDE.reference },
        ...data,
      },
    });

  const t = (): string => String(Math.floor(Date.now() / 1000));
  const signe = (corps: string, horodatage = t(), secret = SECRET): Record<string, string> => ({
    "x-webhook-timestamp": horodatage,
    "x-webhook-signature": createHmac("sha256", secret).update(`${horodatage}.${corps}`).digest("hex"),
    "x-webhook-event": "transaction.success",
  });

  it("lit un paiement signé, par la métadonnée qu'on a posée", () => {
    const corps = evenement();
    const issue = saspay(CONFIG).lireWebhook(corps, signe(corps));

    expect(issue?.reference).toBe(DEMANDE.reference);
    expect(issue?.etat).toBe("REUSSI");
    expect(issue?.identifiantFournisseur).toBe("9c3f2a10-transaction");
  });

  it("compte le prix demandé, ni ce qu'a payé l'abonné ni ce que reçoit le marchand", () => {
    const corps = evenement({ amount: "2000.00", charged: "2050.00", net_amount: "1950.00" });
    expect(saspay(CONFIG).lireWebhook(corps, signe(corps))?.montant).toBe(2000);
  });

  it("rend le même identifiant que `constater` : un paiement ne se compte qu'une fois", async () => {
    const corps = evenement();
    const parWebhook = saspay(CONFIG).lireWebhook(corps, signe(corps));

    const { http } = fauxSaspay({ sessions: [session({ status: "PAID" })] });
    const parConstat = await saspay({ ...CONFIG, http }).constater(DEMANDE.reference);

    expect(parConstat.identifiantFournisseur).toBe(parWebhook?.identifiantFournisseur);
  });

  it("refuse un corps modifié en route", () => {
    const corps = evenement();
    const entetes = signe(corps);
    expect(() =>
      saspay(CONFIG).lireWebhook(corps.replace('"amount":"2000.00"', '"amount":"200000.00"'), entetes),
    ).toThrow(SignatureInvalide);
  });

  it("refuse un événement rejoué au-delà de cinq minutes", () => {
    const corps = evenement();
    const vieux = String(Math.floor(Date.now() / 1000) - 301);
    expect(() => saspay(CONFIG).lireWebhook(corps, signe(corps, vieux))).toThrow(SignatureInvalide);
  });

  it("refuse aussi un horodatage venu du futur", () => {
    const corps = evenement();
    const futur = String(Math.floor(Date.now() / 1000) + 301);
    expect(() => saspay(CONFIG).lireWebhook(corps, signe(corps, futur))).toThrow(SignatureInvalide);
  });

  it("refuse un autre secret", () => {
    const corps = evenement();
    expect(() => saspay(CONFIG).lireWebhook(corps, signe(corps, t(), "autre"))).toThrow(
      SignatureInvalide,
    );
  });

  it("refuse quand rien n'accompagne l'événement", () => {
    expect(() => saspay(CONFIG).lireWebhook(evenement(), {})).toThrow(SignatureInvalide);
  });

  it("accepte des en-têtes en casse d'origine, et un hexa en majuscules", () => {
    const corps = evenement();
    const h = signe(corps);
    const issue = saspay(CONFIG).lireWebhook(corps, {
      "X-Webhook-Timestamp": h["x-webhook-timestamp"]!,
      "X-Webhook-Signature": h["x-webhook-signature"]!.toUpperCase(),
    });
    expect(issue?.etat).toBe("REUSSI");
  });

  it("ignore un échec : la session reste ouverte, l'abonné peut réessayer", () => {
    const corps = JSON.stringify({
      event: "transaction.failed",
      data: { id: "tx", status: "FAILED", metadata: { ndank_reference: DEMANDE.reference } },
    });
    expect(saspay(CONFIG).lireWebhook(corps, signe(corps))).toBeNull();
  });

  it("ignore un paiement qui ne porte pas notre référence", () => {
    const corps = evenement({ metadata: {} });
    expect(saspay(CONFIG).lireWebhook(corps, signe(corps))).toBeNull();
  });

  it("ignore un retrait, qui déclenche le même événement, sous ses deux noms", () => {
    for (const type of ["RETRAIT", "PAYOUT"]) {
      const corps = evenement({ type });
      expect(saspay(CONFIG).lireWebhook(corps, signe(corps))).toBeNull();
    }
  });

  it("lit un encaissement nommé PAYIN : leur documentation dit les deux", () => {
    // La page des webhooks écrit `PAIEMENT`, l'exemple du journal de
    // livraison `PAYIN`. N'accepter que l'un ignorerait l'autre en silence.
    const corps = evenement({ type: "PAYIN" });
    expect(saspay(CONFIG).lireWebhook(corps, signe(corps))?.etat).toBe("REUSSI");
  });

  it("lève sur un corps authentifié mais illisible", () => {
    const corps = "pas du json";
    expect(() => saspay(CONFIG).lireWebhook(corps, signe(corps))).toThrow(/illisible/);
  });
});

describe("verifierSaspay", () => {
  it("refuse quand le secret est vide, même avec une signature calculée sur lui", () => {
    // Un secret oublié dans la configuration ne doit pas devenir un secret
    // que n'importe qui connaît.
    const t = String(Math.floor(MAINTENANT.getTime() / 1000));
    const signature = createHmac("sha256", "").update(`${t}.{}`).digest("hex");
    expect(
      verifierSaspay("{}", { "x-webhook-signature": signature, "x-webhook-timestamp": t }, "", MAINTENANT),
    ).toBe(false);
  });

  it("ne se laisse pas piéger par une signature de mauvaise longueur", () => {
    const t = String(Math.floor(MAINTENANT.getTime() / 1000));
    expect(
      verifierSaspay("{}", { "x-webhook-signature": "court", "x-webhook-timestamp": t }, SECRET, MAINTENANT),
    ).toBe(false);
  });

  it("refuse un horodatage qui n'est pas un nombre", () => {
    expect(
      verifierSaspay("{}", { "x-webhook-signature": "ab", "x-webhook-timestamp": "hier" }, SECRET),
    ).toBe(false);
  });
});
