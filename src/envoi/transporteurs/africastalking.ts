import { httpParDefaut, type Http } from "../../http";
import { enE164, ErreurPasserelle, type Remise, type TransporteurSms } from "../port";
import { chaine, objet } from "./appel";

/**
 * Africa's Talking — le SMS par un agrégateur africain, et un vrai bac à sable.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * D'OÙ VIENT CE QUI EST ÉCRIT ICI
 *
 * Leur documentation (`developers.africastalking.com`) est une application
 * Vue : la page qu'on télécharge est une coquille vide, et son silence ne
 * prouve rien. Ce fichier repose donc sur trois sources, lues le 5 décembre
 * 2026 :
 *
 *   — le **SDK Node officiel**, `AfricasTalkingLtd/africastalking-node.js`,
 *     commit `68449f9` du 9 octobre 2026, `lib/common.js` et `lib/sms.js` :
 *     l'adresse, les champs du formulaire, l'en-tête, le statut de succès ;
 *   — deux articles du **centre d'aide** : `help.africastalking.com/en/
 *     articles/16150386-messaging-error-codes` (les codes par destinataire)
 *     et `.../742491-why-did-my-messages-fail` (le caractère `%`) ;
 *   — la **fiche `afrotools`** `specs/communications/africastalking/send_sms`,
 *     `origin/main` du 4 décembre 2026, vérifiée en bac à sable par un tiers
 *     le 29 octobre 2026 (afrotools#168) — pour la réponse 409 du Nigeria et
 *     le nom d'utilisateur `sandbox`, qu'elle cite de la documentation.
 *
 * Rien de ce fichier n'a encore été mesuré par nous contre le vrai service :
 * c'est ce que fait `npm run bac-a-sable-africastalking`.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * L'ANCIENNE ADRESSE, PARCE QUE C'EST LA SEULE QUI A UN BAC À SABLE
 *
 * Leur documentation range désormais `POST /version1/messaging` sous « Bulk
 * (legacy) » ; la nouvelle, `/version1/messaging/bulk`, n'a pas de bac à sable
 * (« coming soon », cité par la fiche). Leur propre SDK n'a pas encore changé
 * — lu dans `lib/sms.js` :
 *
 *     TO DO -> once the sandbox for new bulk SMS is live:
 *     - Change the endpoint to the new bulk SMS endpoint
 *
 * On suit le SDK. Le jour où il change, ce fichier change avec lui.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE NOM D'UTILISATEUR CHOISIT L'ADRESSE
 *
 * Cité par la fiche, de leur page « Authentication » : « When working with the
 * sandbox(our dev environment), the username is always sandbox. » Ailleurs,
 * c'est celui de l'application. L'exemple de la fiche tire donc l'adresse du
 * nom, et on fait pareil : l'hôte n'a pas deux réglages à accorder entre eux.
 *
 * Ce qu'Africa's Talking répond à un nom `sandbox` envoyé en production, nous
 * ne l'avons ni lu ni mesuré.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * « SENT » NE VEUT PAS DIRE « REÇU »
 *
 * Lu dans l'article des codes d'erreur : le `statusCode` par destinataire dit
 * si Africa's Talking a **accepté** le message — 100, 101, 102 — et non s'il
 * est arrivé. La remise réelle vient plus tard, par un rapport de livraison
 * que Ndank ne reçoit pas : le port `Transporteur` ne connaît que l'envoi.
 * C'est la même limite que Twilio, dont `queued` ne dit pas davantage.
 *
 * Un code d'erreur — 401 à 502 — lève, avec son nom. `envoiCompose` le
 * rattrape et le journal porte la cause : « 402 InvalidSenderId » se répare en
 * une minute, un `injoignable` muet ne se répare pas.
 */

const ADRESSE = "https://api.africastalking.com/version1/messaging";
const ADRESSE_BAC_A_SABLE = "https://api.sandbox.africastalking.com/version1/messaging";

export interface ConfigAfricastalking {
  /** Le nom de l'application. `sandbox` en bac à sable — c'est lui qui choisit l'adresse. */
  utilisateur: string;
  /**
   * La clé d'API.
   *
   * Lu dans la fiche `afrotools` : en générer une nouvelle **invalide
   * l'ancienne**. Une clé régénérée « pour essayer » coupe l'envoi en
   * production jusqu'à ce que la nouvelle y soit posée.
   */
  cleApi: string;
  /**
   * L'identifiant d'expéditeur, alphanumérique ou code court.
   *
   * Facultatif pour Africa's Talking, qui envoie alors sous `AFRICASTKNG` —
   * mais dans quels pays ce nom par défaut est remis, leur documentation ne
   * le dit pas (question ouverte de la fiche). En production, prenez-en un
   * validé pour vos pays : l'article sur les échecs cite « rejected by
   * gateway » quand l'expéditeur n'est pas rattaché au compte.
   */
  expediteur?: string;
  /** Voir `enE164` : `"225"` pour la Côte d'Ivoire, zéro de tête gardé. */
  indicatifParDefaut?: string;
  retirerZeroDeTete?: boolean;
  http?: Http;
}

export const CHAMPS_AFRICASTALKING = ["utilisateur", "cleApi"] as const;

/** Lu dans l'article des codes : accepté, envoyé à l'opérateur, en file. */
const ACCEPTES = new Set([100, 101, 102]);

