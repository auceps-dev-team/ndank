import { describe, expect, it } from "vitest";

import type { Http, Requete } from "../../http";
import type { Coordonnees, Message } from "../../ports";
import { ErreurPasserelle } from "../port";
import { redigerSms } from "../redaction";
import { africastalking, sansPourcent } from "./africastalking";

const OU: Coordonnees = {
  nom: "Awa",
  courriel: null,
  telephone: "+2250700000000",
  appareils: [],
};

const MESSAGE: Message = {
  cle: "2026-02-09:3",
  destinataire: "Awa",
  offre: "Pass Créateur",
  montant: "2 000 F CFA",
  lien: "https://ndank.test/valider/ab-1",
  joursRestants: 1,
  dernier: true,
};

/** La réponse que cite l'article « Why did my messages fail? ». */
const ENVOYE = {
  SMSMessageData: {
    Message: "Sent to 1/1 Total Cost: KES 0.8000",
    Recipients: [
      {
        statusCode: 101,
        number: "+2250700000000",
        cost: "KES 0.8000",
        status: "Success",
        messageId: "ATXid_03cb5ecf11ce748794c0f9a85c276259",
      },
    ],
  },
};

function refuse(statusCode: number, status: string, messageId = "None") {
  return {
    SMSMessageData: {
      Message: "Sent to 0/1 Total Cost: 0",
      Recipients: [{ statusCode, number: "+2250700000000", cost: "0", status, messageId }],
    },
  };
}

function fausseHttp(corps: unknown, statut = 201) {
  const requetes: Requete[] = [];
  const http: Http = async (requete) => {
    requetes.push(requete);
    return { statut, corps: typeof corps === "string" ? corps : JSON.stringify(corps) };
  };
  return { http, requetes };
}

const construire = (http: Http, autre: Partial<Parameters<typeof africastalking>[0]> = {}) =>
  africastalking({ utilisateur: "sandbox", cleApi: "atsk_test", http, ...autre });

describe("africastalking — la requête", () => {
  it("envoie un formulaire au bac à sable, la clé dans l'en-tête apiKey", async () => {
    const f = fausseHttp(ENVOYE);

    const remise = await construire(f.http).envoyer(OU, redigerSms(MESSAGE));

    expect(remise).toEqual({ parti: true, reference: "ATXid_03cb5ecf11ce748794c0f9a85c276259" });

    const r = f.requetes[0]!;
    expect(r.methode).toBe("POST");
    expect(r.url).toBe("https://api.sandbox.africastalking.com/version1/messaging");
    expect(r.entetes["apiKey"]).toBe("atsk_test");
    expect(r.entetes["Accept"]).toBe("application/json");
    expect(r.entetes["Content-Type"]).toBe("application/x-www-form-urlencoded");

    const champs = new URLSearchParams(r.corps!);
    expect(champs.get("username")).toBe("sandbox");
    expect(champs.get("to")).toBe("+2250700000000");
    expect(champs.get("message")).toBe(redigerSms(MESSAGE).texte);
    expect(champs.get("bulkSMSMode")).toBe("1");
    expect(champs.has("from")).toBe(false);
  });

  it("un autre nom d'utilisateur part en production", async () => {
    const f = fausseHttp(ENVOYE);
    await construire(f.http, { utilisateur: "baobart" }).envoyer(OU, redigerSms(MESSAGE));

    expect(f.requetes[0]!.url).toBe("https://api.africastalking.com/version1/messaging");
    expect(new URLSearchParams(f.requetes[0]!.corps!).get("username")).toBe("baobart");
  });

  it("pose l'expéditeur quand il est donné", async () => {
    const f = fausseHttp(ENVOYE);
    await construire(f.http, { expediteur: "BAOBART" }).envoyer(OU, redigerSms(MESSAGE));

    expect(new URLSearchParams(f.requetes[0]!.corps!).get("from")).toBe("BAOBART");
  });

  it("préfixe l'indicatif, et garde le zéro de tête ivoirien", async () => {
    const f = fausseHttp(ENVOYE);
    await construire(f.http, { indicatifParDefaut: "225" }).envoyer(
      { ...OU, telephone: "07 00 00 00 00" },
      redigerSms(MESSAGE),
    );

    expect(new URLSearchParams(f.requetes[0]!.corps!).get("to")).toBe("+2250700000000");
  });

  it("n'appelle pas sans numéro joignable", async () => {
    const f = fausseHttp(ENVOYE);
    const t = construire(f.http);

    expect(t.disponible!({ ...OU, telephone: null })).toBe(false);
    expect(t.disponible!({ ...OU, telephone: "07 00 00 00 00" })).toBe(false);
    expect(t.disponible!(OU)).toBe(true);

    expect(await t.envoyer({ ...OU, telephone: null }, redigerSms(MESSAGE))).toEqual({
      parti: false,
      reference: null,
    });
    expect(await t.envoyer({ ...OU, telephone: "07 00 00 00 00" }, redigerSms(MESSAGE))).toEqual({
      parti: false,
      reference: null,
    });
    expect(f.requetes).toHaveLength(0);
  });
});

