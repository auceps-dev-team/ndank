import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ErreurFournisseur,
  SignatureInvalide,
  type Demande,
  type Http,
  type Requete,
} from "../port";
import { verifierWave, wave } from "./wave";

/**
 * Ce que ces tests valent, et ce qu'ils ne valent pas.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * AUCUN CORPS ICI N'A ÉTÉ RENDU PAR WAVE
 *
 * lomi. et Bictorys rejouent des réponses recopiées d'appels réels. Wave n'en a
 * fourni aucune : pas de bac à sable documenté, et pas de clé de production
 * dans ce dépôt. Les corps ci-dessous reprennent **la forme des exemples de
 * `docs.wave.com`**, lus le 5 décembre 2026 — champs, types, valeurs d'état —
 * avec nos montants et nos références.
 *
 * Ces tests vérifient donc que l'adaptateur lit ce que la documentation dit
 * que Wave envoie. Ils ne peuvent pas dire si la documentation a raison.
 */

function fauxHttp(reponses: Array<{ statut?: number; corps: unknown }>) {
  const vues: Requete[] = [];
  let i = 0;

  const http: Http = async (requete) => {
    vues.push(requete);
    const r = reponses[i++] ?? { corps: { result: [] } };
    return {
      statut: r.statut ?? 200,
      corps: typeof r.corps === "string" ? r.corps : JSON.stringify(r.corps),
    };
  };

  return { http, vues };
}

// Inventés. Le préfixe imite celui des exemples de Wave, rien de plus.
const CLE = "wave_sn_prod_0000000000000000";
const SECRET = "secret-de-webhook";
const CONFIG = { cleApi: CLE, secretWebhook: SECRET, production: true };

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
  abonne: { nom: "Awa", courriel: null, telephone: "+221770000000" },
  retour: "https://exemple.sn/ndank/retour",
};

/** La forme de l'objet « Checkout Session » de `docs.wave.com/checkout`. */
function session(champs: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "cos-18qq25rgr100a",
    amount: "2000",
    checkout_status: "open",
    client_reference: DEMANDE.reference,
    currency: "XOF",
    error_url: DEMANDE.retour,
    last_payment_error: null,
    business_name: "Ndank",
    payment_status: "processing",
    transaction_id: "TDH5TEWTLFE",
    success_url: DEMANDE.retour,
    wave_launch_url: "https://pay.wave.com/c/cos-18qq25rgr100a",
    when_completed: null,
    when_created: "2026-12-05T09:55:00Z",
    when_expires: "2026-12-05T10:25:00Z",
    ...champs,
  };
}

const PAYEE = {
  checkout_status: "complete",
  payment_status: "succeeded",
  when_completed: "2026-12-05T09:58:12Z",
};

// ══════════════════════════════════════════════════════════════════════════

describe("wave — le garde-fou de démarrage", () => {
  it("refuse de démarrer sans `production` : il n'y a pas de bac à sable", () => {
    expect(() => wave({ cleApi: CLE, secretWebhook: SECRET })).toThrow(
      /bac à sable/,
    );
  });

  it("démarre quand la production est assumée", () => {
    expect(wave(CONFIG).nom).toBe("wave");
    expect(wave(CONFIG).devises).toEqual(["XOF"]);
  });
});