/** Ce qu'un code de refus veut dire, quand l'hôte peut y faire quelque chose. */
const EXPLICATIONS: Readonly<Record<number, string>> = {
  401: "retenu par leur contrôle des risques — fréquent sur un compte neuf ; leur support le lève",
  402: "l'identifiant d'expéditeur n'est pas validé pour ce pays — voir `expediteur`",
  403: "numéro mal formé — voir `indicatifParDefaut`",
  405: "solde insuffisant sur le compte Africa's Talking",
  406: "le destinataire s'est désinscrit",
  409: "refus « ne pas déranger » au Nigeria, hors de la plage horaire permise à un expéditeur promotionnel",
};

export function africastalking(config: ConfigAfricastalking): TransporteurSms {
  const http = config.http ?? httpParDefaut;
  const adresse = config.utilisateur === "sandbox" ? ADRESSE_BAC_A_SABLE : ADRESSE;

  const numeroDe = (telephone: string): string | null =>
    enE164(telephone, config.indicatifParDefaut, {
      retirerZeroDeTete: config.retirerZeroDeTete === true,
    });

  return {
    nom: "africastalking",
    canal: "sms",

    disponible(ou) {
      return ou.telephone !== null && numeroDe(ou.telephone) !== null;
    },

    async envoyer(ou, contenu): Promise<Remise> {
      if (ou.telephone === null) return { parti: false, reference: null };

      const destination = numeroDe(ou.telephone);
      if (destination === null) return { parti: false, reference: null };

      // `bulkSMSMode=1` : c'est ce que pose leur SDK pour un envoi ordinaire,
      // et la valeur par défaut que cite la fiche.
      const champs = new URLSearchParams({
        username: config.utilisateur,
        to: destination,
        message: sansPourcent(contenu.texte),
        bulkSMSMode: "1",
        ...(config.expediteur ? { from: config.expediteur } : {}),
      });

      const reponse = await http({
        methode: "POST",
        url: adresse,
        entetes: {
          apiKey: config.cleApi,
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        corps: champs.toString(),
      });

      // Le 409 du Nigeria porte un corps ordinaire, avec le refus dans le
      // destinataire : on le lit comme un succès pour en tirer la cause.
      const lisible = (reponse.statut >= 200 && reponse.statut < 300) || reponse.statut === 409;
      if (!lisible) {
        throw new ErreurPasserelle("africastalking", reponse.statut, reponse.corps);
      }

      let lu: unknown;
      try {
        lu = JSON.parse(reponse.corps);
      } catch {
        throw new ErreurPasserelle(
          "africastalking",
          reponse.statut,
          reponse.corps,
          `africastalking a répondu ${reponse.statut} avec autre chose que du JSON`,
        );
      }

      const donnees = objet(objet(lu)["SMSMessageData"]);
      const destinataires = Array.isArray(donnees["Recipients"]) ? donnees["Recipients"] : [];

      if (destinataires.length === 0) {
        // Aucune source lue ne décrit ce cas. S'il arrive, la seule raison
        // possible est dans `Message` : rendre `parti: false` sans rien dire
        // la perdrait.
        throw new ErreurPasserelle(
          "africastalking",
          reponse.statut,
          reponse.corps,
          `africastalking n'a retenu aucun destinataire : ${chaine(donnees["Message"]) ?? "sans raison donnée"}`,
        );
      }

      const destinataire = objet(destinataires[0]);
      const code = Number(destinataire["statusCode"]);
      const identifiant = chaine(destinataire["messageId"]);
      // Lu dans la fiche : le 409 rend `messageId: "None"`. Ce n'est pas un
      // identifiant, et le garder relierait un rapport de livraison à rien.
      const reference = identifiant !== null && identifiant !== "None" ? identifiant : null;

      if (!ACCEPTES.has(code)) {
        const statut = chaine(destinataire["status"]) ?? "sans statut";
        const explication = EXPLICATIONS[code];
        throw new ErreurPasserelle(
          "africastalking",
          reponse.statut,
          reponse.corps,
          `africastalking a refusé ${destination} : ${code} ${statut}` +
            (explication ? ` — ${explication}.` : "."),
        );
      }

      return { parti: true, reference };
    },
  };
}

/**
 * Le texte, sans `%` qui ne soit pas un encodage d'URL.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * UN SUCCÈS QUI ÉCHOUE PLUS TARD
 *
 * Lu le 5 décembre 2026, `help.africastalking.com/en/articles/742491` :
 * « Another reason that messages may fail to be sent is if they have the (%)
 * percentage character in the text. » L'article le range parmi les causes
 * d'échec **à la livraison** — après un `101 Sent` que ce transporteur
 * compterait comme parti. Ndank ne lit pas les rapports de livraison : la
 * relance serait notée, et ne serait jamais arrivée.
 *
 * Un nom d'offre comme « Pass -50% » suffit. On écrit donc « pour cent ».
 *
 * Le `%` d'un lien encodé — `%20`, `%C3` — reste : le retirer casserait le
 * lien, qui est la seule partie du SMS qui doit marcher à coup sûr. S'il fait
 * échouer la livraison, nous ne le savons pas — l'article ne dit ni pourquoi
 * ni dans quels cas.
 *
 * Le remplacement allonge le texte, et le compte de segments que la rédaction
 * a fait n'est plus exact : un SMS d'un segment peut en coûter deux. C'est
 * moins cher qu'un SMS qui n'arrive pas.
 */
export function sansPourcent(texte: string): string {
  return texte.replace(/ ?%(?![0-9A-Fa-f]{2})/g, " pour cent");
}