describe("africastalking — ce qui est parti", () => {
  it.each([100, 101, 102])("le code %i est accepté", async (code) => {
    const f = fausseHttp(refuse(code, "Queued", `ATXid_${code}`));
    const remise = await construire(f.http).envoyer(OU, redigerSms(MESSAGE));
    expect(remise).toEqual({ parti: true, reference: `ATXid_${code}` });
  });

  it("un code numérique rendu en chaîne compte aussi", async () => {
    const f = fausseHttp(refuse("101" as unknown as number, "Success", "ATXid_1"));
    expect((await construire(f.http).envoyer(OU, redigerSms(MESSAGE))).parti).toBe(true);
  });

  it("accepte tout 2xx, pas seulement le 201 de leur SDK", async () => {
    const f = fausseHttp(ENVOYE, 200);
    expect((await construire(f.http).envoyer(OU, redigerSms(MESSAGE))).parti).toBe(true);
  });
});

describe("africastalking — ce qui ne l'est pas, et pourquoi", () => {
  it.each([
    [402, "InvalidSenderId", /402 InvalidSenderId — l'identifiant d'expéditeur/],
    [405, "InsufficientBalance", /405 InsufficientBalance — solde insuffisant/],
    [401, "RiskHold", /401 RiskHold — retenu par leur contrôle des risques/],
    [403, "InvalidPhoneNumber", /403 InvalidPhoneNumber — numéro mal formé/],
    [406, "UserInBlacklist", /406 UserInBlacklist — le destinataire s'est désinscrit/],
    [407, "CouldNotRoute", /407 CouldNotRoute\.$/],
  ])("le code %i lève en le nommant", async (code, status, attendu) => {
    const f = fausseHttp(refuse(code, status));
    const erreur = await construire(f.http)
      .envoyer(OU, redigerSms(MESSAGE))
      .catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(ErreurPasserelle);
    expect((erreur as Error).message).toMatch(attendu);
    expect((erreur as Error).message).toContain("+2250700000000");
  });

  it("le 409 du Nigeria se lit malgré son statut HTTP, et sa cause sort", async () => {
    const f = fausseHttp(refuse(409, "DoNotDisturbRejection"), 409);
    await expect(construire(f.http).envoyer(OU, redigerSms(MESSAGE))).rejects.toThrow(
      /409 DoNotDisturbRejection — refus « ne pas déranger » au Nigeria/,
    );
  });

  it("un 409 qui porterait un code accepté part, sans garder « None » pour identifiant", async () => {
    const f = fausseHttp(refuse(101, "Success", "None"), 409);
    expect(await construire(f.http).envoyer(OU, redigerSms(MESSAGE))).toEqual({
      parti: true,
      reference: null,
    });
  });

  it("un autre statut HTTP lève avec le corps", async () => {
    const f = fausseHttp("The supplied authentication is invalid", 401);
    const promesse = construire(f.http).envoyer(OU, redigerSms(MESSAGE));
    await expect(promesse).rejects.toThrow(/africastalking a répondu 401 : The supplied authentication/);
  });

  it("un 2xx qui n'est pas du JSON lève en le disant", async () => {
    const f = fausseHttp("<Response><SMSMessageData/></Response>");
    await expect(construire(f.http).envoyer(OU, redigerSms(MESSAGE))).rejects.toThrow(
      /autre chose que du JSON/,
    );
  });

  it("une réponse sans destinataire lève avec la raison de `Message`", async () => {
    const f = fausseHttp({ SMSMessageData: { Message: "InvalidSenderId", Recipients: [] } });
    await expect(construire(f.http).envoyer(OU, redigerSms(MESSAGE))).rejects.toThrow(
      /aucun destinataire : InvalidSenderId/,
    );
  });

  it("un corps vide lève aussi — rien ne dit que c'est parti", async () => {
    const f = fausseHttp("{}");
    await expect(construire(f.http).envoyer(OU, redigerSms(MESSAGE))).rejects.toThrow(
      /aucun destinataire : sans raison donnée/,
    );
  });
});

describe("africastalking — le caractère %", () => {
  it("le remplace dans le texte envoyé", async () => {
    const f = fausseHttp(ENVOYE);
    const sms = redigerSms({ ...MESSAGE, offre: "Pass -50%" });
    expect(sms.texte).toContain("%");

    await construire(f.http).envoyer(OU, sms);

    const envoye = new URLSearchParams(f.requetes[0]!.corps!).get("message")!;
    expect(envoye).not.toContain("%");
    expect(envoye).toContain("Pass -50 pour cent");
  });

  it.each([
    ["Pass -50%", "Pass -50 pour cent"],
    ["Pass -50 %", "Pass -50 pour cent"],
    ["100%.", "100 pour cent."],
    ["%", " pour cent"],
    ["https://x.test/a%20b", "https://x.test/a%20b"],
    ["https://x.test/%C3%A9", "https://x.test/%C3%A9"],
    ["50%, puis https://x.test/a%2Fb", "50 pour cent, puis https://x.test/a%2Fb"],
    ["sans rien", "sans rien"],
  ])("%j devient %j", (avant, apres) => {
    expect(sansPourcent(avant)).toBe(apres);
  });
});