describe("wave — inviter", () => {
  it("cherche par référence, puis crée une session", async () => {
    const { http, vues } = fauxHttp([
      { corps: { result: [] } },
      { corps: session() },
    ]);

    const invitation = await wave({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues[0]!.methode).toBe("GET");
    expect(vues[0]!.url).toBe(
      "https://api.wave.com/v1/checkout/sessions/search?client_reference=20261205-1-abonnement7",
    );

    expect(vues[1]!.methode).toBe("POST");
    expect(vues[1]!.url).toBe("https://api.wave.com/v1/checkout/sessions");
    expect(vues[1]!.entetes?.["Authorization"]).toBe(`Bearer ${CLE}`);

    const envoye = JSON.parse(vues[1]!.corps as string) as Record<string, unknown>;
    // Une chaîne, comme dans tous leurs exemples, et sans décimale en XOF.
    expect(envoye["amount"]).toBe("2000");
    expect(envoye["currency"]).toBe("XOF");
    expect(envoye["client_reference"]).toBe(DEMANDE.reference);
    expect(envoye["success_url"]).toBe(DEMANDE.retour);
    expect(envoye["error_url"]).toBe(DEMANDE.retour);
    expect(envoye).not.toHaveProperty("restrict_payer_mobile");

    expect(invitation.url).toBe("https://pay.wave.com/c/cos-18qq25rgr100a");
    expect(invitation.identifiantFournisseur).toBe("cos-18qq25rgr100a");
    expect(invitation.etat).toBe("EN_ATTENTE");
    expect(invitation.expireLe?.toISOString()).toBe("2026-12-05T10:25:00.000Z");
  });

  it("rend la session encore ouverte plutôt que d'en ouvrir une seconde", async () => {
    const { http, vues } = fauxHttp([{ corps: { result: [session()] } }]);

    const invitation = await wave({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues).toHaveLength(1);
    expect(invitation.url).toBe("https://pay.wave.com/c/cos-18qq25rgr100a");
  });

  it("ne rend pas une session qui expire dans la minute", async () => {
    const { http, vues } = fauxHttp([
      { corps: { result: [session({ when_expires: "2026-12-05T10:01:00Z" })] } },
      { corps: session({ id: "cos-neuve", wave_launch_url: "https://pay.wave.com/c/cos-neuve" }) },
    ]);

    const invitation = await wave({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues).toHaveLength(2);
    expect(invitation.identifiantFournisseur).toBe("cos-neuve");
  });

  it("reprend une session dont le montant revient avec des zéros de fin", async () => {
    const { http, vues } = fauxHttp([
      { corps: { result: [session({ amount: "2000.00" })] } },
    ]);

    await wave({ ...CONFIG, http }).inviter(DEMANDE);
    expect(vues).toHaveLength(1);
  });

  it("n'en reprend pas une ouverte à un autre montant : le prix a pu changer", async () => {
    const { http, vues } = fauxHttp([
      { corps: { result: [session({ amount: "1500" })] } },
      { corps: session({ id: "cos-neuve", wave_launch_url: "https://pay.wave.com/c/cos-neuve" }) },
    ]);

    const invitation = await wave({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues).toHaveLength(2);
    expect(invitation.identifiantFournisseur).toBe("cos-neuve");
  });

  it("ne fait pas payer deux fois une référence déjà réglée", async () => {
    const { http, vues } = fauxHttp([
      { corps: { result: [session({ ...PAYEE, checkout_status: "complete" })] } },
    ]);

    const invitation = await wave({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues).toHaveLength(1);
    expect(invitation.etat).toBe("REUSSI");
    expect(invitation.url).toBeNull();
    expect(invitation.instruction).toMatch(/déjà été reçu/);
  });

  it("lève plutôt que de rendre une invitation sans lien", async () => {
    const { http } = fauxHttp([
      { corps: { result: [] } },
      { corps: session({ wave_launch_url: null }) },
    ]);

    await expect(wave({ ...CONFIG, http }).inviter(DEMANDE)).rejects.toThrow(
      /wave_launch_url/,
    );
  });

  it("refuse une adresse de retour qui n'est pas en https, sans appeler", async () => {
    const { http, vues } = fauxHttp([]);

    await expect(
      wave({ ...CONFIG, http }).inviter({ ...DEMANDE, retour: "http://exemple.sn/r" }),
    ).rejects.toThrow(/https/);
    expect(vues).toHaveLength(0);
  });

  it("refuse une référence au-delà de 255 caractères", async () => {
    const { http, vues } = fauxHttp([]);

    await expect(
      wave({ ...CONFIG, http }).inviter({ ...DEMANDE, reference: "r".repeat(256) }),
    ).rejects.toThrow(/255/);
    expect(vues).toHaveLength(0);
  });

  it("encode la référence dans l'adresse de recherche", async () => {
    const { http, vues } = fauxHttp([
      { corps: { result: [] } },
      { corps: session() },
    ]);

    await wave({ ...CONFIG, http }).inviter({ ...DEMANDE, reference: "a b/../c" });
    expect(vues[0]!.url).toContain("client_reference=a%20b%2F..%2Fc");
  });
});

describe("wave — la signature des requêtes", () => {
  /**
   * Lu : `Wave-Signature: t=<secondes>,v1=<HMAC-SHA256(t + corps)>`, et un
   * corps vide pour un GET. Le calcul ci-dessous refait celui de leur exemple
   * Java ; il ne prouve pas que Wave l'accepte.
   */
  it("signe chaque appel quand la clé l'exige, corps vide pour un GET", async () => {
    const SIGNATURE = "wave_sn_AKS_essai";
    const { http, vues } = fauxHttp([
      { corps: { result: [] } },
      { corps: session() },
    ]);

    await wave({ ...CONFIG, secretSignature: SIGNATURE, http }).inviter(DEMANDE);

    const t = String(Math.floor(MAINTENANT.getTime() / 1000));
    const hmac = (corps: string): string =>
      createHmac("sha256", SIGNATURE).update(`${t}${corps}`).digest("hex");

    expect(vues[0]!.entetes?.["Wave-Signature"]).toBe(`t=${t},v1=${hmac("")}`);
    expect(vues[1]!.entetes?.["Wave-Signature"]).toBe(
      `t=${t},v1=${hmac(vues[1]!.corps as string)}`,
    );
  });

  it("ne signe rien quand la clé ne l'exige pas", async () => {
    const { http, vues } = fauxHttp([{ corps: { result: [session()] } }]);
    await wave({ ...CONFIG, http }).inviter(DEMANDE);

    expect(vues[0]!.entetes).not.toHaveProperty("Wave-Signature");
  });
});

describe("wave — constater", () => {
  it("relit la session par son identifiant", async () => {
    const { http, vues } = fauxHttp([{ corps: session(PAYEE) }]);

    const issue = await wave({ ...CONFIG, http }).constater(
      DEMANDE.reference,
      "cos-18qq25rgr100a",
    );

    expect(vues).toHaveLength(1);
    expect(vues[0]!.url).toBe(
      "https://api.wave.com/v1/checkout/sessions/cos-18qq25rgr100a",
    );
    expect(issue.etat).toBe("REUSSI");
    expect(issue.montant).toBe(2000);
    expect(issue.regleLe?.toISOString()).toBe("2026-12-05T09:58:12.000Z");
  });

  it("encode l'identifiant dans le chemin", async () => {
    const { http, vues } = fauxHttp([{ corps: session() }]);
    await wave({ ...CONFIG, http }).constater(DEMANDE.reference, "../balance");

    expect(vues[0]!.url).toBe(
      "https://api.wave.com/v1/checkout/sessions/..%2Fbalance",
    );
  });

  it("regarde les sœurs quand la session nommée a expiré", async () => {
    const { http, vues } = fauxHttp([
      { corps: session({ checkout_status: "expired" }) },
      {
        corps: {
          result: [
            session({ checkout_status: "expired" }),
            session({ id: "cos-seconde", ...PAYEE }),
          ],
        },
      },
    ]);

    const issue = await wave({ ...CONFIG, http }).constater(
      DEMANDE.reference,
      "cos-18qq25rgr100a",
    );

    expect(vues).toHaveLength(2);
    expect(issue.etat).toBe("REUSSI");
    expect(issue.identifiantFournisseur).toBe("cos-seconde");
  });

  it("garde l'expiration quand aucune sœur n'a réussi", async () => {
    const { http } = fauxHttp([
      { corps: session({ checkout_status: "expired" }) },
      { corps: { result: [session({ checkout_status: "expired" })] } },
    ]);

    const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x");
    expect(issue.etat).toBe("EXPIRE");
  });

  it("cherche par référence sans identifiant, et préfère la session réglée", async () => {
    const { http, vues } = fauxHttp([
      {
        corps: {
          result: [
            session({ id: "cos-payee", ...PAYEE, when_created: "2026-12-05T09:00:00Z" }),
            session({ id: "cos-recente", when_created: "2026-12-05T09:59:00Z" }),
          ],
        },
      },
    ]);

    const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference);

    expect(vues[0]!.url).toContain("/v1/checkout/sessions/search?client_reference=");
    expect(issue.identifiantFournisseur).toBe("cos-payee");
    expect(issue.etat).toBe("REUSSI");
  });

  it("rend la plus récente quand aucune n'a réussi", async () => {
    const { http } = fauxHttp([
      {
        corps: {
          result: [
            session({ id: "cos-vieille", checkout_status: "expired", when_created: "2026-12-05T08:00:00Z" }),
            session({ id: "cos-recente", when_created: "2026-12-05T09:59:00Z" }),
          ],
        },
      },
    ]);

    const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference);
    expect(issue.identifiantFournisseur).toBe("cos-recente");
    expect(issue.etat).toBe("EN_ATTENTE");
  });

  it("rend EN_ATTENTE quand il ne trouve rien, jamais ECHOUE", async () => {
    const { http } = fauxHttp([{ corps: { result: [] } }]);

    const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference);
    expect(issue.etat).toBe("EN_ATTENTE");
    expect(issue.montant).toBe(0);
  });

  it("laisse remonter un 500 plutôt que de conclure à l'échec", async () => {
    const { http } = fauxHttp([
      { statut: 500, corps: { code: "internal-server-error", message: "boom" } },
    ]);

    await expect(
      wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x"),
    ).rejects.toThrow(ErreurFournisseur);
  });
});

describe("wave — les états", () => {
  const cas: Array<[Record<string, unknown>, string]> = [
    [{ checkout_status: "complete", payment_status: "succeeded" }, "REUSSI"],
    [{ checkout_status: "open", payment_status: "processing" }, "EN_ATTENTE"],
    // Une tentative échouée sur une session ouverte : l'abonné peut réessayer.
    [{ checkout_status: "open", payment_status: "cancelled" }, "EN_ATTENTE"],
    [{ checkout_status: "complete", payment_status: "cancelled" }, "ECHOUE"],
    [{ checkout_status: "expired", payment_status: "processing" }, "EXPIRE"],
    // Jamais lu nulle part : on ne conclut pas.
    [{ checkout_status: "open", payment_status: "succeeded" }, "INCONNU"],
  ];

  for (const [champs, attendu] of cas) {
    it(`traduit ${JSON.stringify(champs)} en ${attendu}`, async () => {
      const { http } = fauxHttp([{ corps: session(champs) }]);
      const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x");
      expect(issue.etat).toBe(attendu);
    });
  }

  it("ne fabrique pas un montant d'une chaîne qui n'est pas un entier", async () => {
    const { http } = fauxHttp([{ corps: session({ ...PAYEE, amount: "2000.50" }) }]);
    const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x");

    // Zéro, et non 2000 ni NaN : `reconcilier` en fera un incident.
    expect(issue.montant).toBe(0);
  });

  it("lit « 2000.00 » comme 2000 : la règle générale de Wave admet les zéros de fin", async () => {
    // Refuser ce format ferait d'un abonné qui a payé un incident.
    const { http } = fauxHttp([{ corps: session({ ...PAYEE, amount: "2000.00" }) }]);
    const issue = await wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x");

    expect(issue.etat).toBe("REUSSI");
    expect(issue.montant).toBe(2000);
  });
});

describe("wave — les erreurs qui demandent un geste", () => {
  it("nomme la liste blanche d'IP, et dit qu'elle ne se défait pas seule", async () => {
    const { http } = fauxHttp([
      { statut: 403, corps: { code: "ip-not-allowed", message: "Forbidden" } },
    ]);

    await expect(
      wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x"),
    ).rejects.toThrow(/liste blanche.*account manager/s);
  });

  it("nomme la signature des requêtes manquante", async () => {
    const { http } = fauxHttp([
      { statut: 401, corps: { code: "missing-signature", message: "Missing signature" } },
    ]);

    await expect(
      wave({ ...CONFIG, http }).constater(DEMANDE.reference, "x"),
    ).rejects.toThrow(/secretSignature/);
  });
});

describe("wave — le webhook", () => {
  /** La forme de `checkout.session.completed` dans `docs.wave.com/webhook`. */
  const COMPLETE = JSON.stringify({
    id: "EV_QvEZuDSQbLdI",
    type: "checkout.session.completed",
    data: {
      id: "cos-18qq25rgr100a",
      amount: "2000",
      currency: "XOF",
      payment_status: "succeeded",
      checkout_status: "complete",
      client_reference: DEMANDE.reference,
      transaction_id: "TCN4Y4ZC3FM",
      when_completed: "2026-12-05T09:58:12Z",
    },
  });

  const t = (): string => String(Math.floor(Date.now() / 1000));
  const v1 = (corps: string, horodatage: string, secret = SECRET): string =>
    createHmac("sha256", secret).update(`${horodatage}${corps}`).digest("hex");
  const signe = (corps: string, horodatage = t()): Record<string, string> => ({
    "wave-signature": `t=${horodatage},v1=${v1(corps, horodatage)}`,
  });

  it("lit un événement signé", () => {
    const issue = wave(CONFIG).lireWebhook(COMPLETE, signe(COMPLETE));

    expect(issue?.reference).toBe(DEMANDE.reference);
    expect(issue?.etat).toBe("REUSSI");
    expect(issue?.montant).toBe(2000);
    expect(issue?.identifiantFournisseur).toBe("cos-18qq25rgr100a");
  });

  it("accepte une signature parmi plusieurs, comme pendant une rotation", () => {
    const h = t();
    const entetes = {
      "wave-signature": `t=${h},v1=${"0".repeat(64)},v1=${v1(COMPLETE, h)}`,
    };
    expect(wave(CONFIG).lireWebhook(COMPLETE, entetes)?.etat).toBe("REUSSI");
  });

  it("refuse un corps modifié en route", () => {
    const entetes = signe(COMPLETE);
    const altere = COMPLETE.replace('"amount":"2000"', '"amount":"200000"');

    expect(() => wave(CONFIG).lireWebhook(altere, entetes)).toThrow(SignatureInvalide);
  });

  it("refuse un événement rejoué au-delà de cinq minutes", () => {
    const vieux = String(Math.floor(Date.now() / 1000) - 301);
    expect(() => wave(CONFIG).lireWebhook(COMPLETE, signe(COMPLETE, vieux))).toThrow(
      SignatureInvalide,
    );
  });

  it("refuse aussi un horodatage venu du futur", () => {
    const futur = String(Math.floor(Date.now() / 1000) + 301);
    expect(() => wave(CONFIG).lireWebhook(COMPLETE, signe(COMPLETE, futur))).toThrow(
      SignatureInvalide,
    );
  });

  it("accepte le secret partagé, l'autre mode que Wave propose", () => {
    const issue = wave(CONFIG).lireWebhook(COMPLETE, {
      authorization: `Bearer ${SECRET}`,
    });
    expect(issue?.etat).toBe("REUSSI");
  });

  it("refuse un secret partagé qui n'est pas le bon", () => {
    expect(() =>
      wave(CONFIG).lireWebhook(COMPLETE, { authorization: "Bearer autre" }),
    ).toThrow(SignatureInvalide);
  });

  it("refuse quand aucune preuve n'accompagne l'événement", () => {
    expect(() => wave(CONFIG).lireWebhook(COMPLETE, {})).toThrow(SignatureInvalide);
  });

  /**
   * L'exemple de Wave ne porte ni référence ni montant, et « you may receive
   * multiple failures before a success ». Conclure à l'échec couperait un
   * abonné qui va peut-être payer à la tentative suivante.
   */
  it("ignore l'événement d'échec, qui ne porte pas notre référence", () => {
    const echec = JSON.stringify({
      id: "EV_8bO0d7TwW6Eq",
      type: "checkout.session.payment_failed",
      data: {
        id: "cos-18qq25rgr100a",
        payment_status: "failed",
        checkout_status: "failed",
        last_payment_error: { code: "insufficient-funds", message: "Insufficient balance" },
      },
    });

    expect(wave(CONFIG).lireWebhook(echec, signe(echec))).toBeNull();
  });

  it("l'ignorerait encore s'il portait un jour notre référence", () => {
    // Inventé : aucun exemple de Wave ne le montre. C'est le type qui décide,
    // pas l'absence du champ — sinon un ajout côté Wave changerait notre
    // comportement sans que rien ne le dise.
    const echec = JSON.stringify({
      id: "EV_8bO0d7TwW6Eq",
      type: "checkout.session.payment_failed",
      data: {
        id: "cos-18qq25rgr100a",
        client_reference: DEMANDE.reference,
        payment_status: "cancelled",
        checkout_status: "complete",
      },
    });

    expect(wave(CONFIG).lireWebhook(echec, signe(echec))).toBeNull();
  });

  it("ignore poliment ce qui n'est pas un paiement de session", () => {
    const autre = JSON.stringify({
      id: "AE_ijzo7oGgrlM8",
      type: "b2b.payment_received",
      data: { id: "b2b-1ndjb8dj81008", amount: "39800", currency: "XOF" },
    });

    expect(wave(CONFIG).lireWebhook(autre, signe(autre))).toBeNull();
  });
});

describe("verifierWave", () => {
  it("refuse quand le secret est vide", () => {
    expect(verifierWave("{}", { authorization: "Bearer " }, "")).toBe(false);
  });

  it("refuse un en-tête sans horodatage", () => {
    expect(verifierWave("{}", { "wave-signature": "v1=abc" }, SECRET)).toBe(false);
  });

  it("ne se laisse pas piéger par une signature de mauvaise longueur", () => {
    const t = String(Math.floor(MAINTENANT.getTime() / 1000));
    expect(
      verifierWave("{}", { "wave-signature": `t=${t},v1=court` }, SECRET, MAINTENANT),
    ).toBe(false);
  });
});
