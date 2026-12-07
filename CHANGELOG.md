# Journal des versions

Ndank suit un versionnage simple : `+0.1.0` pour une modification majeure ou
importante, `+0.0.1` pour une modification mineure ou une correction, rien pour
le reste.

---

## 0.28.1

Une épreuve contre un vrai PostgreSQL, et ce qu'elle a trouvé à sa première
exécution : trois requêtes du niveau 2 que la base refusait, sous Prisma 6 comme
sous Prisma 7, et qui passaient tous les tests depuis la 0.13.0. Et six exemples
de la documentation qui, recopiés, empêchaient une application correctement
configurée de démarrer.

### Corrigé — trois requêtes du niveau 2 que la base refusait

Mesuré le 6 décembre 2026, Prisma 6.19.3 et 7.10.1, mêmes messages :

| Requête | Ce que Prisma répondait | Ce que l'hôte voyait |
|---|---|---|
| `tableau.compterRelances` | « Invalid value for argument `has`. Expected Canal. » | toute la route de l'argent du tableau de bord en erreur : elle attend cette requête dans un `Promise.all` |
| `signauxPrisma().envois` | la même | « Impossible de vérifier : ENVOIS » au bilan de santé, et l'alerte « canal mort » muette |
| `signauxPrisma().signaturesRefusees` | « Unknown argument `projetId` » | « Impossible de vérifier : SIGNATURES_REFUSEES », et l'alerte muette |

Les deux premières envoyaient les canaux en majuscules ; l'énumération `Canal`
est en minuscules depuis sa création, en 0.4.0. La troisième filtrait
`WebhookRecu` sur un `projetId` que ce modèle n'a pas : elle compte désormais
les `webhook.SIGNATURE` du journal, que `journalPrisma` cloisonne par projet et
que le gestionnaire écrit exactement quand `signatureValide` est faux. **Aucune
colonne ajoutée, aucune migration à faire.** `canaux` dans `ReglagesSignaux`
accepte les deux casses : un hôte qui écrivait `["SMS"]` n'a rien à changer.

Pourquoi rien ne l'avait vu : le faux client des tests accepte n'importe quelle
chaîne, et ses tests vérifiaient `"COURRIEL"` — la valeur fautive ; le type
`ClientNdank` est délibérément lâche, donc `tsc` et `epreuve-prisma` ne
voyaient rien non plus. Les tests comparent maintenant les valeurs envoyées à
l'énumération **lue dans le schéma**, et vérifient que `WebhookRecu` n'est pas
interrogé ; rejoués contre l'ancien code, sept échouent.

`docs/eprouve.md` cochait « le filtre JSON de `signauxPrisma` » d'après un
relevé du 4 septembre dans Baobart. Ce relevé portait sur la clause et reste
vrai ; la fonction qui l'emploie ne l'était pas. La page le dit désormais.

### Corrigé — `process.env` passé tel quel au registre

Six exemples, dans `docs/encaissement.md`, `docs/relances.md`, `docs/sms.md` et
deux commentaires du code, passaient `process.env` au registre. Le registre
attend des champs nommés — `cleApi` —, l'environnement porte `RESEND_CLE_API`.
Mesuré le 6 décembre 2026 : un environnement complet, nommé comme
`.env.example`, y est déclaré vide — `champsManquants("mtn", …)` rend les quatre
champs, et non `["cleAbonnement"]` comme l'exemple le promettait. Faux depuis la
0.6.0 : les champs s'appelaient déjà `sid`, et le même commit écrivait
`TWILIO_SID` dans `.env.example`. Les exemples construisent maintenant l'objet,
et un test refuse toute ligne qui passerait `process.env` tel quel.

### Corrigé — `.env.example` ne nommait pas trois intégrations branchées

lomi., Bictorys et la passerelle Android y manquaient — relevé en 0.26.0, pas
corrigé alors. Un test vérifie désormais que chaque champ requis de chaque
fournisseur et de chaque passerelle y a sa ligne, selon la convention du
fichier (`cleSecrete` → `LOMI_CLE_SECRETE`). Avant correction, il nommait les
huit absentes.

### Ajouté — `npm run epreuve-base`, et dans la CI

Un PostgreSQL jetable dans Docker ; pour chaque version de Prisma que le dépôt
valide, un projet créé par `mkdtemp` qui installe Ndank par son nom ; le schéma
poussé ; puis un même scénario de trente et une étapes — souscription, passage
quotidien, paiement manuel dans un vrai `$transaction`, gestes, tableau de
bord, journal, signaux. Prisma 6 avec `prisma-client-js`, Prisma 7 avec
`prisma-client` et `@prisma/adapter-pg`. Mesuré le 7 décembre 2026 : trente et
une étapes passées, résultats identiques sous les deux versions, identifiants
et horodatages du jour mis à part.

### Changé — `actions/checkout` et `actions/setup-node` en v7

Les v4 tournaient sous Node 20, que GitHub déprécie. Lu le 6 décembre 2026 dans
leurs `action.yml` : `node24` pour les deux v7. Leurs notes de version, de la v5
à la v7, ne touchent rien de ce que la CI emploie.

### Ce qui reste ouvert

- **La CI n'a pas encore tourné** avec les actions v7 ni avec `epreuve-base` :
  elle ne tourne qu'au push. En particulier, que le Node 22 de la CI charge le
  client TypeScript de Prisma 7 n'est pas mesuré — le script le vérifie et
  s'arrête en le disant, plutôt qu'au milieu du scénario.
- **Le scénario ne pose pas toutes les requêtes** : `clore` et
  `battements.echouer`, entre autres, n'y passent pas. Une requête qui n'y est
  pas n'est vérifiée que contre le faux client.
- **Baobart n'a pas été vérifié** : s'il emploie `signauxPrisma` ou la route de
  l'argent, il a vécu ces trois erreurs ; la recherche dans son dépôt a dépassé
  son délai.
- **Une question, pas un défaut** : `statistiques` mesure le retard d'un
  paiement à `compteLe`, que `versementManuel` pose à l'instant de la saisie.
  Un paiement reçu à l'heure mais saisi en retard compte donc ce retard à
  l'abonné. Lu dans le code ; pas tranché.

### La fiche de cette version

| | |
|---|---|
| **Périmètre** | Ce qui ne demande aucune clé : `.env.example` comparé à ce que le code exige, et non seulement les deux clés relevées ; l'avertissement Node 20 de la CI, d'après ce que les actions déclarent ; le niveau 2 contre une vraie base, sous les deux Prisma ; ce qu'en reçoit l'hôte. |
| **Matière brute** | Les champs que déclarent les registres et le comportement mesuré de `champsManquants` et `verifierEnvoi` ; les `action.yml` et notes de version des deux actions, lus par l'API GitHub ; un vrai PostgreSQL, avant toute correction. |
| **Mode opératoire** | Chaque nouveau test vu échouer contre l'ancien code avant de passer ; l'historique (`git log -S`) pour dater chaque défaut et chercher ce qui aurait pu le rendre juste ; le même scénario sous les deux Prisma ; suite complète une seule fois ; `tsc` ; `schema` ; `epreuve-paquet` ; `epreuve-prisma` ; `epreuve-base`. |
| **Preuve** | Mesuré le 7 décembre 2026 : 971 tests sur 971 dans 43 fichiers ; `tsc` vert ; modèles valides sous Prisma 7.10.1 et 6.19.3 ; 34 chemins en ESM et en CJS ; `epreuve-prisma` et son témoin ; `epreuve-base`, trente et une étapes identiques sous les deux versions, après en avoir vu quatre échouer la veille. **Manque** : la CI, qui ne tournera qu'au push. |

---

## 0.28.0

Deux montées majeures d'outillage — Vitest 3 → 5, Prisma 6 → 7 — et une
question tranchée par la mesure : un hôte en Prisma 7 peut-il brancher le
niveau 2 ? Oui, sans conversion ; et c'est désormais vérifié à chaque passage
de la CI, pas seulement affirmé.

### Changé — Vitest 5.1.2

Les deux guides de migration lus à leur source, `docs/guide/migration` du dépôt
de Vitest aux étiquettes `v4.1.12` et `v5.1.2`. Ce qui pouvait toucher Ndank a
été cherché dans le dépôt, et rien ne l'a touché :

- `dist/` n'est plus exclu par défaut depuis Vitest 4 — la suite compte
  toujours 42 fichiers, aucun n'en vient ;
- `clearMocks` est actif par défaut, les assertions asynchrones non attendues
  échouent, `toThrow("")` change de sens — le dépôt n'emploie aucun espion, et
  ses `rejects` sont tous attendus ;
- les horloges factices, seule API de simulation employée, ne portent que sur
  `Date`.

Vitest 5 exige Node 22.12 ; la CI tourne en Node 22. Il tire Vite 8, dont les
binaires natifs par plateforme sont bien dans le verrou pour Linux — un verrou
fait sous Windows peut les omettre, c'est vérifié.

**Ce qui a changé pour qui lance les tests** : `--poolOptions` n'existe plus.
Pour borner les processus, `--maxWorkers=2`. Mesuré : l'ancienne forme lève
« Unknown option `--poolOptions` » — un échec franc, pas un réglage ignoré.

### Changé — Prisma 7.10.1, et le schéma validé par les deux versions

Le guide `upgrade-prisma-orm/v7` lu à sa source (dépôt `prisma/docs`, commit
`9d9e2cf` du 26 novembre 2026). Il dit les champs `url` du `datasource`
« deprecated » ; le CLI dit autre chose. Mesuré le 5 décembre 2026 :

| Bloc `datasource` | Prisma 6.19.3 | Prisma 7.10.1 |
|---|---|---|
| avec `url` | valide | refusé — « no longer supported in schema files » |
| sans `url` | refusé — « Argument "url" is missing » | valide |

**Aucun bloc ne passe les deux.** Les modèles, eux, passent les deux — et ce
sont eux seuls que les hôtes recopient, à la suite de leur propre schéma. Le
fichier livré est donc écrit pour Prisma 7, sans `url` ; `npm run schema` le
valide avec Prisma 7, puis en valide une copie, `url` ajoutée, avec Prisma 6,
gardé en dépendance de développement sous l'alias `prisma6`. Baobart et Ndank
App sont en Prisma 6 : les modèles qu'ils recopient restent vérifiés pour eux.

Les deux CLI déclarent le même binaire `prisma` ; le script appelle chacune par
son chemin, pour ne pas dépendre de celle que npm lie en dernier.

### Ajouté — `npm run epreuve-prisma` : un vrai client Prisma 7, passé au niveau 2

`src/prisma/client.ts` affirmait que l'hôte passe « son `PrismaClient` — qui la
satisfait structurellement ». Vrai en Prisma 6, constaté dans Baobart. Pour
Prisma 7 — un autre générateur, un dossier de sortie obligatoire, un adaptateur
de pilote —, rien ne le vérifiait : c'était un souvenir.

Le script génère un client Prisma 7 depuis nos modèles, avec le générateur
`prisma-client`, et fait compiler ce qu'un hôte écrit : `portsPrisma`,
`journalPrisma` et `signauxPrisma` importés **par le nom du paquet**, donc
depuis `dist/`. Et un témoin, privé de la table `versement`, qui doit être
refusé — sans lui, un contrôle qui accepterait tout passerait pour un contrôle
qui réussit. Il tourne dans la CI, après la construction.

`@prisma/client` entre en dépendance de développement pour cela ;
`dependencies` reste vide.

### Pas fait — Ndank App reste en Prisma 6 et Vitest 3

C'est un autre dépôt, et Prisma 7 y change davantage : un adaptateur de pilote
pour construire le client, le chargement des variables d'environnement, un
`prisma.config.ts`. Rien ne l'y oblige : il lit la 0.28.0 et son typecheck
passe.

### Ce qui reste ouvert

L'épreuve Prisma 7 vérifie les **types**. Un client Prisma 7 contre un vrai
PostgreSQL — la requête `groupBy`, le filtre JSON de `signauxPrisma`, le client
transactionnel — n'a pas tourné. Le guide prévient que les délais de connexion
changent avec l'adaptateur de pilote ; c'est chez l'hôte qu'il faudra le voir.

### La fiche de cette version

| | |
|---|---|
| **Périmètre** | Vitest 5 et Prisma 7 dans Ndank ; la compatibilité du schéma livré avec les deux versions de Prisma qu'emploient les hôtes ; celle du niveau 2 avec un client Prisma 7. |
| **Matière brute** | Les dist-tags npm, lus le 5 décembre 2026 — celui de Prisma, `latest`, pointait sur une 8.0.0-rc, d'où le choix explicite de 7.10.1 ; les deux guides Vitest et le guide Prisma 7 dans leurs dépôts ; le schéma livré, passé aux deux CLI avant tout changement. |
| **Mode opératoire** | Mesurer avant de décider, dans un dossier jetable ; chaque rupture des guides cherchée dans le dépôt ; une montée à la fois ; suite complète une fois ; `schema` avec les deux Prisma ; `tsc` ; `dist-a-jour` ; `epreuve-paquet` ; `epreuve-prisma` avec son témoin ; Ndank App par le nom du paquet, puis son typecheck. |
| **Preuve** | Mesuré le 5 décembre 2026 : 961 tests sur 961 dans 42 fichiers sous Vitest 5.1.2 ; modèles valides sous Prisma 7.10.1 et 6.19.3 ; un client Prisma 7 accepté par les trois points d'entrée, le témoin refusé ; 34 chemins en ESM et en CJS ; Ndank App lit la 0.28.0 et son typecheck passe. **Manque** : la CI GitHub, qui ne tournera qu'au push ; un client Prisma 7 contre une vraie base. |

---

## 0.27.0

Un septième adaptateur de paiement, **SasPay**, et une sixième passerelle
d'envoi, **Africa's Talking**. Les deux ont un vrai bac à sable, et chacun a son
script pour s'y éprouver. Aucun des deux ne l'a encore fait.

### Ajouté — SasPay, un agrégateur qui a un bac à sable séparé

`src/encaissement/fournisseurs/saspay.ts`. Douze devises, dont XOF et XAF, par
un checkout hébergé.

Écrit d'après la documentation de SasPay et son `openapi.json`, lus le
5 décembre 2026, et les fiches `afrotools` — celles du checkout vérifiées en bac
à sable par un tiers le 16 novembre 2026, celle du webhook le 23.

Ce qu'il fait, et d'où vient chaque choix :

- **L'adresse vient de `production`, jamais de la clé.** Lu dans leur page du
  bac à sable : une clé `sk_test_` appelée sur l'adresse de production « y traite
  de l'argent réel ». L'adaptateur refuse donc les deux mélanges — `sk_live_`
  sans `production: true`, `sk_test_` avec.
- **Il cherche avant de créer.** Leur page de création le dit elle-même :
  « `Idempotency-Key` n'est pas pris en charge sur cet endpoint ». Leur liste ne
  se filtre ni par référence ni par métadonnée : l'adaptateur pose
  `metadata.ndank_reference`, puis balaie les sessions payées et ouvertes, trois
  pages de cent au plus pour chacune. Une session payée n'est pas refaite ; une
  ouverte est reprise si elle porte le même montant, la même devise, et
  n'expire pas dans les deux minutes.
- **`REUSSI` exige `PAID` et une transaction `SUCCESS`.** Une session payée dont
  la transaction dirait autre chose reste `INCONNU`, et le brut part au journal.
- **C'est l'identifiant de la transaction qui déduplique.** Le webhook ne porte
  que lui ; `constater` rend donc le même, et non celui de la session. Sinon un
  paiement confirmé par les deux chemins serait crédité deux fois.
- **Le montant est `amount`, pas `charged` ni `net_amount`**, malgré leur
  conseil : Ndank demande si l'abonné a payé le prix, pas ce que le marchand
  encaisse.
- **Il ignore les retraits, et non tout ce qui n'est pas un paiement.** Leur
  documentation appelle le type d'un encaissement `PAIEMENT` à un endroit et
  `PAYIN` à un autre. Une liste blanche sur l'un aurait ignoré, en silence, tous
  les webhooks typés de l'autre — le succès qui chuchote. L'adaptateur écarte
  donc `RETRAIT` et `PAYOUT`, et lit le reste.
- **Il vérifie la signature** — HMAC-SHA256 de l'horodatage et du corps, cinq
  minutes de dérive, en-têtes lus sans égard à la casse, hexadécimal majuscule
  accepté — et refuse un secret vide, même face à un HMAC qui correspondrait.

54 tests, contre un faux qui rend l'enveloppe `{success, data}` de leur API.
**Trente-cinq mutations du code les font toutes échouer.** La première passe en
a laissé survivre trois — une pagination sans borne, un secret vide accepté, un
`200` portant `success: false` lu comme un succès. Trois tests ont été ajoutés.

### Ajouté — `npm run bac-a-sable-saspay`

Il ne parle qu'à `sandbox-api.saspay.me`, et refuse toute autre adresse avant le
réseau. Il crée deux sessions, les retrouve, les relit, les annule en sortant,
et tranche ce que la documentation ne dit pas : **la liste renvoie-t-elle notre
`metadata`**, et **dans quel ordre** rend-elle les sessions. En second passage,
après un paiement fait à la main avec un numéro qui finit par `0`, il constate,
puis lit le journal de livraison des webhooks pour comparer **le `data.id` du
webhook au `transaction_id` du constat**.

**Il n'a tourné que contre un faux**, dans sept cas : nominal, liste sans
`metadata`, ordre inverse, session gardée ouverte, journal avec ou sans
`metadata`, journal vide, identifiants différents. Chaque défaut injecté sort
en `✗` ou en `·`, jamais en `✓`, et aucune session n'est restée ouverte.

### Ajouté — Africa's Talking, d'après le code de leur SDK

`src/envoi/transporteurs/africastalking.ts`. C'était une fondation ; elle est
branchée.

Leur documentation est une application Vue : la page téléchargée est une
coquille vide, et son silence ne prouve rien. Le transporteur repose donc sur
leur **SDK Node officiel** (`africastalking-node.js`, commit `68449f9` du
9 octobre 2026), deux articles de leur centre d'aide, et la fiche `afrotools`
vérifiée en bac à sable par un tiers le 29 octobre 2026.

- **L'ancienne adresse, `/version1/messaging`**, parce que c'est la seule qui a
  un bac à sable. Leur propre SDK ne l'a pas encore quittée : « TO DO -> once
  the sandbox for new bulk SMS is live ».
- **Le nom d'utilisateur choisit l'adresse.** `sandbox` va au bac à sable, tout
  autre nom en production : un seul réglage.
- **Un code de refus lève, avec son nom.** 402, l'expéditeur n'est pas validé
  pour ce pays ; 405, le solde est vide ; 401, le contrôle des risques. Rendre
  `parti: false` en silence aurait compté un `injoignable` de plus, et
  personne n'aurait su qu'il suffisait de recharger le compte.
- **Le 409 du Nigeria se lit malgré son statut**, et son `messageId: "None"`
  n'est pas gardé comme identifiant.
- **Le `%` devient « pour cent ».** Lu dans leur centre d'aide : ce caractère
  fait échouer des messages **à la livraison**, après un envoi accepté. Un nom
  d'offre « Pass -50% » aurait suffi à perdre la relance sans que rien ne le
  dise. Le `%` d'un lien encodé reste.
- **`expediteur` devient facultatif.** La fondation l'exigeait ; Africa's
  Talking ne l'exige pas, et envoie alors sous `AFRICASTKNG`.

31 tests ; **vingt-quatre mutations, toutes tuées** du premier coup.

### Ajouté — `npm run bac-a-sable-africastalking`

Il force le nom `sandbox` et refuse toute autre adresse avant le réseau. Un
envoi rédigé par `redigerSms`, un numéro mal formé, une mauvaise clé. Ce que le
texte devient à l'arrivée, seul leur simulateur le montre.

Joué contre un faux, il a trouvé un défaut **dans le script lui-même** : le
numéro « +2251 » choisi pour le cas mal formé n'atteignait jamais le réseau —
`enE164` le refuse avant — et le script affichait alors la réponse de l'appel
précédent comme si c'était la sienne. Le numéro est devenu « +225123 », et la
réponse affichée est remise à zéro avant chaque essai.

### Corrigé — `docs/relances.md` ne comptait qu'une passerelle SMS livrée

Son tableau donnait `twilio` seul, alors que la passerelle Android est branchée
depuis la 0.16.0 (commit `d39ccd8`). Il porte maintenant les trois.

### Ce qui reste ouvert

**Ni SasPay ni Africa's Talking n'a parlé à son service.** Les deux scripts sont
prêts ; il manque une clé de bac à sable, posée dans le terminal de quelqu'un.
Celui de SasPay s'ouvre sans document, d'après leur page ; pour celui d'Africa's
Talking, nous ne l'avons pas lu.

Pour SasPay, deux faits restent **lus chez un tiers** et non mesurés : que notre
`metadata` revienne dans le webhook (mesuré par `afrotools` le 23 novembre), et
que le `data.id` du webhook soit le `transaction_id` du constat (lu dans le code
de leur exemple `shop-senegal`). Si le second est faux, un paiement confirmé par
les deux chemins sera compté deux fois.

Pour Africa's Talking : quelle réponse le service rend à un nom `sandbox` envoyé
en production, et dans quels pays `AFRICASTKNG` est remis — leur documentation ne
le dit pas. Et la cause exacte de l'échec sur `%` : l'article ne la donne pas.
Si c'est un défaut d'encodage du formulaire chez leurs clients, notre
remplacement est inutile, et il coûte au pire un segment de plus.

### La fiche de cette version

| | |
|---|---|
| **Périmètre** | Un adaptateur SasPay complet et son script de bac à sable ; un transporteur Africa's Talking, son branchement au registre et son script ; ce qui, dans le dépôt, les disait non branchés. |
| **Matière brute** | La documentation et l'`openapi.json` de SasPay ; le code du SDK Node officiel d'Africa's Talking (`lib/common.js`, `lib/sms.js`, commit `68449f9`) ; deux articles de leur centre d'aide, lus dans leur HTML ; les fiches `afrotools` et leur statut de vérification, sur `origin/main` du 4 décembre 2026. |
| **Mode opératoire** | Chaque citation retrouvée à la source avant d'entrer ; tests fichier par fichier ; cinquante-neuf mutations, chacune devant faire échouer un test ; les deux scripts joués contre un faux `fetch`, défauts injectés compris ; suite complète une seule fois ; `tsc` ; `dist-a-jour` ; `epreuve-paquet` ; un appel depuis Ndank App par le nom du paquet, puis son typecheck. |
| **Preuve** | Mesuré le 5 décembre 2026 : 961 tests sur 961 dans 42 fichiers, 35 mutations sur 35 pour SasPay et 24 sur 24 pour Africa's Talking, typecheck vert, paquet à jour, 34 chemins chargés en ESM et en CJS, Ndank App lit la 0.27.0, voit SasPay et Africa's Talking branchés, et son typecheck passe. **Manque** : tout appel aux vrais services. |

---

## 0.26.0

Un sixième adaptateur de paiement, **Wave**, écrit sans un seul appel à son API.
Et une question tranchée pour Flutterwave : on ne migre pas vers la v4.

### Ajouté — Wave, d'après sa documentation, et rien d'autre

`src/encaissement/fournisseurs/wave.ts`. Wave était une fondation : il
déclarait ses champs et levait à chaque verbe. Il est maintenant branché.

**Il n'a jamais été appelé**, et c'est la première chose à savoir. Wave ne
documente aucun bac à sable : lu le 5 décembre 2026 dans le HTML brut de
`docs.wave.com` — `checkout`, `webhook`, `business` —, une seule adresse de
base, celle de production, et des clés liées à un vrai portefeuille. Les
fiches `afrotools` de Wave ont servi de carte ; aucune n'est `verified`, et
chaque fait repris d'elles a été retrouvé dans les pages de Wave avant
d'entrer.

Ce qu'il fait, et d'où vient chaque choix :

- **Il refuse de démarrer sans `production: true`.** Faute de bac à sable, il
  n'y a pas de clé de test à distinguer d'une clé de production : toute clé Wave
  déplace de l'argent réel. C'est le quatrième refus de démarrage du dépôt, et
  le seul qui ne regarde pas la clé.
- **Il cherche avant de créer.** Wave ne documente aucun en-tête d'idempotence.
  Comme pour lomi., l'adaptateur cherche par `client_reference` : une session
  payée n'est pas refaite, une session ouverte est reprise — si elle porte le
  même montant, et n'expire pas dans les deux minutes.
- **`REUSSI` exige `complete` et `succeeded` à la fois.** Une session ouverte
  reste `EN_ATTENTE` quelle que soit sa dernière tentative : « you may receive
  multiple failures before a success ».
- **Il lit `"2000"` et `"2000.00"`, rien d'autre.** Le XOF n'a pas de décimales
  chez Wave, mais leur règle générale admet les zéros de fin. Refuser
  `"2000.00"` aurait rendu un montant nul, et `reconcilier` fait d'un zéro un
  incident : un abonné qui a payé, et qui se fait refuser.
- **Il accepte les deux modes de webhook**, la signature HMAC — avec une fenêtre
  de cinq minutes et plusieurs `v1=` pendant une rotation — et le secret partagé
  en clair. Le second ne lie pas le corps, comme le `verif-hash` de Flutterwave ;
  le refuser rejetterait tous les paiements d'un hôte qui l'a choisi.
- **Il ignore l'événement d'échec.** Il ne porte ni notre référence ni montant,
  et un échec n'est pas définitif.
- **Il signe ses requêtes** quand la clé l'exige (`secretSignature`), et
  **nomme les erreurs qui demandent un geste** : la liste blanche d'IP — qui « ne
  se désactive plus depuis le portail » —, la signature manquante, la clé
  révoquée.

46 tests, contre des corps qui reprennent la forme des exemples de Wave.
**Vingt-trois mutations du code les font toutes échouer** — vérifié une à une.
La première passe en a laissé survivre une : le filtre sur le type
d'événement, que l'absence de référence masquait. Un test a été ajouté.

### Ajouté — `npm run epreuve-wave`, pour l'éprouver sans rien payer

Il prend une clé de **production**, et compense : une liste fermée de quatre
routes du Checkout — payout et remboursement lèvent avant le réseau —, aucune
tentative de paiement, et chaque session créée expirée en sortant, même après
une erreur.

Il crée une session, la reprend, la retrouve par sa référence, la relit, puis
l'expire. Il tranche ce que les faux ne peuvent pas trancher : la forme rendue
de `amount`, la recherche immédiate par référence, les états réels d'une
session ouverte puis expirée.

**Le script lui-même n'a tourné que contre un faux Wave**, branché à la place
de `fetch`, dans quatre cas : nominal, montant rendu avec des décimales, panne
au premier appel, panne après la création. Aucune session n'est restée
ouverte. C'est le deuxième cas qui a fait accepter `"2000.00"` : sans lui,
l'adaptateur créait une seconde session et relisait zéro.

### Changé — ce que le catalogue dit de Wave

`catalogue()` le donne maintenant `branche: true`, avec les champs `cleApi` et
`secretWebhook`. Sa ligne `devises` est vide, comme celle des cinq autres
adaptateurs branchés : le catalogue ne la lit que dans les fondations. Elle
valait `["XOF"]`.

Et `fournisseur("wave", …)` **lève désormais sans `production: true`**, là où la
fondation se construisait et ne levait qu'à l'appel. Ndank App n'est pas
touché : il n'emploie « Wave » que comme libellé de moyen de paiement.

### Décidé — Flutterwave reste sur la v3

La question venait d'`afrotools`, qui a réécrit ses fiches Flutterwave sur la
v4 (afrotools#94) — pour corriger les siennes, pas parce que la v3 tombait.

Lu le 5 décembre 2026 :

- l'annonce de la v4 par Flutterwave Engineering, publiée le 25 juillet 2025 et
  modifiée le 2 décembre 2025 : « No, we have no immediate plans to deprecate
  v3 [...] we'll provide ample notice before any deprecation happens » ;
- la documentation entière, `developer.flutterwave.com/llms-full.txt`, 98 040
  lignes : 246 mentions de `api.flutterwave.com/v3`, et aucune de
  « deprecat », « sunset », « end of life », « discontinu », « migrat », « no
  longer supported » ni « legacy ».

**Ce qui n'a pas été lu** : les annonces envoyées aux marchands, par courriel ou
dans le tableau de bord. Et une source a été écartée : leur changelog, qui se dit
mis à jour le 17 août 2026, porte une entrée du 18 octobre, et répète quatre
fois le même texte.

La décision et ses sources sont dans l'en-tête de `flutterwave.ts`, avec une
mise en garde : **ne corrigez pas cet adaptateur d'après une fiche v4.** Les
deux versions n'ont ni les mêmes hôtes, ni la même authentification, et
Flutterwave dit qu'on ne peut pas employer les deux à la fois.

### Ce qui reste ouvert

**Wave n'a jamais parlé à Wave.** Il faut une clé de production limitée à l'API
Checkout, posée dans le terminal de quelqu'un qui accepte de le faire — et
**sans ajouter d'adresse IP** à la liste blanche de l'API, qui ne se retire plus
depuis le portail. Le paiement et le webhook demanderont, eux, cent francs
réels et une adresse enregistrée chez Wave.

`.env.example` ne porte toujours pas les clés de lomi. ni de Bictorys : relevé
en y ajoutant celles de Wave, pas corrigé ici.

### La fiche de cette version

| | |
|---|---|
| **Périmètre** | Un adaptateur Wave complet — invitation, constat, webhook, signature des requêtes, erreurs nommées — et sa façon d'être éprouvé sans bac à sable ; la question de la v3 de Flutterwave ; ce qui, dans le dépôt, disait encore Wave non branché. |
| **Matière brute** | Le HTML brut de `docs.wave.com` (`checkout`, `webhook`, `business`), lu le 5 décembre 2026 ; la documentation complète de Flutterwave en un fichier et son index `llms.txt` ; l'annonce de la v4 dans son HTML. |
| **Mode opératoire** | Chaque citation retrouvée dans le HTML brut avant d'entrer ; tests fichier par fichier ; vingt-trois mutations, chacune devant faire échouer un test ; le script d'épreuve joué contre un faux `fetch` dans quatre cas ; suite complète une seule fois ; `tsc` ; `dist-a-jour` ; `epreuve-paquet` ; un appel depuis Ndank App par le nom du paquet. |
| **Preuve** | Mesuré le 5 décembre 2026 : 875 tests sur 875 dans 40 fichiers, 23 mutations sur 23 détectées, typecheck vert, paquet à jour, 34 chemins chargés en ESM et en CJS, Ndank App lit la 0.26.0 et voit Wave branché. **Manque** : tout appel au vrai Wave. |

---

## 0.25.0

Deux mois d'arrêt, et une mise à jour contre `afrotools`, qui a reçu 129
commits entre le 29 septembre et le 4 décembre 2026. Treize touchaient la fiche
Bictorys. Ce qu'ils disaient a été **revérifié dans la documentation de
Bictorys elle-même**, dans le HTML brut, avant d'entrer ici.

### Corrigé — Bictorys relisait l'état d'un paiement avec la mauvaise clé

`GET /pay/v1/transactions/{id}/status` partait avec la clé **privée**. Le
commentaire disait : « c'est ce que leur documentation demande ».

Leur guide d'intégration dit le contraire. Lu le 5 décembre 2026,
`docs.bictorys.com/docs/integration`, tableau « Clé à utiliser » :

```
Status check (GET /pay/v1/transactions/{id}/status) | Clé publique (BICTORYS_API_KEY)
```

L'autre consigne venait de la fiche `afrotools` du 9 août (afrotools#62), que
nous avions reprise en l'attribuant à Bictorys. La fiche s'est corrigée le
27 octobre (afrotools#156).

Ce n'est pas qu'une question de conformité. **En production, la clé privée ne
fonctionne que depuis les adresses IP qu'on lui attache.** Lu le même jour,
`getting-your-private-ip-address` : « Bictorys répondra avec un message
d'erreur lorsque toute adresse IP non liée à la clé privée tentera d'accéder à
nos points d'accès. » Et en mode test, ils ne sont « pas stricts » sur
l'adresse. Sur un hébergement sans adresse sortante fixe, la relecture d'état
aurait donc échoué en production — et **aucun appel de bac à sable ne pouvait le
montrer** : là-bas, les deux clés passent, ce que nous avions mesuré le
14 septembre.

La clé privée ne sert plus qu'au balayage par référence, où la publique prend un
`403 E403-1` (afrotools#216). Les deux `403` en JSON sont désormais nommés au
lieu d'être rendus bruts : `ACCESS_DENIED` dit d'attacher l'adresse IP,
`E403-1` dit quelle clé va sur quelle route.

### Corrigé — Bictorys sert six pays, en franc CFA seulement

L'adaptateur déclarait XOF, XAF, GNF et NGN, et son en-tête « dix pays, dont le
Cameroun et le Nigeria ». C'était recopié d'une fiche `afrotools` qui s'était
corrigée **dès le 18 septembre** (afrotools#68). La correction était passée ; la
copie est restée deux mois et demi.

Lu le 5 décembre 2026 dans le catalogue de Bictorys (§ 8, « Catalogue complet
(mars 2026) ») : Sénégal, Côte d'Ivoire, Burkina Faso, Mali, Bénin, Togo. Aucune
trace de XAF, de GNF ni de NGN. `devises` vaut maintenant `["XOF"]`, et la table
des indicatifs ne porte plus que ces six pays.

### Corrigé — un test qui a expiré le 16 novembre

`lomi.test.ts` échouait depuis le 17 novembre sans que personne ait touché au
code. Mesuré le 5 décembre, fichier rejoué seul : `expected null to be
'6344f3dd-…'`. Un échec d'assertion, pas un délai dépassé — et pourtant pas une
régression.

La fixture `LIEN` est recopiée d'une vraie réponse, date d'expiration comprise :
le 16 novembre 2026. L'adaptateur écarte un lien expiré, à raison ; le test, lui,
dépendait de l'horloge réelle. La prochaine CI aurait été rouge, quel que soit le
commit.

L'horloge du fichier est figée — `Date` seulement — au 10 octobre 2026, le jour
que racontent les fixtures. Réécrire la date aurait seulement repoussé
l'échéance. Aucun autre fichier de test ne porte de date postérieure au
5 décembre 2026 — cherché au format `AAAA-MM-JJ` ; une date écrite autrement
échapperait à cette recherche.

### Corrigé — lomi. rendait une invitation vide, et tout disait « succès »

Trouvé en diagnostiquant la fixture : quand lomi. répond `2xx` sans `url`,
`lireLien` rendait une invitation `EN_ATTENTE` avec `url: null` et
`instruction: null`. Le routeur en tirait une page d'attente **qui ne dit rien**
à l'abonné, et le journal notait `INVITEE`, comme pour un succès.

Il lève désormais, comme Bictorys depuis la 0.22.0. Le routeur journalise alors
une `ERREUR` et rend la page d'offre, où l'abonné peut réessayer. Les deux tests
ajoutés échouent contre l'ancien `lomi.ts` : vérifié.

### Retiré — ce que nous avions écrit d'après une fiche, et qui ne tenait pas

- **« Leur documentation est nette » sur `authorized`.** Elle se contredit : le
  guide écrit « Paiement autorisé (pré-capture carte) — ✅ Traiter comme
  `succeeded` », la référence d'API décrit une réservation « to pay later the
  transaction ». Le code ne change pas — `EN_ATTENTE`, la lecture prudente, que
  la fiche `afrotools` a fini par adopter elle aussi — mais le commentaire dit
  maintenant que c'est un choix contre l'avis de leur guide.
- **« Mesuré par `afrotools` en production »**, deux fois : le `403` au corps
  HTML du pare-feu d'AWS, et le format d'horodatage. Les fiches disent l'un sans
  dire l'avoir mesuré, l'autre « *observed live* » sans dire où. Écrit comme lu.
- **« `reconcilier` achète du temps avec ce montant »**, dans l'en-tête de
  `scripts/bac-a-sable-bictorys.mjs`. La 0.24.4 avait retiré la même phrase de
  trois fichiers ; celui-ci, le quatrième, lui avait échappé.
- **« 9 schémas sur 157 portent `verified` », et le README d'`afrotools` qui
  promettait le contraire.** Il ne le promet plus. Mesuré le 5 décembre 2026 :
  28 sur 184, dont `create_charge` et `webhook_payment_completed` de Bictorys,
  vérifiés en production le 24 octobre.

### Outillage

`npm audit fix`, sans `--force` : `vite` 7.3.6 → 7.3.8, `source-map-js` 1.2.1
→ 1.3.0. Dix vulnérabilités avant, huit après, toutes dans les dépendances de
développement — le paquet publié n'en emporte aucune.

Restent sept qui demandent vitest 5 et prisma 7, deux versions majeures, et
prisma touche Ndank App. Plus une, basse, dans esbuild : `tsup` 8.5.1 le tient
en 0.27, et elle ne concerne que le serveur de développement d'esbuild sous
Windows, que ce dépôt n'emploie pas.

### Ce qui reste ouvert

**`npm run bac-a-sable-bictorys` n'a pas été rejoué** : les clés de bac à sable
n'étaient pas dans l'environnement. La relecture d'état avec la clé publique est
donc vérifiée contre des faux et contre la documentation, pas contre l'API. Et la
liste blanche d'IP ne se vérifiera qu'en production.

### La fiche de cette version

| | |
|---|---|
| **Périmètre** | La bombe de `lomi.test.ts` et toutes ses semblables ; les treize commits Bictorys d'`afrotools`, lus en diff ; chaque citation d'`afrotools` dans le dépôt ; `npm audit fix` sans version majeure ; ce que reçoit Ndank App. |
| **Matière brute** | Les diffs de `specs/payment/bictorys/*`, puis le HTML brut de `docs.bictorys.com` (intégration, adresse IP privée, référence de `createcharge`), lu le 5 décembre 2026. |
| **Mode opératoire** | `git diff` ; vitest fichier par fichier, chaque nouveau test rejoué contre l'ancien code ; suite complète une seule fois ; `tsc` ; `dist-a-jour` ; `epreuve-paquet` ; un appel réel depuis Ndank App par le nom du paquet. |
| **Preuve** | Mesuré le 5 décembre 2026 : 829 tests sur 829, typecheck vert, paquet à jour, 34 chemins chargés en ESM et en CJS, Ndank App typé et servi par le nouveau `dist`. **Manque** : le bac à sable Bictorys. |

---

## 0.24.5

### Retiré — une citation attribuée à Wave qui ne venait pas de Wave

Depuis la 0.23.0, `CONTRIBUTING.md` écrivait : « Wave n'a aucun bac à sable. Sa
documentation est nette : *There is no sandbox environment. All calls hit
production.* »

La phrase n'est dans aucune des quatre pages lues le 1er octobre 2026 sur
`docs.wave.com` — business, checkout, webhook, payout. Elle se trouve, mot pour
mot, dans le guide de rédaction du plugin d'afrotools, où elle illustre ce
qu'est un **bon piège** à écrire. Elle a été recopiée comme si Wave l'avait
écrite.

Le fond tient, à un mot près : aucune de ces pages ne mentionne de bac à sable ni
de mode test, et la seule URL de base est celle de production. **Mais « pas de
bac à sable documenté » n'est pas « pas de bac à sable »** — c'est une
affirmation négative, et la page la dit maintenant pour ce qu'elle est : lue, à
une date, dans des pages nommées.

Une seconde phrase disait plus que le vrai : « l'éprouver veut dire déplacer de
l'argent réel ». Créer puis expirer une session de paiement ne déplace rien ;
c'est payer qui coûte.

---

## 0.24.4

### Retiré — « `reconcilier` achète du temps avec ce montant » était faux

Trois fichiers l'affirmaient depuis la 0.22.1 : le commentaire de l'adaptateur
Bictorys, son test, et la page des paris. Un quatrième, `CONTRIBUTING.md`,
ajoutait « sans aucune erreur ».

**`reconcilier` refuse un montant nul depuis la 0.3.0** — `fb7959f`, le
3 septembre 2026, soit onze jours **avant** le paiement Bictorys qui a servi de
preuve :

```ts
if (issue.montant <= 0) {
  return { faire: "INCIDENT", motif: `Montant nul ou négatif sur ${issue.reference} : ${issue.montant}.` };
}
```

Et `intervention.ts` traduit cet `INCIDENT` en `REFUSE` motivé.

Le défaut d'origine était réel, et son correctif reste juste : la route d'état
de Bictorys rend `succeeded` sans montant, et il faut compléter par la liste.
**C'est la conséquence qui était mal racontée.** Elle n'était pas « un crédit
silencieux de zéro jour » mais **un abonné qui a payé et qui se fait refuser**,
dont l'accès ne rouvre pas tant que personne ne traite l'incident. Aussi cassé,
nettement plus visible.

### Pourquoi l'affirmation a tenu onze jours

**La garde de `reconcilier` n'avait aucun test.**

Ce dépôt répète qu'un faux qu'on écrit soi-même ne dément jamais son auteur. Le
cas est plus simple encore : **un test absent non plus.** Rien ne pouvait
contredire le commentaire, donc il a été recopié — d'abord dans le test de
l'adaptateur, puis dans la page de relevé, puis dans un tableau.

`reconciliation.test.ts` porte maintenant le test manquant. Il ne couvre pas un
cas rare : il couvre la phrase que trois fichiers avaient écrite à l'envers.

```
✓ refuse un succès sans montant, et ne crédite donc aucun jour
```

### Ce que la recherche a écarté en chemin

Deux pistes ouvertes et refermées, pour qu'on ne les rouvre pas :

- **MTN porte le même `Number(lu["amount"] ?? 0)` sans garde d'adaptateur.** Ce
  n'est pas un trou : la garde systémique est dans `reconcilier`, au bon niveau.
- **La page annonce « votre accès est prolongé » avant de connaître le verdict
  de l'hôte.** C'est structurel — `SurIssue` rend `Promise<void>`, la page ne
  *peut* pas savoir — et le message est déjà prudent (« laissez-lui une
  minute »). Découplage assumé, pas oubli.

---

## 0.24.3

### Corrigé — la page qui dit ce qui est éprouvé surestimait ce qui l'est

Le README annonçait :

> **Cinq adaptateurs de paiement sur huit ont parlé à leur fournisseur.**
> Flutterwave, Paystack, lomi. et Bictorys l'ont fait ; MTN jamais.

La phrase se contredit dans sa propre longueur : elle annonce cinq, en nomme
quatre, puis dit que le cinquième ne l'a jamais fait. Et le dénominateur était
faux dans les deux lectures possibles — `NomFournisseur` déclare **neuf**
fournisseurs, dont **cinq** adaptateurs (Flutterwave, Paystack, lomi., Bictorys,
MTN) et quatre fondations, qui n'ont pas d'adaptateur à éprouver.

Le compte juste est **quatre sur cinq**.

Ce n'est pas une coquille de comptage. C'est une surestimation, dans le
paragraphe dont le seul rôle est de dire ce qu'on a le droit de croire — celui
qu'on lit avant de faire confiance au paquet. Personne ne l'a écrit faux : il
datait d'un état où le décompte tenait, et il a dérivé pendant que les
adaptateurs s'ajoutaient.

### Corrigé — deux nombres de tests périmés

`docs/eprouve.md` annonçait 745 tests ; il y en a **823**, mesuré le 18 septembre
2026 sur 39 fichiers, zéro échec. Le README en annonçait 820.

Les deux chiffres ne sont pas traités de la même façon, et c'est délibéré :

- `docs/eprouve.md` est la page de relevé — elle porte le nombre exact **et sa
  date**, comme toutes les autres mesures qu'elle contient ;
- le README passe à « plus de huit cents », la forme que `CONTRIBUTING.md`
  employait déjà et qui ne périme pas.

Un nombre précis dans une prose que personne ne pense à rouvrir redevient faux la
semaine suivante. Il n'a sa place que là où l'on écrit aussi **quand** il a été
mesuré.

---

## 0.24.2

### Documenté — un receveur ne doit rendre aucun champ obligatoire

Les hôtes ne montent pas de version en même temps. `offreId` est arrivé en
0.24 : un hôte resté en 0.23 ne l'envoie tout simplement pas.

`Projection.offreId` est déclaré `string | null` — requis et nullable en
TypeScript, parce que c'est ce qu'un receveur veut lire. **Mais sur le fil, la
clé est absente**, et ce ne sont pas les mêmes choses.

Un schéma d'entrée qui exigerait la clé refuserait la poussée de tout hôte en
retard. Et le refus est silencieux du mauvais côté : **l'hôte voit un 400 sans
savoir ce qui a changé**, puisque rien n'a changé chez lui.

La forme qui tient les deux :

```ts
offreId: z.string().nullable().default(null)
```

`default` sépare le type d'entrée du type de sortie : facultatif sur le fil,
`string | null` après analyse. Permissif à l'exécution, strict à la compilation.

La règle vaut pour tout champ qu'on ajoutera ensuite. Relevé par Ndank App en
posant la colonne, **avant** que le piège ne se referme — c'est la bonne moitié
de l'histoire.

Aucune migration n'est nécessaire : les lignes déjà reçues restent à `null`
jusqu'à la prochaine poussée de chaque hôte.

### Une vérification qui n'a rien trouvé, et qui méritait d'être faite

Ndank App a écrit un test contre un `ON CONFLICT DO UPDATE` qui énumère ses
colonnes une par une : **une colonne oubliée là ne lève aucune erreur, elle
reste figée à sa première valeur.** C'est exactement la forme du succès
silencieux que la 0.22.1 avait rencontrée ailleurs.

Les trois `upsert` de l'adaptateur Prisma ont été relus. Tous portent
`update: {}` avec sa raison écrite — la première écriture fait foi, parce que
réécrire ferait bouger un montant déjà compté, ou ferait croire à un second
envoi qui n'a pas eu lieu.

**Ndank n'a pas ce piège**, et le dire vaut mieux que de le supposer.

---

## 0.24.1

### Corrigé — `offreId` n'était pas dans le paquet

La 0.24.0 annonçait `Projection.offreId` livré. Il ne l'était pas :

```
dist/projection.js   11:03:43   ← la reconstruction
src/projection.ts    11:05:32   ← l'édition, deux minutes après
```

J'avais reconstruit, **puis** modifié la source, puis commité. Reconstruit.

### Ajouté — `npm run livrable`

Deux incidents en deux jours, même cause. Un garde-fou vaut mieux qu'une règle
qu'on oublie.

Le script compare la date de la source la plus récente à celle de la sortie la
plus récente, et refuse quand le paquet est en retard. Il reproduit l'incident
exactement quand on le provoque.

**Pourquoi rien d'autre ne l'attrapait :**

| | |
|---|---|
| `tsc --noEmit` | lit la **source** — vert |
| les tests | importent par chemins relatifs, jamais par `package.json` — verts |
| `dist/` | est dans `.gitignore` — le diff ne montre rien |
| `epreuve-paquet.mjs` | emballe le `dist` tel qu'il est — un `dist` périmé s'installe parfaitement |
| le typecheck **du consommateur** | compare son code à un `.d.ts` où le champ n'existe pas — vert aussi |

Cinq voyants au vert, et un champ qui n'arrive nulle part.

`prepack` construit désormais avant tout emballage — gratuit et correct, même
si cela ne couvre pas le cas qui a mordu : un consommateur en `file:` ne passe
par aucun emballage.

### Ce que cet incident apprend

`npm run verifier` finit par `build`. Il suffisait donc qu'il soit le **dernier**
geste — et il ne l'était pas. Le piège ne se referme que quand on reconstruit
puis qu'on modifie encore.

Et la leçon générale, notée aussi côté Ndank App : **la portée d'un garde-fou
fait partie du garde-fou.** Un contrôle muet ne veut pas dire « rien n'a
changé », il veut dire « rien n'a changé dans ce que je regarde ».

Mesuré et signalé par Ndank App, qui a vérifié en passant `offreId: "socle"` à
`projectionDe` depuis le paquet construit plutôt qu'en cherchant la chaîne dans
un fichier. C'est la bonne méthode, et c'est celle employée pour confirmer la
correction.

---

## 0.24.0

### Ajouté — `Projection.offreId`

`offre` est un **libellé d'affichage** : « Pass Créateur ». Il change quand le
marketing change, et deux hôtes peuvent employer le même mot pour des paliers
différents. On ne peut rien indexer dessus.

`offreId` est la clé, et c'est elle que `ndank/permissions` attend en
`Porteur.offreId`. Sans elle, la question « à quoi ai-je droit chez ce
marchand ? » restait **sans réponse de l'autre côté**, quelle que soit la façon
dont on s'y prenait.

Facultatif en entrée (`AProjeter.offreId?`), nullable en sortie : le champ est
arrivé après le contrat, et une projection sans lui reste parfaitement valide —
elle ne permet simplement pas de parler de droits.

Relevé par l'écriture de l'espace abonné de Ndank App, qui en avait besoin et ne
l'a pas trouvé. Noté pendant que le contrat est jeune.

### Le README passe de 2 315 à 204 lignes

Il en faisait **106 Ko**. Le retour venait du développeur d'afrotools : trop de
détail sur une seule page, et il avait raison — une page de deux mille lignes ne
se lit pas, elle se parcourt.

Ce qui reste : ce qu'est Ndank, pourquoi il existe, ce qu'il ne fait pas, et un
état honnête de ce qui est éprouvé. Le reste vit dans `docs/`, une page par
sujet :

| | |
|---|---|
| `docs/demarrer.md` | installer, déclarer ce qu'on vend, faire naître un abonnement |
| `docs/relances.md` | l'échelle, les pièges de la rédaction |
| `docs/sms.md` | ce qu'un SMS coûte vraiment ici, et la file |
| `docs/encaissement.md` | les cinq temps, le lien signé, les webhooks |
| `docs/tableau-de-bord.md` | ce qu'un marchand lit, et les cinq gestes |
| `docs/sante.md` | le battement, et ce que la santé ne dit pas |
| `docs/abonnes.md` | la vue multi-sites, le code SMS, les permissions |
| `docs/eprouve.md` | la liste des paris |

Aucun texte n'a été supprimé : tout a déménagé. Les deux ancrages internes qui
pointaient vers des sections déplacées ont été réécrits, et chaque lien du README
a été vérifié contre un fichier réel.

### Une reconstruction qui manquait

`dist/permissions.js` n'existait pas. Le sous-chemin était déclaré dans
`exports`, la source datait du 17, la compilation du 14 — et
`import("ndank/permissions")` rendait `ERR_MODULE_NOT_FOUND`.

`dist/` est ignoré par git : **pousser trois versions ne les livre donc à
personne.** Un consommateur en `file:../ndank` lit le paquet construit, pas la
source. Mesuré et signalé par Ndank App, qui a comparé les dates plutôt que les
numéros de version — ce qui est exactement la bonne façon de s'en apercevoir.

---

## 0.23.2

Trois défauts du module de permissions, tous relevés par la revue de Ndank App,
tous vérifiés exacts avant correction.

### Le mur que le module interdisait restait atteignable

`Verdict.motif` explique pourquoi l'**accès** est diminué. Mais `peut()` répond
**par droit**, et les deux questions ne coïncident pas.

Un abonné parfaitement à jour, à qui l'on demandait un droit que son palier ne
comprend pas, recevait `false` et `motif: null` — donc rien à lui dire. L'hôte
devait écrire lui-même « passez au palier supérieur », c'est-à-dire exactement
la phrase que le module prétendait posséder, en gras, dans son propre en-tête.

`pourquoiPas(verdict, droit, reglages)` couvre le cas et distingue trois refus :

```
Vous pouvez consulter, pas modifier.
Pass Créateur est à renouveler depuis 10 jours. Le paiement rouvre l'accès.
Votre abonnement ne comprend pas cette fonctionnalité. Elle est incluse dans : option.
```

L'ordre compte : **dire « renouvelez » à quelqu'un dont le palier ne comprend pas
la fonctionnalité l'enverrait payer pour rien.**

Le test qui couvrait cette situation vérifiait `droits` et `niveau`, jamais
`motif`. Le trou passait sous les assertions — il les vérifie maintenant.

### Et la phrase qui l'aurait couvert était morte

`motifDe` portait « Votre abonnement ne donne pas accès à cette partie du
service. » **Inatteignable par construction** : `recale === null` signifie que
tous les porteurs sont `PLEIN`, donc `meilleur` vaut `PLEIN`, donc l'appelant a
déjà court-circuité à `null`. La branche ne se déclenchait que si `combien === 0`
— qui prend l'autre bras du ternaire.

Écrite exprès, pour la bonne raison, et jamais exécutée. Elle vit maintenant dans
`pourquoiPas`, où elle répond à la question qu'elle voulait couvrir.

### Résilier n'est pas expirer

Un résilié dont l'accès payé est terminé retombait sur `reglages.expire`. Or
**résilier est une décision, laisser expirer est un oubli** — la distinction même
qui avait justifié de séparer `impaye` de `suspendu`.

Quelqu'un qui a cliqué « résilier » a dit ce qu'il voulait. Quelqu'un dont
l'abonnement s'est éteint tout seul n'a rien dit du tout — il a changé de carte,
ou n'a pas vu passer les relances.

D'où `resilie`, quatrième réglage. Le module faisait cette distinction deux fois
et l'oubliait la troisième.

### Un argument remplacé par un meilleur

La 0.23.0 justifiait de garder la table des droits hors d'`Offre` par « ne pas
mélanger la grille tarifaire et la sémantique ». C'est vrai et faible.

Le vrai départage est le **rythme de changement** : la table des droits bouge
quand le code bouge, la grille quand le commerce bouge. Les réunir voudrait dire
qu'un déploiement de code exige une migration de données, et qu'ajouter un palier
tarifaire exige un développeur.

### Un manque du contrat de projection, noté pendant qu'il est jeune

`Porteur.offreId` attend `Offre.id`, et la projection ne le transporte pas :
`Projection.offre` est un nom d'affichage, `Projection.reference` l'identifiant
de l'abonnement. **Un receveur de projections ne peut donc pas indexer la table
des droits**, où qu'elle vive.

Ce n'est pas un argument pour déplacer les droits — c'est un champ à ajouter le
jour où un espace abonné voudra dire « ce que votre abonnement vous donne chez ce
marchand ».

821 tests, 7 nouveaux.

---

## 0.23.1

### Retiré — « la signature HMAC de Bictorys n'existe pas »

Elle existe. La 0.22.2 disait qu'elle « n'arrive pas », la 0.22.3 qu'elle
« n'existe pas », et **les deux avaient tort**.

`docs.bictorys.com/docs/intégration-en`, mis à jour en mars 2026, la documente :

```
X-Webhook-Signature: <hmac_sha256_hex>       # optional (if HMAC enabled)
X-Webhook-Timestamp: <unix_timestamp_ms>     # optional (if HMAC enabled)
```

Même `HMAC-SHA256(secret, "${timestamp}.${rawBody}")`, même fenêtre de cinq
minutes, même comparaison en temps constant — exactement ce que la fiche
`afrotools` annonçait, et que nous avions qualifié d'inventé.

**Elle est désactivée par défaut, compte par compte.** Voilà pourquoi la capture
du 14 septembre n'en montrait rien.

### Comment l'erreur s'est produite

Elle mérite d'être nommée, parce que c'est celle qu'on reprochait aux autres.

Une page lue — `how-to-validate-webhooks`, qui ne mentionne effectivement rien.
Une mesure prise — six en-têtes, aucune signature. Et une conclusion tirée de
**leur intersection** plutôt que de l'ensemble. La page `intégration-en` était
dans l'index ; elle a été sautée, prise pour un doublon d'`intégration`.

> « La documentation n'en parle pas » n'a jamais voulu dire « la documentation
> que j'ai lue n'en parle pas ».

Relevé par la revue de [afrotools#67](https://github.com/afrotools/afrotools/pull/67),
avec ses sources. La contribution a été amendée : la fiche d'origine est
restaurée telle quelle, et nous n'y ajoutons plus qu'une ligne — le couple est
**gated par compte**, donc n'attendez pas la signature.

### `expired` reste, mais sa justification tombe

La traduction `expired → EXPIRE` est gardée : elle ne coûte rien, et un état
inconnu est pire qu'un état traduit.

Mais **la source ne tient pas**. Le seuil des deux heures venait d'une page
datée « il y a presque deux ans », qui montre une enveloppe de webhook que l'API
n'envoie plus. Le guide à jour liste `succeeded · failed · cancelled ·
authorized · reversed`, sans `expired`.

Le détail qui aurait dû alerter était sous les yeux : la 0.22.3 relevait cette
incohérence d'enveloppe comme un défaut de la documentation — puis traitait la
même page comme une autorité trois lignes plus bas. **Une page périmée dans un
paragraphe ne redevient pas fraîche au suivant.**

### Ce qui ne change pas

Le code. Il préférait déjà le HMAC quand il arrive et retombait sur le secret
partagé sinon — la bonne forme, pour une mauvaise raison. Et la conséquence
pratique est identique : sur un compte où la signature n'est pas activée, c'est
le repli qui tourne en production, et c'est la réconciliation qui protège.

---

## 0.23.0

### Ajouté — `ndank/permissions`

Ce qu'un abonné a le droit de faire, à cet instant. `accesOuvert` répondait déjà
par oui ou non ; ce module dit **quoi**, et surtout **pourquoi pas**.

```ts
const verdict = permissionsDe(
  [{ offreId: "socle", abonnement, libelle: "Pass Créateur" }],
  { droits: { socle: ["lire", "publier"] }, impaye: "LECTURE" },
);

peut(verdict, "publier");      // écrire
peutVoir(verdict, "publier");  // au moins consulter
```

**Ndank ne sait pas ce qu'est un droit.** « publier », « exporter » sont des mots
de l'hôte. Une bibliothèque de facturation qui déciderait de ce qu'est un droit
imposerait son vocabulaire à des produits qu'elle ne connaît pas.

### Trois niveaux, et non un booléen

Un abonné qui cesse de payer a écrit des choses. Lui rendre son propre travail
invisible le jour où son paiement échoue, c'est le punir d'un incident de carte
— et c'est le meilleur moyen qu'il ne revienne jamais.

D'où `LECTURE`. Ce n'est pas de la générosité : quelqu'un qui peut encore
consulter son compte revient le régler.

Le défaut reste `AUCUN`, pour ne pas contredire `accesOuvert` — deux fonctions de
la même bibliothèque ne doivent pas diverger sur la même question. Passer en
lecture tient en une ligne.

### Une suspension n'est pas un impayé

`etatDe` rend `SUSPENDUE` dans les deux cas : le marchand a suspendu, ou la grâce
est épuisée. Le mot est le même ; la situation ne l'est pas du tout.

Le premier est une sanction, posée pour un litige ou un abus. Le second est un
retard, et l'abonné réglera peut-être demain. Les confondre, c'est infliger à
quelqu'un dont la carte a expiré ce qu'on réserve à quelqu'un qui a fraudé —
d'où deux réglages séparés.

### Le motif porte un geste

« Accès refusé » est la phrase qui fait écrire au support : l'abonné ne sait pas
s'il a oublié de payer, s'il est suspendu, ou si le service est en panne.

> Pass Créateur est suspendu depuis 2 jours. Contactez le service client — une
> suspension se lève à la main.

Celui-là ne parle pas de paiement, et c'est délibéré : payer ne lèverait rien.

### Ce que les tests ont appris en chemin

« À renouveler **depuis hier** » est **inatteignable**. La grâce dure sept jours :
au moment où un impayé mord, l'échéance a au moins huit jours. Le test qui
cherchait cette phrase avait tort, pas le code — et il est maintenant écrit sur
un cas qui la produit vraiment.

Vingt-six tests. La grâce donne le plein accès, résilier n'est pas confisquer ici
non plus, les droits de plusieurs abonnements s'additionnent, et une offre
absente de la table ne donne rien.

### Ajouté — `CONTRIBUTING.md`

Le dépôt n'en avait pas. Il dit surtout une chose : **où nous sommes bloqués, et
pourquoi nous ne pouvons pas nous débloquer seuls.**

Trois adaptateurs sont écrits et n'ont jamais parlé à leur fournisseur — Twilio,
Expo, MTN MoMo. Pour chacun : ce qu'il faudrait comme compte, ce qu'il faudrait
mesurer, et dans quel ordre.

Avec le tableau qui explique pourquoi cela compte — six défauts sérieux, aucun
trouvé par les huit cents tests, tous trouvés par du réel.

---

## 0.22.3

### Corrigé

**`expired` tombait dans `INCONNU`.** L'adaptateur ne concluait donc rien d'une
charge pourtant close, et la relance continuait de tourner sur un paiement
impossible.

Trouvé en relisant la documentation officielle de Bictorys — qui donne au
passage un seuil qu'aucune autre source ne mentionne :

> « Une transaction est automatiquement considérée comme "expirée" si elle est
> en attente depuis plus de **deux heures**. »

C'est court. Le lien de relance de Ndank vit quinze jours et fait naître une
charge neuve à chaque ouverture de page, donc l'abonné ne rencontre jamais cette
expiration. Un hôte qui garderait une charge d'un cycle sur l'autre, si.

### La signature HMAC de Bictorys n'existe pas

La 0.22.2 disait qu'elle « n'arrive pas » et supposait une option non activée.
La documentation officielle, relue le 14 septembre, dit mieux que cela :

> « Chaque notification envoyée inclut le header **X-Secret-Key** qui contient
> la valeur de la clé secrète du webhook que vous avez renseignée sur votre
> dashboard. Vous devez vérifier que la clé secrète envoyée correspond à la clé
> secrète enregistrée. »

**Ni HMAC, ni signature, ni horodatage — nulle part.** Le couple
`X-Webhook-Signature` / `X-Webhook-Timestamp` venait d'une fiche `afrotools`,
décrite avec une précision qui inspirait confiance jusqu'à la tolérance de
dérive en millisecondes. Elle était inventée.

Le code qui la vérifie reste : il ne coûte rien et servira si Bictorys l'ajoute.
On ne compte simplement pas dessus.

### Ce que cet aller-retour enseigne sur les deux sources

Ni l'une ni l'autre ne suffit, et elles se trompent sur des choses différentes :

| | `afrotools` | doc officielle |
|---|---|---|
| la signature | **inventée** | juste |
| la forme du webhook | juste | **périmée** — elle décrit `{"event":"charge.successful","data":{…}}` avec un statut « réussi » en français, là où l'envoi réel est un objet plat avec `succeeded` |
| le seuil de deux heures | absent | **seule source** |

C'est la mesure qui arbitre, et elle seule.

---

## 0.22.2

### Corrigé — une affirmation, pas du code

**« La meilleure signature des cinq » était faux**, et c'est un vrai webhook qui
l'a montré.

La 0.22.0 annonçait que Bictorys signe ses webhooks en HMAC-SHA256 de
`horodatage.corps`, donc qu'il lie le contenu et protège du rejeu. C'est ce que
sa documentation décrit, et c'eût été la seule passerelle du dépôt à le faire.

Webhook réellement reçu le 14 septembre 2026, capté octet pour octet. Ses
en-têtes, en entier :

```
accept · content-length · content-type · host · user-agent · x-secret-key
```

**Pas de signature. Pas d'horodatage.** `afrotools` annonçait le couple comme
« optionnel » ; sur ce compte, il est absent.

**En pratique, Bictorys est donc au niveau de Flutterwave** : un secret partagé
qui prouve que l'expéditeur le connaît, et rien du contenu. Mesuré sur le corps
réel — un montant réécrit de 100 à 100 000 passe la vérification.

Le code ne change pas : il préférait déjà le HMAC quand il arrive, et il
l'acceptera le jour où il arrivera. Ce qui change, c'est ce qu'on a le droit d'en
dire.

### Éprouvé — le webhook, reçu pour de vrai

Le corps authentique, passé à `lireWebhook` :

```
lu      : REUSSI | 100 XOF | ref 20260914-2-payev4ct9
réglé   : 2026-09-14T23:16:57.537Z
id      : e8905a98-4304-484f-9ac0-4f02c486b27b
mauvais secret refusé : true
```

Trois choses que seul un envoi réel pouvait confirmer : `paymentReference`
traverse intact, l'horodatage arrive bien dans la forme non-ISO que
`lireHorodatage` normalise, et `amount` est un flottant — `100.0` — là où la
création prenait un entier.

---

## 0.22.1

### Corrigé

**Un succès Bictorys arrivait sans son montant, et personne n'aurait rien vu.**

Trouvé par un paiement réellement mené à son terme, le 14 septembre 2026 :

```
/status        → { "id": "aa8aeb74…", "status": "succeeded" }
/transactions  → … "amount": 100.0, "timestamp": "…"
```

La route d'état ne rend **ni montant ni horodatage**. `constater` en sortait
donc avec `montant: 0` — et `reconcilier` achète du temps avec ce montant.
L'abonné aurait payé, Bictorys l'aurait confirmé, et **le cycle n'aurait pas
avancé d'un jour**. Aucune erreur nulle part.

L'adaptateur complète désormais par la liste quand un succès arrive sans
montant. Un appel de plus, seulement dans ce cas.

**Aucun test contre un faux n'aurait trouvé cela** : c'est celui qui écrit le
faux qui décide de ce que la réponse contient, et il y met naturellement un
montant.

### Éprouvé

**Un paiement a abouti.** Bictorys expose un **simulateur** en bac à sable —
`/simulator/v1/` — qui approuve une transaction sans opérateur.

Il a fallu un échec pour le trouver. Les premières tentatives sur le tunnel
hébergé, avec un vrai numéro ivoirien, ont été refusées par Orange Money
(`USER_INVALID`) et par Wave : **le tunnel route vers les vrais opérateurs**, qui
ne connaissent pas ce compte en test. C'est le chemin **direct**, avec
`payment_type` en paramètre d'URL, qui rend un lien de simulateur — et les
fixtures d'`afrotools` donnaient le numéro à employer, sénégalais.

Le bac à sable mène donc maintenant la boucle entière, ce qu'aucun autre script
du dépôt ne fait :

```
npm run bac-a-sable-bictorys
→ 24 vérifiées, 0 en échec, 1 hors de portée
```

**Et le balayage par référence est levé.** Il était marqué non vérifiable parce
que `GET /pay/v1/transactions` rend une liste vide — la liste ne se peuple qu'au
premier paiement abouti. Elle porte alors `paymentReference`, et le chemin
fonctionne.

---

## 0.22.0

### Ajouté

**Un cinquième adaptateur : Bictorys.** Dix pays d'Afrique de l'Ouest **et
centrale** — Cameroun et Nigeria compris, là où lomi. s'arrête aux huit de
l'UEMOA. Quatre devises, et les opérateurs qu'on attend : Wave, Orange Money,
MTN, Free Money, Moov, Mobicash.

**Il a coûté un appel.** Flutterwave en avait coûté trois versions, Paystack un
facteur cent sur les montants, lomi. une demi-journée de sondage, la passerelle
Android quatre tentatives. Celui-ci a marché du premier coup.

La différence n'est pas la chance : c'est
[`afrotools`](https://github.com/afrotools/afrotools), un registre public de
spécifications d'API africaines qui documente les **pièges** en plus des
champs — 157 schémas, 803 pièges, souvent en français. Il annonçait qu'omettre
`payment_type` rend un `202` avec un lien hébergé plutôt qu'un `201` direct.
C'est exactement ce qui s'est produit.

Deux réserves sur ce registre, parce qu'elles valent pour la suite. Son README
affirme que chaque fiche est vérifiée contre l'API réelle ; les fichiers disent
autre chose — **9 schémas sur 157** portent le statut `verified`, et aucun n'est
celui-ci. Mais plusieurs pièges citent des appels réels (« *confirmed working
end-to-end in production* »). **Ce sont les pièges qui portent la preuve, pas
l'étiquette.**

### Ce que la mesure a ajouté au registre

- **la clé publique passe aussi** sur `GET /transactions/{id}/status`, alors que
  la fiche affirme que seule la privée fonctionne. On envoie la privée quand
  même : une permissivité de bac à sable n'est pas une garantie de production ;
- **le bac à sable rend `{"id": null, …}`** sur cette route. L'adaptateur
  reprend l'identifiant demandé plutôt que de perdre le fil ;
- **une route de liste existe** — `GET /pay/v1/transactions` — que le registre
  ne documente pas. Elle rend une liste vide en bac à sable, donc le balayage
  par référence est écrit mais **non vérifié**.

### La meilleure signature des cinq

```
X-Webhook-Signature   HMAC-SHA256 de `horodatage.corps`
X-Webhook-Timestamp   rejet au-delà de cinq minutes de dérive
```

Elle lie le contenu **et** protège du rejeu. Aucun autre fournisseur du dépôt ne
refuse un événement rejoué — ni Flutterwave, dont le `verif-hash` ne lie même
pas le corps, ni Paystack, ni lomi.

Bictorys envoie aussi un `X-Secret-Key` en clair, qui est exactement le
`verif-hash` de Flutterwave. On l'accepte en repli, parce que la signature est
annoncée optionnelle et qu'un compte qui ne la pose pas verrait tous ses
paiements rejetés — mais le commentaire dit ce qu'il vaut.

### Un horodatage qui n'en est pas un

`"2026-08-08 18:45:44.10254"` : pas de `T`, pas de fuseau. `new Date()` l'accepte
et l'interprète en **heure locale du serveur** — un serveur à Paris décalerait
chaque date de deux heures en été, silencieusement. Ndank comptant en jours
civils UTC, une échéance du 1er à 00h30 deviendrait le 31 du mois précédent.

`lireHorodatage` normalise explicitement plutôt que de laisser faire.

### Ce qui reste hors de portée

**Aucun paiement n'a abouti** : le bac à sable rend un lien, mais il faut le
suivre et payer. Dix-huit vérifications, zéro échec, une hors de portée.

---

## 0.21.1

### Corrigé

**Le routeur d'API n'envoyait pas `debut`.** `LigneTableau` le porte depuis
toujours, chaque hôte le remplit, et `versJson` le jetait au dernier moment. Le
champ traversait donc la base, le port et l'implémentation pour mourir à la
frontière — alors que son propre commentaire annonce « l'abonné y lit son
calendrier ».

Sans lui, aucun écran ne peut dire **depuis quand** un cycle court. Un abonné
qui veut savoir ce qu'il a payé n'avait que la date de fin.

**Et `versJson` passait l'échéance comme date de début** à `etatDe` :

```ts
cycle: { debut: ligne.echeance, echeance: ligne.echeance, … }
```

Sans conséquence aujourd'hui — `etatDe` ne lit jamais `cycle.debut`. C'est
précisément ce qui rendait le défaut dangereux : le jour où l'état dépendrait du
début de cycle, il aurait rendu un état faux, silencieusement, et sur tous les
abonnements à la fois.

**Le même oubli s'était glissé dans l'assistant de test.** `deCycle` construit un
cycle par `cycleApresPaiement`, puis n'en recopiait pas `debut` — de sorte qu'un
test écrit pour vérifier le champ mesurait autre chose. Corrigé aussi : un
assistant qui reproduit le défaut qu'on corrige ne peut pas le constater.

### Éprouvé

**Brevo a émis pour de vrai**, le 11 septembre 2026. Une relance complète,
rédigée par `redigerCourriel`, part vers une vraie boîte et rend son
identifiant. Deux choses que seul l'appel réel pouvait dire :

- **la clé API est restreinte par adresse IP** là où la clé SMTP ne l'est pas.
  Le refus est un `401` — le code de « mauvais identifiants » — et seul le
  message nomme l'IP. On regénère une clé pendant une heure avant de le lire ;
- le compte n'a **aucun domaine authentifié**, ce qui promet le même sort qu'à
  Resend : les indésirables.

```
npm run bac-a-sable-courriel
```

Onze vérifications, les deux passerelles de courriel dans un seul passage.
L'essai Resend de septembre avait été fait à la main : un essai qu'on ne peut
pas rejouer ne prouve rien le lendemain.

### Documenté

**Les deux dépendances structurelles du courriel**, celles qu'aucune ligne de
code ne règle : le filtrage par IP de Brevo, et les trois enregistrements DNS —
SPF, DKIM, DMARC — avec ce que chacun prouve, les valeurs par passerelle, et le
piège du sous-domaine (SPF et DKIM ne s'héritent pas ; DMARC si).

Le README dit aussi ce que `verifierEnvoi` **ne** peut **pas** voir : ces deux
pannes laissent une clé présente et bien formée, et produisent le même symptôme
qu'une clé absente.

### Retiré

**Une justification fausse dans l'adaptateur lomi.** Le commentaire de `inviter`
affirmait qu'une session de soixante minutes serait morte à l'ouverture, « parce
qu'une relance part par SMS et se lit le lendemain matin ».

C'est faux : le SMS porte le lien signé de **Ndank**, valable quinze jours, et
`inviter` n'est appelé qu'au moment où l'abonné ouvre cette page. La session
naîtrait fraîche.

Le vrai motif est plus solide, et il est maintenant écrit : dans le flux de
relance, `referenceDeVersement` est **stable sur tout le cycle**. L'abonné qui
abandonne à neuf heures et revient à midi présente la même référence — un
fournisseur idempotent lui rendrait la session **expirée**. Le choix du lien
durable ne change pas ; la raison, si.

Une raison fausse dans un commentaire est pire qu'une absence de raison : elle
enseigne quelque chose de faux à qui la lit.

### Ce que cela dit de la méthode

Les deux défauts de `debut` ont été relevés par **l'écriture de Ndank App**, qui
avait besoin du champ pour afficher un calendrier et ne l'a pas trouvé.

Aucun test de ce dépôt ne pouvait les voir : on ne remarque pas l'absence d'un
champ qu'on n'a jamais demandé, et un défaut latent ne se manifeste par
définition pas. C'est la troisième fois qu'un lecteur extérieur trouve en lisant
ce que des centaines de tests ne voyaient pas — après le `poivre` exigé et
jamais lu, et la clé d'idempotence qui n'isolait pas les marchands.

---

## 0.21.0

### Ajouté

**Un quatrième adaptateur : lomi.** Un PSP ouest-africain qui agrège Wave, MTN,
Orange Money, Djamo, les cartes — et **π-SPI**, l'infrastructure de paiement
instantané de la BCEAO, dont c'est aujourd'hui la seule porte d'entrée
accessible : le bac à sable de la BCEAO n'ouvre même pas de connexion.

C'est **le premier adaptateur écrit après avoir appelé l'API**, et non d'après
une documentation. Les trois autres ont été corrigés par la réalité — Flutterwave
a coûté trois versions, Paystack un facteur cent sur les montants. Celui-ci a été
écrit après un relevé complet, consigné dans `docs/lomi.md`.

### Changé

**`constater` reçoit un second paramètre, facultatif.**

```ts
constater(reference: string, identifiantFournisseur?: string | null)
```

Le port tenait pour acquis qu'une référence fabriquée par l'appelant suffisait à
retrouver un paiement. C'est vrai de Flutterwave, de Paystack, de MTN. **Ce n'est
pas universel.** lomi. ne retrouve un objet que par le sien, et sa liste de
transactions ne filtre ni par référence ni par métadonnée.

Facultatif, parce que l'abonné qui revient d'une page de paiement ne rapporte que
`?ref=` : le rendre obligatoire forcerait le routeur à inventer une valeur qu'il
n'a pas. Les trois autres adaptateurs n'ont pas eu à changer — une fonction à un
seul paramètre satisfait cette signature.

### Ce que la mesure a démenti

**Une clé d'idempotence exigée et pas honorée.** `POST /payment-links` refuse en
`400` sans en-tête `Idempotency-Key` — et trois appels avec la même clé et le
même corps ont rendu **trois liens distincts**. La même en-tête fonctionne
pourtant sur leur route de demande de paiement.

Le README annonçait cette protection comme acquise pour tous. L'adaptateur répare
donc à leur place : il cherche un lien portant déjà la référence avant d'en créer
un. Aucun test contre un faux n'aurait trouvé cela.

**Une session de tunnel meurt en soixante minutes.** Ce n'était pas un arbitrage
mais une disqualification : une relance Ndank part par SMS et se lit le lendemain
matin. L'adaptateur crée donc un lien durable — 45 jours par défaut, ce qui
couvre la grâce et la reprise. Le défaut de lomi. est d'un jour.

**Le nom d'hôte « sandbox » n'isole rien.** Un objet créé contre
`sandbox.api.lomi.africa` est ressorti visible sur l'hôte de production, avec le
même identifiant. C'est la **clé** qui décide de l'environnement — et une clé
`lomi_pk_` sans segment `test_` ni `live_`, format que leur documentation ne
décrit pas mais que leur portail délivre, écrit en production sans le dire.

D'où le second refus de démarrage du dépôt, après celui de Flutterwave et pour la
même raison : rien dans l'URL ne distingue un essai d'un débit réel.

### Ce qui reste hors de portée

**Le paiement lui-même.** Aucun canal n'est raccordé au compte marchand —
« *Wave provider not configured for this organization* » — et sur 132 routes
documentées, **aucune ne permet d'y remédier**. C'est lomi. qui raccorde, après
identification du marchand.

**Le webhook.** Sa signature est un vrai HMAC-SHA256 du corps brut, ce que le
`verif-hash` de Flutterwave n'est pas. Mais le secret `whsec_` n'est pas exposé
par l'API : il se recopie du tableau de bord.

Douze vérifications contre la vraie API, zéro échec, une hors de portée.

---

## 0.20.5

### Éprouvé

**`POST /projection` a atteint un serveur.** C'était la dernière case que
personne ne pouvait fermer seul : elle attendait que Ndank App serve la route.

Le vrai `pousser` de cette bibliothèque, sur de vraies sockets — 250 lignes
fabriquées par `projectionDe`, découpées en trois lots, rejouées sans doublon,
et la route qui refuse en 403 un site annoncé pour un autre projet.

Trois choses échappaient par construction aux tests des deux côtés : le
découpage en lots, qui n'avait jamais tourné contre un serveur qui réponde ; les
en-têtes réellement composés, et non ceux qu'un test imagine ; et la forme du
corps telle que `JSON.stringify` la rend, dates ISO comprises.

Quatorze vérifications, zéro échec, **reproduites de part et d'autre**.

### Un constat que l'écriture d'en face a rapporté

**Un hôte ne pousse jamais une ligne `EXPIREE`.** `aProjeter` refuse tout ce qui
dépasse la fenêtre de reprise — une carte n'atteint donc cet état qu'en
vieillissant chez le receveur, après le silence de l'hôte.

La conséquence n'appartient pas à cette bibliothèque mais elle vaut d'être
sue : **c'est le seuil de purge du receveur qui décide combien de temps un
abonné continue de voir un abonnement fini.**

---

## 0.20.4

### Changement incompatible

**`ReglagesProjection` n'a plus de `poivre`.** Il était **obligatoire et jamais
lu** : `pousser` ne calcule aucune empreinte — elles arrivent déjà scellées par
`projectionDe`.

Un champ secret qu'on exige sans s'en servir n'est pas seulement inutile. Il
laisse croire que la fonction hache quelque chose, donc qu'elle protège quelque
chose, et il fait circuler un secret vers un endroit qui n'en a pas besoin.

Trouvé par un audit du dépôt Ndank App, qui a comparé le contrat annoncé au code
réel plutôt que de le croire sur parole.

### Corrigé

**La clé d'idempotence n'isolait pas les marchands.** `(empreinte, site,
reference)` identifie une carte chez un marchand donné ; elle ne suffit pas à
faire une clé de table.

`site` est une chaîne libre, choisie par le marchand. Deux marchands qui
appellent le leur « Boutique » et numérotent pareil s'écrasent — et rien
n'oblige à ce que ce soit un accident. Le receveur doit stocker sur
`(projet, empreinte, site, reference)`, **le projet venant du jeton** et non du
corps : c'est la seule des quatre parts que l'émetteur ne choisit pas.

### Documenté

**Une empreinte peut porter une adresse.** `projectionDe` prend le téléphone ou,
à défaut, le courriel — pour ne pas rendre invisible un abonné inscrit sans
numéro. La suite n'était écrite nulle part : une application qui ne connecte que
par code SMS laissera ces abonnés devant une carte qu'ils ne peuvent pas
atteindre.

**Le poivre entre dans `.env.example`**, avec les deux réglages de projection.
Un hôte qui suivait la documentation n'avait aucun endroit où le mettre.

---

## 0.20.3

### Éprouvé

**Le webhook Flutterwave, reçu pour de vrai et rejoué octet pour octet.**
C'était le dernier chemin qui n'avait jamais vu un fournisseur — et c'est celui
par lequel un paiement se confirme tout seul.

Un paiement mené à son terme sur un vrai numéro ivoirien, le webhook capté avec
son corps brut et son en-tête `verif-hash`, puis rendu à la bibliothèque : la
signature passe, un mauvais secret est refusé, l'issue est lue, le cycle avance,
l'accès rouvre, et le rejeu ne prolonge pas deux fois.

`npm run bac-a-sable-webhook`. Dix vérifications, zéro échec.

### Constaté, et grave

**La signature de Flutterwave n'authentifie pas le corps.** Paystack signe le
contenu en HMAC-SHA512 ; Flutterwave envoie le secret lui-même en clair dans un
en-tête. Il prouve que l'émetteur connaît le secret, et rien de plus.

Mesuré sur le webhook réel : en remplaçant `"amount":2000` par
`"amount":200000`, la vérification passe et `lireWebhook` rend 200 000 XOF. Or
`reconcilier` passe `issue.montant` à `regler` — donc un corps gonflé achète du
temps d'abonnement.

Deux conséquences écrites dans `signature.ts` et dans le README. Le secret
voyage à chaque requête et tout ce qui journalise les en-têtes le capture. Et un
hôte prudent ne croit pas le montant du webhook : il le traite comme un signal
et relit l'état par `constater`, qui passe par un appel authentifié.

Cela ne se corrige pas ici — c'est la forme que le fournisseur envoie. Cela se
dit.

---

## 0.20.2

### Corrigé

**Deux rappels ne portent plus le même sujet.** Tous les paliers intermédiaires
s'appelaient « Votre abonnement X est à renouveler » : une échelle à trois
barreaux envoyait donc deux ou trois fois le même sujet.

Constaté dans une vraie boîte Gmail, en envoyant les trois paliers d'affilée.
Les messages se regroupent en fil et ressemblent à un doublon — et l'abonné qui
a déjà vu le premier ne rouvre pas le second, c'est-à-dire qu'il rate celui qui
pressait.

Le délai est la seule chose qui change d'un palier à l'autre. C'est donc lui qui
est dans le sujet, et l'offre passe en tête parce qu'un abonné a plusieurs
abonnements :

```
Pass Créateur : à renouveler dans 7 jours
Pass Créateur : à renouveler demain
Dernier rappel : Pass Créateur s'arrête aujourd'hui
Pass Créateur : accès suspendu depuis hier
```

Aucun test ne couvrait le sujet — cinq le font désormais, dont un qui vérifie
qu'aucun palier n'en partage un avec un autre.

### Documenté

**Le courriel qui tombe en spam n'est pas un problème de Ndank.** Le même essai
a atterri dans les indésirables, et le diagnostic est dans le DNS du domaine :
SPF absent, DMARC absent, DKIM seul présent. Gmail en attend trois depuis
février 2024.

Ce que la bibliothèque peut, c'est que le message soit bon quand il arrive. Le
reste appartient à l'hôte, et le README le dit plutôt que de laisser chercher.

---

## 0.20.1

### Éprouvé

**`npm run bac-a-sable-cycle`** — le chemin qui décide si un abonné garde son
accès, déroulé contre un paiement réellement réglé.

C'était le trou le plus sérieux du dépôt : on savait demander un paiement et
constater qu'il avait eu lieu, on n'avait jamais prouvé qu'on en tirait les
conséquences. Le chemin *paiement confirmé → `reconcilier` → versement compté →
échéance repoussée* n'avait couru que contre des faux.

Il tient. Un abonnement suspendu, accès coupé, redevient actif et accès ouvert,
échéance repoussée de trente jours. Rejoué, le même versement ne prolonge pas
une seconde fois.

Deux choses trouvées en l'écrivant, et toutes deux du bon côté :

**Le garde-fou de référence s'est déclenché** — contre une vraie référence, et
correctement : « versement fabriqué pour l'abonnement essaimtob3l31, présenté
sur abo-essai ». C'est la protection ajoutée en 0.7.0, jamais vue à l'œuvre
jusqu'ici.

**`RENOUVELER` porte le cycle qu'il vient de calculer.** Le script le
recalculait à la main avec `cycleApresPaiement` — deux calculs finiraient par
diverger, et c'est l'abonné qui verrait la différence. Il lit maintenant
`decision.cycle`.

Et une leçon pour qui écrira sa propre `Creances` : le dépôt exporte
`CREANCE_VIERGE`. Un état écrit à la main sans `joursAccordes` produit un cycle
dont la date est invalide, sans erreur.

---

## 0.20.0

### Ajouté

**`diagnostiquerAndroid`** — la passerelle interrogée, et ce qui ne va pas dit
en français, avec les gestes.

Le premier branchement d'un vrai téléphone a demandé quatre tentatives et une
heure. Rien n'était compliqué : une permission Android qui se donne en trois
gestes, dont un qu'on saute naturellement. Mais la passerelle répondait
`Failed`, et rien ne disait quoi faire.

Un marchand ivoirien ne lira pas la documentation d'Android en anglais pour
comprendre `uid 10657 does not have SEND_SMS`. Il conclura que cela ne marche
pas. Cent lignes remplacent l'heure qu'on a passée.

Il traduit la permission, le téléphone endormi, le mauvais `mode`, les deux
couples d'identifiants qu'on mélange, le mode avion, l'absence de réseau et la
limite d'émission d'Android. Une cause inconnue est rendue telle quelle, **en
disant qu'elle n'est pas traduite**.

**Il n'envoie aucun SMS** : il lit les envois récents. Un diagnostic qui coûte
un message ne se lance pas au démarrage, donc ne se lance jamais. Conséquence
assumée et écrite : sur une passerelle qui n'a rien émis, il ne peut pas dire si
la permission est accordée, et il le dit plutôt que de rassurer.

`ndank/envoi/transporteurs/passerelle-android` devient un point d'entrée :
`etatDuMessage` et le diagnostic sont faits pour l'hôte, pas pour le registre.

Éprouvé contre la vraie passerelle dans quatre situations.

---

## 0.19.3

### Éprouvé

**Le premier vrai SMS est parti**, le 7 septembre 2026 : un Samsung A15, une SIM
Orange ivoirienne, en mode local — donc sans qu'un octet ne transite par un
tiers. `Delivered` en cinq secondes, confirmé par l'appareil du destinataire.

Puis la chaîne entière contre la même SIM : le passage dépose, l'agent
long-poll, il émet, la file se vide, la santé ne signale rien.

Il a fallu **quatre tentatives**, et aucun des trois défauts n'était visible aux
700 tests. Le récit est dans le README, parce que les trois pièges se
reproduiront chez chaque marchand.

### Précisé

**Ni Resend ni Flutterwave ne sont complets**, et la liste le dit maintenant.

Resend émet, mais aucun courriel n'a atterri dans une **vraie boîte** — les
essais visaient ses adresses de test.

Flutterwave demande et constate, mais **rien n'a jamais bouclé** : le webhook
n'a jamais été reçu, et surtout **aucun paiement n'a jamais avancé un cycle**.
Le chemin paiement confirmé → `reconcilier` → versement compté → échéance
repoussée n'a tourné que contre des faux. C'est pourtant le seul qui décide si
un abonné garde son accès, et c'est le trou le plus sérieux du dépôt.

---

## 0.19.2

### Corrigé

**Le mode local n'avait jamais pu fonctionner.** Le commentaire affirmait que le
chemin de l'API était « commun au mode local et au mode nuage ». C'était faux, et
personne ne pouvait le savoir sans brancher un vrai téléphone :

- le **serveur** — `api.sms-gate.app`, ou le même logiciel auto-hébergé —
  expose `/3rdparty/v1/messages` ;
- l'**appareil** lui-même expose `/message`.

Un appel au chemin du serveur sur le téléphone rend `404`, sans autre indice.
C'est donc le mode qu'on recommande pour la confidentialité — celui où rien ne
transite par un tiers — qui était le seul cassé.

`ConfigPasserelleAndroid` prend désormais `mode: "serveur" | "appareil"`,
`"serveur"` par défaut. **On ne le devine pas depuis l'adresse** : un serveur
auto-hébergé peut vivre sur une adresse privée en `http`, exactement comme un
téléphone.

Le suivi d'état suit le même chemin que l'envoi — se tromper là donnerait un
message qui part et un suivi éternellement « inconnu ».

Constaté au premier branchement d'un vrai téléphone, le 7 septembre 2026.

---

## 0.19.1

### Corrigé

**La raison d'un échec n'était pas lue.** `etatDuMessage` cherchait `reason` à
la racine ; la passerelle range la cause **dans chaque destinataire**, ce qui
est logique — un message peut partir vers l'un et échouer vers l'autre — et ce
qui est invisible tant qu'on n'a pas fait échouer un vrai envoi.

Le premier essai réel a donc rendu « Failed » sans un mot, alors que la
passerelle disait exactement ce qui n'allait pas :

```
sendSMS: uid 10657 does not have android.permission.SEND_SMS.
```

C'est-à-dire la panne la plus banale de cette passerelle : l'application est
installée, le service tourne, l'API répond — et Android ne lui a jamais accordé
le droit d'envoyer un SMS. Sans ce message, on cherche dans le code.

Les causes sont dédoublonnées : dix destinataires refusés pour la même raison
donnent une ligne, pas dix.

### Constaté au premier essai réel

**Le mode local a tenu quatre-vingt-dix secondes.** Le premier `/health` a
répondu en 1,5 s — déjà lent pour un réseau local — puis le téléphone a disparu :
Android met le Wi-Fi en veille dès que l'écran s'éteint. C'est exactement le
« point de panne unique » que le README décrit, observé en direct.

Le mode nuage, lui, tient : c'est le téléphone qui maintient la connexion
sortante. Le compromis reste celui qui est écrit — le contenu transite par un
tiers.

---

## 0.19.0

### Ajouté

**`ndank/file/agent`** — celui qui vient chercher. C'était le dernier morceau,
annoncé comme « pas du TypeScript », et ce cadrage était faux.

Le problème n'a jamais été d'écrire une application Android : il était que la
passerelle et le serveur ne peuvent pas se joindre. L'agent tourne chez le
marchand, sur une machine du même réseau que le téléphone, et se place entre les
deux. Vers le serveur il appelle, donc le NAT est traversé ; vers le téléphone
il est déjà sur le bon réseau. Les deux moitiés se résolvent parce que quelqu'un
se tient au milieu.

**Il ne sait pas envoyer un SMS.** Il reçoit un `TransporteurSms` et le lui
confie : le même agent sert une passerelle Android, un modem USB ou Twilio, sans
qu'une ligne de sa boucle ne change. C'est le motif du dépôt — une boucle sur
des ports.

**`scripts/agent-sms.mjs`** le lance depuis des variables d'environnement, et
voyage dans le paquet : un marchand qui installe `ndank` le démarre sans cloner
le dépôt.

Trois arbitrages écrits dans le fichier : il acquitte aussi les échecs, sans
quoi les messages resteraient sous bail alors qu'on sait déjà qu'il faut
réessayer ; il revérifie la péremption avant **chaque** envoi, parce qu'un lot
de dix à six secondes d'intervalle prend une minute et que le dernier peut avoir
expiré ; et il s'arrête sur un 401, parce qu'un jeton révoqué ne se réessaie
pas.

### Corrigé

**Le bac à sable éprouvait une ressemblance, pas le code livré.** Sa première
version réimplémentait la boucle « demander, émettre, acquitter » à la main. Il
utilise désormais `agentSms` — seule l'émission reste simulée.

Le remplacement a immédiatement révélé un défaut du harnais : le test de
concurrence identifiait les messages par leur identifiant de file, que le
transporteur ne voit pas. Il compte maintenant les **numéros**, ce qui est de
toute façon la bonne propriété : aucun abonné ne doit recevoir deux fois le même
rappel.

Vingt vérifications, zéro échec — dont 24 abonnés joints par deux agents
simultanés, sans un doublon.

---

## 0.18.1

### Ajouté

**`npm run bac-a-sable-sms`** — la chaîne SMS entière sur de vraies sockets et
une vraie horloge, sans SIM.

Les 684 tests passent, et ils passent avec des horloges injectées et des appels
de fonction directs. Trois choses leur échappent par construction, et ce script
les couvre :

- **la latence**, affirmée jusqu'ici et désormais mesurée : 175 ms du dépôt à la
  réception par l'agent, donc compatible avec un code de connexion ;
- **le passage par HTTP** : le routeur est monté sur `node:http`, et la requête
  traverse une vraie socket ;
- **la concurrence** : deux agents sur la même file, 24 messages, 24 émissions
  distinctes. C'est le bail qui tranche, et aucun test unitaire ne le démontrait.

Il couvre aussi le bail après mort de l'agent, les refus de la route à travers
HTTP, et le constat `FILE_SMS` de `bilan()`.

Vingt vérifications, zéro échec au premier passage.

**L'agent y est simulé**, et c'est la seule chose à savoir : `emettre()` rend
« parti » sans rien émettre. La boucle « demander, émettre, acquitter » est en
revanche écrite exactement comme un agent Android devra la faire — le script
vaut donc de spécification pour qui l'écrira.

---

## 0.18.0

### Ajouté

**`ndank/file`** — la file d'attente des SMS, et l'inversion du sens de la
connexion.

Une passerelle SMS locale vit derrière une box, sur une adresse privée ; le
serveur du marchand vit chez Vercel ou dans un datacenter européen. On ne perce
pas un NAT depuis l'extérieur sans VPN ni port ouvert, et demander cela à un
marchand revenait à ne pas proposer la fonction.

Le passage quotidien ne joint donc plus personne : il dépose. L'appareil vient
chercher, émet, et rapporte. **L'hébergement redevient libre** — serverless,
conteneur, VPS à Francfort — et rien ne transite par un tiers.

**Du vrai long-polling**, et la différence décide de ce qu'on peut faire : la
requête est suspendue jusqu'à vingt-cinq secondes et libérée à l'instant où un
message arrive. Quelques centaines de millisecondes, donc le code SMS devient
possible sans WebSocket ni relais.

On sonde la file plutôt que d'écouter un événement, délibérément : le passage
tourne dans un cron, souvent un autre processus que le serveur web. Un émetteur
en mémoire ne franchit pas cette frontière, et la requête resterait suspendue
pendant que les messages s'empilent à côté.

**Le bail** est la seule exigence subtile du port. Un appareil qui prend dix
messages puis meurt n'émettra rien et n'acquittera rien ; sans bail, ils
seraient perdus en silence. La remise est donc « au moins une fois » — mieux
vaut un rappel en double qu'un abonné jamais prévenu.

**La péremption** est une durée éditoriale, pas technique. Un téléphone rallumé
après trois jours viderait sa file d'un coup, et l'abonné recevrait « accès
coupé dans 7 jours » le jour où il est coupé. Mieux vaut qu'un message meure que
d'arriver faux.

### Ce que cela ferme

**La panne d'une passerelle locale se voit enfin tout de suite.** Le README la
décrivait comme non couverte : il fallait qu'un lot entier échoue pour que
`bilan()` s'en aperçoive, vingt-quatre heures plus tard.

Une file renverse cela — personne ne vient chercher se voit immédiatement, sans
qu'un seul envoi ait eu à échouer. Nouveau constat `FILE_SMS`, gradué :
silencieux sous dix minutes d'attente, `ATTENTION` ensuite, `ALERTE` au-delà
d'une heure.

### Non écrit

`fileEnMemoire` sert à éprouver le chemin complet sans base ni téléphone, pas à
tenir une production : elle vit dans un processus et se vide au redémarrage.
L'implémentation Prisma reste à faire, et l'agent qui tourne sur le téléphone
aussi.

---

## 0.17.1

### Documenté

**« Brancher le SMS : ce que cela demande vraiment ».** Le courriel se branche en
dix minutes avec une clé d'API ; le SMS demande une décision, et souvent du
matériel. C'est la seule pièce de l'échelle de relance qu'un hôte doit se
procurer avant que le canal existe, et rien ne le disait en un endroit.

La section compare les trois voies, déroule la voie Android dans l'ordre, et
s'arrête sur celle qu'on découvre trop tard : **la joignabilité**. En mode local
rien ne transite chez personne, mais le serveur doit être sur le réseau du
téléphone — ce qui exclut un hébergement distant. En mode nuage cela marche de
partout, et le contenu des messages passe par un tiers. Il n'y a pas de bonne
réponse générale.

**Ce que `limiter` règle, et ce qu'il ne règle pas.** La tentation est de croire
qu'un paramètre a fait disparaître un risque :

- l'opérateur qui suspend la SIM — **atténué, pas supprimé**. L'espacement
  retire le motif qui déclenche la détection, il ne rend pas l'usage conforme à
  un contrat grand public ;
- le téléphone qui tombe en panne — **rien**. Seul `bilan()` le voit, et au
  passage suivant ;
- le débit d'un téléphone — **rendu explicite**, pas augmenté.

Et trois choses qu'aucune vérification n'atteint, parce qu'aucune API ne les
expose : si la SIM a du crédit, si l'opérateur limite, et si le message est
arrivé — sauf par la passerelle Android, seule à rendre `Delivered`.

### Corrigé

Deux affirmations de cette section étaient fausses, et ont été vérifiées contre
le code avant publication plutôt qu'après :

- Orange SMS ne refuse pas « en disant par quoi le remplacer » — il dit **où
  obtenir l'accès**, portail et produit nommés. La sortie réelle est citée ;
- `verifierEnvoi` prend `{ canal: { passerelle, identifiants } }`, et non
  `{ nom, identifiants }`. L'exemple donné n'aurait rien vérifié : il aurait
  répondu « passerelle inconnue « undefined » ».

---

## 0.17.0

### Ajouté

**`ndank/envoi/limite`** — `limiter(transporteur, { parMinute, parJour })`,
qui répond au premier des trois avertissements de la 0.16.0 : l'opérateur peut
suspendre une SIM qui émet trop, trop vite.

C'est un décorateur et non une option de l'adaptateur Android, parce que le
besoin n'appartient à aucune passerelle : un hôte sur SIM protège sa carte, un
hôte sur Twilio protège sa facture, et c'est le même mécanisme.

**Deux mécanismes, et ils ne servent pas à la même chose.** L'espacement est la
vraie protection — cinq cents relances à six secondes prennent cinquante
minutes, ce qui est sans importance la nuit et déterminant pour la SIM. Le
plafond est un garde-fou censé ne jamais se déclencher. N'avoir que lui serait
pire : les premiers messages partiraient en rafale, la carte serait signalée dès
le premier soir, et le plafond n'aurait rien empêché.

L'attente varie de ±30 % : un message exactement toutes les six secondes ne
ressemble à rien d'humain, et le hasard retire ce motif pour rien.

**Un refus n'est pas une perte.** Au plafond, on rend `parti: false` plutôt que
de lever : le moteur essaie le barreau suivant, la relance n'est pas notée, et
elle repart d'elle-même le lendemain. C'est le chemin qu'un abonné
momentanément injoignable emprunte déjà.

Une réserve écrite dans le fichier : l'ordre du lot ne change pas d'un jour à
l'autre, donc un plafond qui mord tous les jours prive toujours les mêmes
abonnés. Ce n'est alors pas un réglage mais un signal — d'où `surRefus`.

### Mesuré

Sur deux vrais numéros ivoiriens, les trois paliers de relance tiennent chacun
en **un seul segment** GSM-7 : 101 à 103 caractères, lien signé compris. Trois
relances par abonné coûtent donc trois SMS, et non six.

---

## 0.16.0

### Ajouté

**`passerelle-android`** — un téléphone Android comme passerelle SMS, pour
[android-sms-gateway](https://github.com/capcom6/android-sms-gateway)
(Apache 2.0).

Le SMS est le seul barreau payant de l'échelle, et c'est celui qui arrive. Chez
une passerelle internationale il se paie autour de cinq centimes vers la Côte
d'Ivoire ; depuis une SIM locale avec forfait, une fraction de cela. Sur cinq
cents abonnés relancés trois fois par mois, c'est la différence entre une
échelle qu'on déroule et une échelle qu'on rogne.

**Mais l'argument technique pèse plus que le prix.** Cette passerelle rend
`Delivered` — l'appareil du destinataire a confirmé la réception. C'est le seul
canal de Ndank où « reçu » a une réponse : chez Resend comme chez Twilio,
« parti » veut dire « accepté » et rien de plus, ce que la 0.15.1 a mesuré.

`etatDuMessage` permet de relire cet état après coup. Il vit hors du port
`Envoi`, qui doit répondre séance tenante : le moteur ne peut pas attendre un
accusé qui met des minutes.

### Ce qu'il faut savoir avant de s'en servir

Trois choses qu'aucun code ne rattrape, écrites dans l'adaptateur :

**L'opérateur peut suspendre la SIM.** Une carte grand public qui émet des
centaines de messages identiques ressemble, vue du réseau, à ce que les
opérateurs de la zone combattent activement. Le risque croît avec le volume.
C'est une décision de l'hôte, pas une que Ndank puisse prendre pour lui.

**Le téléphone est un point de panne unique.** Batterie, réseau, redémarrage :
l'échelle s'arrête sans bruit. `bilan()` le voit — tous les envois d'un canal
qui échouent donnent une `ALERTE` — mais seulement au passage suivant.

**Le débit est celui d'un téléphone.** Cinq cents abonnés passent ; cinquante
mille non.

### Non éprouvé

**Elle n'a jamais appelé un téléphone.** Écrite d'après la documentation, comme
Flutterwave l'était avant la 0.15.0 — où l'on a découvert que l'adaptateur ne
s'était jamais authentifié une seule fois. Une case de plus dans « ce qui n'est
pas encore éprouvé », et il faut la lire comme telle.

---

## 0.15.1

### Documenté

**« Parti » veut dire « accepté », pas « reçu ».** Éprouvé avec une vraie clé
Resend : une adresse qui rebondit rend `parti: true`. La passerelle accepte le
message, et le rebond n'arrive que plus tard, par webhook.

Un abonné dont l'adresse est morte compte donc comme joignable, et l'échelle de
relance croit l'avoir prévenu — alors qu'il ne saura rien de son échéance. Ndank
ne peut pas le rattraper : le port `Envoi` rend un booléen au moment de
l'envoi, pas un accusé différé. C'est écrit dans l'adaptateur, là où le prochain
lecteur le trouvera.

### Éprouvé

**Resend passe.** Une relance complète, rédigée par `redigerCourriel`, part et
rend son identifiant. Les trois chemins d'échec aussi : clé invalide → 401,
domaine non vérifié → 403 avec un message qui le nomme, rebond → accepté.

**La case #8 est confirmée à l'œil.** Le tableau de bord Flutterwave affiche
`XOF 2,000.00` — le même écran qui, sur Paystack, avait affiché `XOF 20.00`
pour la même somme.

Brevo, Twilio, Expo et MTN restent ouverts.

---

## 0.15.0

Flutterwave fonctionne. Éprouvé avec de vraies clés, pas déduit d'une lecture.

### Changement incompatible

**`ConfigFlutterwave` reprend `cleSecrete`**, et abandonne les `clientId` /
`clientSecret` que la 0.14.0 avait introduits.

La 0.14.0 avait porté l'adaptateur sur la **v4** de Flutterwave, en suivant la
documentation la plus récente : deux hôtes distincts, un échange OAuth
préalable, un flux en trois appels. C'était fidèle, et inutilisable. Le tableau
de bord d'un marchand délivre des clés `FLWSECK_…`, et l'IDP de la v4 les
refuse :

```
v4  idp.flutterwave.com  → 401  invalid_client
v3  api.flutterwave.com  → 200
```

On ne choisit pas l'API la plus moderne, mais celle qu'un compte marchand peut
réellement employer. Le travail v4 reste dans l'historique — il n'est pas perdu,
il est prématuré.

### Ajouté

**Un refus de démarrer sur une clé de production non assumée.** La v3 n'a qu'une
seule adresse : c'est le préfixe de la clé qui décide si l'on éprouve ou si l'on
débite. Une clé recopiée du mauvais onglet prélève de l'argent réel sans qu'aucune
configuration ne change d'apparence. L'adaptateur refuse donc une clé sans
`_TEST` tant que `production: true` n'est pas posé — le seul endroit du dépôt
où l'on préfère ne pas démarrer.

**`reseauGhana`.** Le Ghana est le seul marché où la v3 réclame le réseau, et il
ne se déduit pas du préfixe : la portabilité y est effective, donc un 024 n'est
plus forcément MTN.

**Un refus traduit.** La v3 répond `200` sur des erreurs, avec
`{"status":"error"}` dans le corps. Ne regarder que le code HTTP ferait prendre
un refus pour une charge ouverte — et l'abonné attendrait une invite qui ne
viendrait jamais.

### Éprouvé

**Flutterwave passe.** L'invitation part, la référence revient, le constat
retrouve la charge. Case #7 levée pour Flutterwave ; MTN reste ouvert.

**Les unités sont majeures, et c'est mesuré.** Une charge de `amount: 2000` en
XOF a rendu `charged_amount: 2000` et `app_fee: 40` — 2 % de deux mille francs.
Une lecture en unités mineures aurait donné 0,4. Case #8 levée.

**Cinq cases sur huit.**

---

## 0.14.0

L'adaptateur Flutterwave ne s'était jamais authentifié une seule fois.

### Changement incompatible

**`ConfigFlutterwave` prend `clientId` et `clientSecret`** au lieu de
`cleSecrete`. Ce n'est pas un renommage : la v4 n'accepte plus qu'on présente
une clé secrète en `Bearer`. On échange un couple identifiant/secret contre un
jeton d'accès valable dix minutes, et c'est ce jeton qui voyage.

Un hôte qui passait `cleSecrete` ne verra plus l'appel échouer autrement
qu'avant — il échouait déjà, silencieusement, à chaque fois.

### Corrigé

**L'authentification n'existait pas.** L'adaptateur envoyait
`Authorization: Bearer <cleSecrete>` en direct. La v4 exige un passage préalable
par `idp.flutterwave.com`. Le jeton est désormais échangé, gardé en mémoire
entre les trois appels d'une souscription, et renouvelé trente secondes avant
son échéance — sans cette marge, il peut expirer entre le moyen de paiement et
la charge, c'est-à-dire au moment précis où l'on parle d'argent.

**Les adresses étaient fausses.** On visait `api.flutterwave.cloud/…`, qui
n'existe pas. La documentation donne deux hôtes distincts,
`developersandbox-api.flutterwave.com` et `f4bexperience.flutterwave.com` — la
différence est invisible à la lecture et absolue à l'exécution.

**`X-Idempotency-Key` et `X-Trace-Id` manquaient.** La clé d'idempotence dérive
de la référence, et non du hasard : une clé tirée au sort satisferait la
validation et ne protégerait de rien, puisque deux passages simultanés
ouvriraient deux charges chacune avec sa clé unique.

### Éprouvé

**Les unités de Flutterwave sont bien majeures.** La documentation v4 donne
`{ "currency": "GHS", "amount": 200 }` pour deux cents cedis. La case #8 tombe.

**Rien de tout cela n'aurait pu se voir en relisant du code.** Les 628 tests
passaient, et ils passaient contre un faux `Http` qui répond à n'importe quelle
adresse sans regarder un en-tête. Il a fallu ouvrir la documentation officielle
et la comparer ligne à ligne.

---

## 0.13.3

### Corrigé

**Le bac à sable ne pouvait pas répondre à la case qu'il servait.** L'essai
Flutterwave envoyait `2000 XOF` en dur — et c'est précisément le cas où la
conversion ne prouve rien.

`versFournisseur` calcule `decimalesFournisseur - exposant(devise)`. Pour
Flutterwave, zéro décimale ; pour le franc CFA, zéro décimale. L'écart est nul,
donc 2 000 part comme 2 000, que l'hypothèse des unités majeures soit juste ou
fausse. On aurait pu ouvrir un compte sandbox, lancer l'épreuve, la voir passer,
et n'avoir rien appris.

Le script prend désormais `FLUTTERWAVE_DEVISE=NGN` par défaut — une devise à
décimales, où 200 000 mineures partent comme 2 000 — affiche ce qui va sur le
fil, et **prévient** quand on lui donne une devise qui ne départage pas.

**Le numéro suit la devise.** En passant à NGN, l'adaptateur a refusé :
« l'indicatif +225 paie en XOF, l'abonnement est en NGN ». C'est juste, mais
l'erreur parle de devise quand le problème est le numéro, et l'on cherche au
mauvais endroit. Une table indicatif ↔ devise l'accorde, et
`FLUTTERWAVE_TELEPHONE` la contourne.

---

## 0.13.2

Quatre paris levés, et trois consignes fausses corrigées — par une installation
réelle dans Baobart, contre un vrai PostgreSQL.

### Corrigé

**La consigne d'installation du schéma ne fonctionnait pas.** Elle proposait de
copier les modèles dans un second fichier `prisma/ndank.prisma`, ce qui demande
la préversion `prismaSchemaFolder` que Prisma 6 n'active pas. Un hôte qui
suivait le README à la lettre n'allait nulle part. Les modèles se recopient à la
suite du `schema.prisma` existant.

**`bornesDe` s'importe de `ndank/api/tableau`**, et non de `ndank/api` qui porte
le routeur. Le README le citait sans dire d'où, donc il fallait deviner — et le
nom le plus court est le mauvais.

**`grille()` rend un tableau**, pas un objet à interroger. Une offre se retrouve
avec `offreDe(GRILLE, id)`. Le README ne le disait pas.

### Documenté

**Expo n'exige aucun identifiant, donc `verifierEnvoi` ne peut rien dire.** Le
service public d'Expo accepte les envois anonymes ; il n'y a rien à configurer,
donc rien à vérifier. La conséquence méritait d'être écrite : une passerelle
push mal branchée passe la vérification sans un mot, et c'est le seul canal du
dépôt dont on ne peut pas dire au démarrage s'il est prêt.

### Éprouvé

Quatre cases de « ce qui n'est pas encore éprouvé » sont cochées : l'adaptateur
Prisma, la migration, le filtre JSON de `signauxPrisma` et `$transaction`. Le
détail et les preuves sont dans le README.

Le filtre JSON est celui qui inquiétait le plus : `bilan()` en dépend pour
distinguer une passerelle SMS morte d'échecs dispersés. S'il avait rendu zéro en
silence, l'alerte n'aurait jamais sonné — et rien ne l'aurait signalé.

Restent quatre paris, dont deux entamés : les passerelles d'envoi et les
fournisseurs sont validés à la configuration, jamais sur le fil.

---

## 0.13.1

### Ajouté

**`npm run apercu`** — rend les deux pages abonné dans un dossier, sans base,
sans fournisseur et sans serveur.

Les tableaux de bord sont partis chez Ndank App, mais la page de relance et le
checkout public restent servis par le marchand. Les voir demandait jusqu'ici
tout le système en marche : une base, un jeton signé, un abonné en retard.

Le script voyage dans le paquet (`files`), donc un projet qui installe `ndank`
peut le lancer tel quel. Il passe par `routeurPage` et non par les fonctions de
rendu — qui ne sont pas exportées — et il **vérifie le code de réponse** plutôt
que de l'afficher : une page qui rend 410 s'ouvre parfaitement dans un
navigateur et ne montre pas ce qu'on croit. C'est arrivé la première fois qu'il
a tourné, sur des dates de démonstration devenues trop vieilles.

---

## 0.13.0

Les neuf promesses des maquettes, et l'état de santé qui va au-delà du
battement.

### Ajouté

**`ndank/argent`** — `parMois`, `recurrentMensuel`, `evolution`. Il ne mélange
jamais deux devises et arrondit une fois par groupe : additionner des XOF et des
NGN donne un nombre qui ne veut rien dire, et arrondir à chaque ligne fait
dériver un total de plusieurs unités sur cinq cents abonnés.

**`ndank/relances`** — `coutDesRelances` répond à « combien m'a coûté l'échelle
ce mois-ci », et `statistiques` mesure le délai d'un abonné contre **l'échéance
visée**, lue dans la référence, et non contre son paiement précédent. Un abonné
qui paie deux jours en retard tous les mois a un délai constant, pas croissant.

**Le checkout public** — `lienOffre` produit une adresse qu'on met sur un site,
et `/o/<jeton>` vend une offre en trois champs. Rien n'est stocké entre la
demande de paiement et le retour : l'offre et l'abonné voyagent dans la
référence, donc pas de table d'attente, pas de purge à écrire, et pas de réponse
à trouver à « que fait-on des lignes que personne n'est venu chercher ».

Le courriel est obligatoire : c'est le barreau gratuit de l'échelle, et sans lui
chaque relance de cet abonné coûte un SMS.

**`ndank/projection`** — la seule question qui ne se répond pas chez l'hôte.
« Voir tous mes abonnements » ne peut pas se traiter chez le marchand : un
abonné chez trois hôtes est trois lignes dans trois bases que rien ne rapproche.
Chaque hôte pousse donc de quoi afficher une carte ; l'argent, les versements,
les webhooks et les coordonnées complètes ne bougent pas.

On envoie des **dates**, jamais un état. `etatDe` reste la seule autorité, et
Ndank App l'applique aux dates reçues — sinon un abonné lirait « à jour » chez
lui et « suspendu » chez le marchand, selon la fraîcheur de la dernière poussée.

**`ndank/identite`** — `normaliserIdentifiant` et `empreinte`.

L'empreinte **n'est pas de l'anonymisation**, et le fichier le dit sans détour :
un numéro vit dans un espace minuscule, et quiconque tient le poivre en dresse
la table. Ce qu'elle fait, c'est qu'une copie de la base de Ndank App prise sans
le poivre ne livre pas un annuaire. Ndank App détient donc bien des données
personnelles, et l'empreinte ne l'en dispense pas.

**`ndank/code`** — le code à six chiffres du SMS de connexion. Dérivé de
`HMAC(secret, identifiant + fenêtre)` plutôt que tiré au sort et rangé quelque
part : pas de table, pas de purge, pas de code oublié en base six mois plus
tard. C'est RFC 4226 avec une fenêtre de temps à la place du compteur.

Il ne fait **pas** d'authentification — la session, le cookie et l'écran sont à
Ndank App. Six chiffres font un million de possibilités, ce qui se parcourt en
quelques secondes : le code ne protège rien par lui-même, c'est le nombre
d'essais qui protège. `Tentatives` n'est donc pas optionnel et `verificateur()`
refuse de se construire sans lui.

**`ndank/sante`** et **`ndank/prisma/sante`** — l'état de santé élargi.

Le battement répond à « est-ce que le moteur tourne ». Mais un moteur qui tourne
parfaitement peut passer ses journées à ne rien faire : la passerelle SMS refuse
la clé depuis mardi, les webhooks arrivent avec une signature qu'on rejette
depuis le dernier déploiement, quarante abonnés ont payé sans que leur
abonnement bouge. Rien de cela n'arrête le passage quotidien.

Chaque constat porte son geste, même règle que `direSante` : « 12 échecs
d'envoi » n'aide personne, « 12 relances sur 130 n'ont pas pu partir » se
comprend. `GET /sante` porte `constats` et `pire` quand les signaux sont
branchés, et garde exactement sa forme quand ils ne le sont pas.

**Quatre gestes d'écriture** — « Relancer maintenant », « Marquer payé »,
« Suspendre l'accès », « Résilier », sur `ndank/api/gestes` et un jeton à part.

**L'opérateur habituel**, les **statistiques par abonné**, et la **répartition
par fournisseur**.

### Deux arbitrages qui valaient d'être écrits

**Ce qu'on ne sait pas lire est un constat, pas un zéro.** Si la requête qui
compte les envois ratés échoue, rendre zéro ferait afficher « tout va bien » sur
la foi d'une question qu'on n'a pas pu poser. `bilan()` ne lève jamais et isole
chaque signal : ce qui échoue devient `ILLISIBLE`, le reste est rendu.

**« Tentés » ne vient pas du journal.** Le journal ne garde pas les envois
réussis, sauf si l'hôte le demande — donc `tentes === echoues` partout, et le
bilan aurait annoncé chaque jour que toutes les passerelles sont mortes. Une
alerte qui se déclenche toujours ne se lit plus au bout d'une semaine. Les
partis se comptent dans `Relance.canaux`, qui est écrit quoi qu'il arrive.

### Corrigé

**Deux écritures d'un même numéro ne donnaient pas la même identité.**
« 07 00 00 00 00 » et « +2250700000000 » produisaient deux empreintes. Deux
hôtes qui rangent le numéro autrement auraient donc donné deux identités à la
même personne, et la vue multi-sites — dont c'est toute la raison d'être —
n'aurait affiché qu'une carte sur deux. Sans erreur, sans trace, sans que
personne ne sache quoi chercher.

`normaliserIdentifiant` **lève** sur un numéro qui n'est pas en E.164 plutôt
que d'en fabriquer un second. On ne peut pas deviner l'indicatif manquant —
« +225 » a l'air raisonnable jusqu'au premier abonné sénégalais — mais l'hôte
sait le sien, et il a déjà `enE164`.

Trouvé par un test, en écrivant le code SMS.

**`referenceDeSouscription` était ambiguë.** Une offre `pass-pro` et un abonné
`usr-1` donnaient `S-pass-pro-usr-1-3`, qui se relit de quatre façons. Tout est
désormais encodé en hexadécimal.

**`lienOffre` produisait `base/JETON` au lieu de `base/o/JETON`.** Corrigé dans
`lienOffre` plutôt que dans la documentation : un hôte ne doit pas pouvoir
oublier le segment.

### Déplacé

**Les maquettes partent dans leur propre dépôt**,
[Ndank-app](https://github.com/auceps-dev-team/Ndank-app). Elles décrivent des
écrans que cette bibliothèque ne rendra jamais : le tableau de bord marchand et
l'espace abonné appartiennent à l'application hébergée, qui a une base et des
sessions, quand `ndank` n'a ni l'une ni les autres.

Le paquet publié ne change pas : `files` ne les a jamais embarquées.

### Ce qui n'a pas été fait, et pourquoi

**L'authentification.** Ndank livre le code SMS, pas la connexion. Une
bibliothèque qu'on installe chez un marchand n'a ni compte, ni session, ni
écran — et lui en donner ferait porter au SDK une responsabilité qui appartient
à Ndank App.

---

## 0.12.0

Cinq journaux qui n'écrivaient nulle part, et une table morte depuis six
versions.

### Ajouté

**`ndank/prisma/journal`** — `journalPrisma(client, { projetId })` remplit les
cinq crochets `journal?` de l'envoi, de la page, des webhooks, de l'API et des
gestes. Aucun n'était implémenté : ils existaient, ils étaient documentés, et
tout ce qu'ils racontaient disparaissait à la fin du processus.

**`WebhookRecu` cesse d'être morte.** Déclarée dans le schéma depuis la 0.4.0,
jamais écrite une seule fois. Une table morte n'est pas neutre : elle fait
croire qu'on garde quelque chose. Le gestionnaire de webhooks porte désormais le
corps brut et le verdict de signature sur ses faits **terminaux** — jamais sur
`RECU`, qui est émis avant qu'on sache, et `signatureValide` n'accepte pas de
doute.

### Ce qu'il jette, et pourquoi

Un journal qui se remplit de bruit cesse d'être lu — ce dépôt porte déjà
l'argument, écrit à propos des pertes GSM-7 : on criait au loup à chaque
relance, si bien qu'une vraie perte n'aurait plus été vue.

- **envoi** : les échecs seulement. Les relances parties sont déjà dans
  `Relance`, avec leurs canaux ;
- **page** : tout, ouvertures comprises — c'est le seul endroit qui dise combien
  de gens ouvrent sans aller au bout ;
- **webhooks** : tout ;
- **API** : les non-2xx — un tableau de bord qui interroge toutes les trente
  secondes produit deux mille huit cents lectures par jour ;
- **gestes** : les refus — les gestes posés sont déjà dans `Evenement`.

**Une exception, trouvée par un test qui se contredisait.** « On jette les
réussites » était trop large. Expo répond `200` avec un refus **par appareil** :
une notification part vers un téléphone et est refusée par l'autre, dont
l'application a été désinstallée. `Relance` note l'envoi, pas ce jeton-là — et
c'est lui qui fait qu'un abonné *semble* joignable en push alors qu'il ne l'est
plus. Un envoi réussi qui rapporte des jetons morts est donc conservé.

Le commentaire du test disait la bonne chose, son assertion disait le contraire.
C'est la politique qui avait tort.

### Il tamponne

Les crochets sont synchrones à dessein : celui de l'envoi est appelé dans la
boucle du passage quotidien, où une écriture lente ralentirait tout le lot. On
ne peut donc pas attendre — et écrire sans attendre, cinq cents insertions de
front, serait une rafale sur la base au moment où elle sert à autre chose.

Le journal accumule, écrit par lots, et se vide tout seul quand le lot déborde.
`vider()` ne lève jamais ; `surErreur` existe pour que son propre échec se voie
— sans lui, une base qui refuse les écritures le rendrait silencieusement
inutile, c'est-à-dire exactement la panne qu'il existe pour révéler ailleurs.

---
## 0.11.0

Le moteur dit maintenant s'il tourne encore.

### Ajouté

**`ndank/battement`** — `passerEtTracer`, `sante`, `direSante`.

Tout le reste de ce dépôt s'occupe de ce qui peut mal se passer *pendant* un
passage : passerelle en délai d'attente, ligne corrompue, fournisseur qui répond
de travers. Chacun est rattrapé, compté, journalisé.

**La panne la plus coûteuse n'est pas là.** C'est le passage quotidien qui *ne
tourne plus du tout* — le cron meurt, le conteneur ne redémarre pas, un
déploiement casse la planification. Alors il n'y a aucun échec à journaliser : il
y a du **silence**, et le silence ressemble exactement à « tout va bien ».

Pendant ce temps, plus une relance ne part et plus un accès n'est coupé. Le
tableau de bord continue d'afficher des chiffres justes — l'état se déduit des
dates, donc il ne ment pas — mais plus personne n'agit dessus. On s'en aperçoit
quand un abonné appelle pour dire qu'il n'a jamais été prévenu, trois semaines
plus tard.

D'où le renversement : **on enregistre chaque passage, y compris ceux où tout
s'est bien passé.** Un journal d'incidents ne le fait jamais — il n'a rien à dire
d'un jour sans incident — et c'est précisément pour cela que cette panne lui
échappe partout.

**Trois états, et non deux.** La trace s'ouvre *avant* le passage et se ferme
après. Un passage qui a démarré et n'a jamais fini est donc distinguable d'un
passage qui n'a jamais démarré : le premier laisse peut-être la base à moitié
écrite, le second veut dire que la planification est morte. Les confondre ferait
chercher au mauvais endroit.

**Vingt-six heures, et non vingt-quatre.** Un cron quotidien dérive — 6 h 00 un
jour, 6 h 05 le lendemain — et un seuil à vingt-quatre alerterait sur cette
dérive normale chaque semaine, jusqu'à ce que plus personne ne regarde.

**`direSante` attache une action à chaque état.** « BLOQUE » sans rien d'autre
n'aide personne ; « un passage a démarré il y a 4 h et n'a jamais fini » se
comprend, et la suite se devine. Et quand tout va bien, il le dit — « rien à
faire » vaut mieux qu'un silence de plus.

**`GET /sante`** sur l'API de lecture, et le modèle `Passage` dans le schéma.
`portsPrisma` rend `battements`.

### La seule exception à la règle des jours civils

Partout ailleurs, Ndank compare des jours civils : c'est ce qui empêche l'heure
du cron de décider d'une coupure d'accès. Ici on mesure **le cron lui-même**, et
les heures sont la bonne unité — un passage à vingt-cinq heures va bien, un à
cinquante ne va pas, et les deux peuvent tomber sur « hier » en jours civils.

---
## 0.10.1

Un correctif, trouvé en expliquant la version précédente.

### Corrigé

**Les deux écritures d'un paiement manuel tombent ou réussissent ensemble.**

La 0.10.0 les enchaînait — le reçu, puis l'échéance — en pariant qu'un rejeu
réparerait une panne au milieu. Le pari était faux.

Écrire le reçu pose `compteLe`. Au rejeu, `dejaCompte` répond « déjà compté »,
`reconcilier` rend « rien à faire », et **l'échéance ne bouge jamais**. L'abonné
a payé, l'argent est enregistré, son abonnement reste en retard — et aucune
tentative ne peut le corriger.

`reconciliation.ts` avait pourtant posé la règle dès la 0.3.0 : « faire avancer
une échéance et noter le versement qui l'a payée doivent tomber ou réussir
*ensemble* ». `marquerPaye` faisait exactement ce que ce paragraphe interdit.

### Ajouté

**`Interventions.ensemble`**, facultative, et sa forme évite un second piège.
Ceci ne transactionne rien :

```ts
ensemble: (travail) => client.$transaction(() => travail())
```

Prisma ouvre bien une transaction, mais les écritures de `travail` passent par
le client extérieur — pas par le `tx` qu'il vient de fournir. Tout paraît
normal, et rien n'est atomique. Ce serait pire que de ne rien avoir : on aurait
cessé de se méfier.

`travail` **reçoit** donc les écritures, construites contre le client
transactionnel. `ClientNdank.$transaction` est typé pour rendre un `ClientNdank`,
ce qui oblige l'adaptateur à les reconstruire — un `() => Promise<T>` aurait
laissé écrire le piège sans qu'aucun type ne proteste.

**`PortsIntervention.exigerEnsemble`** permet de refuser un paiement manuel
plutôt que de l'écrire sans filet. Un réglage, pas une supposition : l'hôte
choisit ce qu'il préfère risquer, en le sachant.

### Vérifié ailleurs

**`souscrire` est sûr**, et la raison est écrite dans le fichier : sa première
écriture est un `upsert` idempotent, la seconde est gardée par une lecture. Une
panne au milieu laisse une fiche de contact orpheline, sans conséquence, et le
rejeu reprend proprement. C'est exactement ce qui manquait à `marquerPaye`, dont
la première écriture posait un verrou qui empêchait la seconde d'avoir lieu.

**`agir` et `relancerMaintenant`** envoient puis notent : une panne au milieu
renvoie le message demain. Un doublon, pas de l'argent — l'arbitrage déjà posé.

---
## 0.10.0

Les quatre verbes que les maquettes portaient depuis le début. Deux d'entre eux
ont révélé des défauts du cœur qu'aucun écran n'avait encore mis au jour.

### Corrigé dans le cœur

**Résilier n'est pas confisquer.** `accesOuvert` se contentait de lire l'état, et
`etatDe` rend `RESILIEE` en premier — donc l'accès tombait à l'instant du clic.
Un abonné qui résilie le 3 a payé jusqu'au 30 : lui couper le service alors,
c'est garder son argent et lui retirer ce qu'il a acheté.

Résilier veut dire deux choses, et deux seulement : plus de relance, plus de
renouvellement. Les deux étaient déjà vraies ailleurs — `gesteDuJour` rend
`RIEN` sur un résilié, et le lot du passage les écarte. Le temps déjà payé
reste dû, **sans grâce au-delà** : la grâce existe pour laisser le temps de
payer pendant qu'on relance, et on ne relance pas un résilié.

**Suspendre à la main ne pouvait pas s'exprimer.** L'état se déduit des dates ;
une suspension manuelle n'a aucune date qui la porte — un abonné à jour,
suspendu pour un litige, a exactement les mêmes dates que la veille.

D'où `suspenduLe`, **seule colonne d'état du schéma**. L'exception se justifie :
ce que l'architecture refuse, ce sont les *conclusions* — une colonne `etat` qui
se désynchroniserait le jour où un passage rate son tour. Ce qu'elle garde, ce
sont les *faits*, et « le marchand a suspendu cet abonné le 4 septembre » en est
un. Contrairement à la résiliation, elle coupe l'accès sur-le-champ : c'est sa
raison d'être.

### Ajouté

**`ndank/intervention`** — `suspendre`, `retablir`, `resilier`, `marquerPaye`,
`relancerMaintenant`.

L'API du tableau de bord avait été conçue en lecture seule pour deux risques
nommés : les erreurs de saisie et la corruption. Ces verbes les rouvrent, donc
ils y répondent plutôt que de s'en remettre à la prudence de qui clique :

- **rien ne s'écrit sans auteur.** Une base qu'on peut modifier sans laisser de
  trace est une base dont on ne peut plus rien reconstituer ;
- **un paiement manuel exige une pièce** — reçu, virement, bordereau. C'est le
  geste le plus lourd du tableau de bord, le seul qui fasse apparaître un mois
  d'abonnement sans qu'un franc ait bougé. La pièce le rend vérifiable après
  coup, et **idempotent** : l'identifiant du versement en dérive ;
- **une relance manuelle est bornée à une par jour.** Un bouton se clique cinq
  fois quand rien ne semble se passer ; cinq SMS partent, ils sont facturés, et
  l'abonné les reçoit tous.

`marquerPaye` passe par `reconcilier`, comme un vrai paiement : même politique
de règlement, même cumul des versements partiels, même contrôle de devise. Un
chemin séparé aurait produit deux arithmétiques pour un seul fait, et c'est
toujours la seconde qui se trompe. Il écrit le versement **avant** d'avancer le
cycle — si la seconde écriture tombe, on rejoue ; l'inverse offrirait un mois.

`relancerMaintenant` choisit le palier d'après l'échéance, jamais d'après le
clic. Laisser choisir le canal aurait fait cliquer « SMS » par défaut — c'est
celui dont on est sûr qu'il arrive — et rendu chaque relance payante.

Aucun verbe ne lève sur un refus : « déjà suspendu », « reçu déjà enregistré »,
« une relance est déjà partie aujourd'hui » sont des cas normaux.

**`ndank/api/gestes`** expose les cinq verbes en HTTP, **sur une adresse et un
jeton distincts de ceux du tableau de bord**. `routeurApi` reste en lecture
seule, et la raison n'a pas changé : il sert une application cliente,
distribuée, dont le jeton est extractible. Les mélanger aurait fait qu'un jeton
volé dans une application Android donne le droit de marquer des abonnements
comme payés.

L'auteur arrive par l'en-tête `X-Ndank-Auteur`, posé par le serveur de l'hôte
depuis sa session — jamais par le corps, où il serait déclaratif. Sans lui, on
refuse d'écrire plutôt que de journaliser « inconnu ».

**`portsPrisma` rend `interventions`.** La pièce justificative devient la clé
d'idempotence du versement, via la même unicité que les opérateurs. Le journal
des gestes porte l'horodatage dans sa clé et non le cycle : deux suspensions
successives sont deux faits distincts — l'inverse du journal du moteur, où la
clé de cycle sert à n'en garder qu'un.

---
## 0.9.0

Une erreur d'un facteur cent, trouvée en regardant un tableau de bord.

### Corrigé

**Paystack compte en centièmes, même pour le franc CFA.** Relevé en mode test :

```
envoyé « amount: 2000 »    → affiché « XOF 20.00 »
envoyé « amount: 200000 »  → affiché « XOF 2,000.00 »
```

Ndank affirmait partout que le franc CFA n'a pas de subdivision, donc que deux
mille francs se transmettent `2000`. La première moitié est vraie — l'ISO 4217
donne bien zéro décimale au XOF. La seconde était fausse.

**Un abonnement à 2 000 F était prélevé vingt francs.** Personne ne s'en serait
plaint : c'est une erreur qui va dans le sens de l'abonné. Le marchand l'aurait
découverte sur son relevé, un mois plus tard.

Pourquoi elle était restée invisible : pour le naira et le cedi, la convention
de Paystack coïncide avec la norme — kobo, pesewas. L'écart n'apparaît que sur
les devises à zéro décimale, c'est-à-dire exactement celles de la zone que
Ndank sert.

### Ajouté

**`ndank/devise`** porte la table ISO 4217 et les deux conversions. L'unité
interne reste la norme — `2000` en XOF vaut deux mille francs, `2000` en GHS
vaut vingt cedis — et **chaque adaptateur convertit**, au même titre qu'il
traduit les statuts. Une erreur chez l'un ne contamine pas les autres, et la
règle se lit là où elle s'applique.

L'arithmétique reste entière dans les deux sens : un flottant sur de l'argent
réel est la seule erreur qu'on ne rattrape jamais. Une division qui ne tombe
pas juste arrondit **au supérieur**, pour ne pas encaisser moins que le prix
affiché.

`formater()` écrit un montant pour un humain, avec le bon nombre de décimales
— parce que trois couches en avaient besoin et que chacune l'aurait écrit à sa
façon.

**Le refus de devise est reformulé.** `Currency not supported by merchant` ne
dit pas qu'il parle du compte marchand, et on cherche donc du côté de la
requête. L'adaptateur nomme la vraie cause.

### Ce qui reste non vérifié

**La convention de Flutterwave n'a pas été mesurée**, faute de clé. `0` traduit
la lecture qu'on a de sa documentation — des unités majeures, l'inverse de
Paystack. Le fichier le dit en toutes lettres.

Ce doute ne peut pas mordre le marché principal : pour le franc CFA, les deux
lectures coïncident, donc la conversion est l'identité. Il ne concerne que les
devises à deux décimales chez un hôte Flutterwave — et s'il se révélait faux,
il **sous-facturerait**. C'est le sens dans lequel on préfère se tromper. Le
bac à sable le vérifie dès qu'une clé est posée.

### Documenté

**La devise est celle du compte, pas celle de la requête.** Un compte marchand
n'active que les devises de son marché : sur un compte XOF, Paystack refuse
`NGN`, `GHS`, `KES`, `ZAR` et `USD`. Écrire `GHS` dans sa grille avec un compte
sénégalais ne produit pas une conversion, mais un refus — au premier abonné qui
clique.

---
## 0.8.1

Le bac à sable a tourné pour la première fois contre un vrai compte Paystack.
Neuf vérifications, dont une qui a trouvé un défaut sérieux.

### Corrigé

**`abandoned` veut dire « pas encore », et non « trop tard ».** Relevé, trois
secondes après l'initialisation :

```
initialize  →  reference « st1788517633705 »
verify      →  status "abandoned"
               gateway_response "The transaction was not completed"
               paid_at null
```

Paystack marque `abandoned` dès qu'une transaction existe et n'est pas réglée —
donc pendant **tout** le temps où l'abonné est en train de payer. L'adaptateur
le traduisait en `EXPIRE`, par lecture du mot.

La page de validation traite `EXPIRE` comme terminal : elle cesse d'interroger
et annonce « la demande a expiré avant que vous ne la validiez ». L'abonné
voyait donc ce message cinq secondes après avoir cliqué sur « Régler », alors
qu'il saisissait son code sur l'écran du fournisseur. Il revenait en arrière,
recommençait, payait deux fois — ou renonçait.

Aucune relecture du code ne l'aurait attrapé : le mot anglais dit le contraire
de ce que le champ signifie. Et aucun test contre un faux non plus — c'est
celui qui écrit le faux qui décide quand renvoyer `abandoned`, et il le renvoie
quand il pense à l'abandon.

Paystack ne distingue jamais « pas encore » de « renoncé » : le statut reste
`abandoned` dans les deux cas. C'est donc à Ndank de décider quand cesser
d'attendre — la page le fait au bout de deux minutes, le passage quotidien au
bout de l'échéance.

**Le contrôle du doublon acceptait n'importe quelle exception.** Une coupure
réseau y serait passée pour une confirmation. Il vérifie maintenant que le
motif parle de duplication.

### Confirmé contre le vrai bac à sable

- **Paystack refuse une référence déjà vue** — `Duplicate Transaction
  Reference`, en 400. C'est ce sur quoi repose le correctif de la 0.7.0, et ce
  n'était jusqu'ici qu'une affirmation dans un commentaire ;
- **une référence inexistante lève** — `Transaction reference not found.`, en
  400 — plutôt que de ressembler à un échec de paiement, ce qui couperait
  l'accès de quelqu'un ;
- **le XOF et le canal `mobile_money` fonctionnent ensemble** : la transaction
  revient avec `channel: "mobile_money"`, `currency: "XOF"`, `amount: 2000` —
  ce qui confirme au passage que les unités mineures du franc CFA sont bien des
  francs entiers ;
- **la référence de la 0.7.0 passe le jeu de caractères de Paystack.**

### Appris en chemin

**Une adresse en `.test` est refusée.** Le harnais employait
`essai@ndank.test` — `.test` est pourtant le domaine réservé aux essais
(RFC 2606). Paystack répond `"email" must be a valid email`, en 400 : un
message qui ne dit pas que c'est le domaine de premier niveau qui gêne.

**Un compte n'active que les devises de son marché.** NGN, GHS, KES, ZAR et
USD reviennent en `403 Currency not supported by merchant` sur un compte XOF.
Le message est clair — pour peu qu'on sache qu'il parle du compte et non de la
requête.

---
## 0.8.0

Ndank s'installe. Et l'on peut enfin dire ce qu'on vend, et faire naître un
abonnement.

Cette version répond à cinq questions posées sur le produit lui-même — la
vérification a trouvé plus de manques que de défauts, ce qui est la bonne
nouvelle et la mauvaise à la fois.

### Ajouté

**`npm install ndank` fonctionne.** Il ne fonctionnait pas, et rien dans le
dépôt ne le disait : `"private": true` interdisait la publication, `main`
pointait sur `./src/moteur.ts` — du TypeScript brut — et il n'y avait aucune
étape de construction. Ce qui manquait n'était pas la permission, c'était le
paquet.

`tsup` construit vingt-sept points d'entrée en ESM **et** en CommonJS, avec les
types. Le CommonJS n'est pas du zèle : une part considérable des services Node
en production tourne encore ainsi — Express au premier chef — et
`require("ndank")` doit marcher.

**`scripts/epreuve-paquet.mjs`** fait ce que fera l'hôte : `npm pack`, puis
`npm install` dans deux projets vides — un ESM, un CommonJS — puis l'import des
vingt-sept chemins et l'appel de quelques fonctions. Les tests du dépôt
importent par chemins relatifs et ne passent jamais par `package.json` : ils ne
pouvaient rien dire de ce qu'un hôte reçoit. Le CI l'exécute.

**La grille tarifaire** — `ndank/offre`. Le schéma portait un modèle `Offre`
sans lecteur, et un hôte du niveau 1 n'avait aucun endroit où dire ce qu'il
vend. Elle se déclare en code ou se lit en base, et dans les deux cas elle est
vérifiée. Chaque règle a un coût réel : un montant non entier se fait arrondir
ou refuser chez le fournisseur ; deux offres au même identifiant font que
l'abonné paie l'une et reçoit l'autre ; une cadence inconnue ne se rattrape
qu'au moment de renouveler, un mois plus tard.

Elle attrape **« CFA »**, et c'est le point qui compte pour cette zone : trois
lettres majuscules, donc une vérification de forme le laisse passer. Ce n'est
pourtant pas un code ISO 4217 — le franc CFA s'écrit `XOF` ou `XAF`. Personne
n'écrit « XOF » sur une facture, et les fournisseurs refusent avec un message
parlant de devise non prise en charge : on cherche alors du côté du compte
marchand.

**La souscription** — `ndank/souscription`. Ndank savait relancer, suspendre,
clore, renouveler, encaisser, réconcilier : tout le cycle de vie d'un
abonnement **qui existe déjà**. Aucune ligne ne savait en créer un.

`souscrire()` part d'un paiement constaté, et ce refus de faire autrement est
la décision qui donne sa forme au module. Un abonnement « en attente de premier
paiement » ne peut pas s'exprimer dans le modèle de cycle — un cycle *commence*
à un paiement. Inventer un cycle de durée nulle produirait soit un accès
ouvert, soit un abonné relancé chaque jour pour un abonnement qu'il n'a jamais
pris.

`Souscriptions.enCours` protège du double abonnement : le double-clic, ou
l'abonné qui repaie parce qu'il n'a pas vu la confirmation, rendent
l'abonnement existant au lieu d'en créer un second — dont il ne verrait jamais
l'un, et qui le relancerait pourtant.

**Trois routes d'API**, tirées des questions posées :

- `GET /offres` — la grille, sans la recopier dans un écran où elle finirait
  par diverger de ce qu'on facture ;
- `GET /abonnements/<id>/versements` — chaque ligne dit `regleNonCompte` : un
  versement réglé mais jamais compté est un paiement qui n'a **pas** prolongé
  l'abonnement, ce qu'on cherche exactement quand un abonné dit avoir payé ;
- **les coordonnées de l'abonné**, dans la liste comme dans le détail. Un
  tableau de bord qui n'affiche que des identifiants est inutilisable : on
  relance quelqu'un, pas un `cuid`.

`/resume` gagne le taux de réussite des paiements sur trente jours. Pris
isolément, un versement échoué ressemble à un abonné qui a changé d'avis ;
c'est leur proportion qui parle.

**`npm run bac-a-sable`** éprouve les adaptateurs contre les vrais bacs à sable
de Paystack et Flutterwave, à partir du paquet construit. Il ne tourne pas dans
`npm test` — la suite du dépôt tourne en une seconde sans réseau, et c'est ce
qui fait qu'on la lance — et il se saute proprement sans clés. Il refuse une
clé de production : ce script initie de vraies demandes de paiement.

Il vérifie notamment qu'une **référence en double est refusée**, ce sur quoi
repose tout le correctif de la 0.7.0 et qui n'était jusqu'ici qu'une
affirmation dans un commentaire.

### Corrigé

**Le schéma Prisma n'était pas dans le paquet.** Le README l'annonçait depuis
la 0.4.0 et `files` ne le contenait pas : un hôte qui installait Ndank au niveau
2 ne le trouvait nulle part. Il est désormais livré, et joignable par
`ndank/schema.prisma`.

**Les exemples du README importaient depuis `./src/`**, donc copiables
uniquement dans le dépôt lui-même.

### Ce que cette version ne fait toujours pas

Dit ici parce qu'on l'a demandé, et qu'un journal doit répondre :

**Un abonné ne peut pas voir tous les sites où il est abonné.** Chaque hôte a
sa propre base et sa propre table `abonne`, dont la clé est `(projetId,
reference)`. Il n'existe aucune identité d'abonné qui traverse deux hôtes — et
donc aucun moyen de relier « Awa chez l'un » et « Awa chez l'autre ». C'est
l'objet de la couche de projection, décidée et non encore écrite.

**Rien n'a jamais appelé un vrai fournisseur.** `npm run bac-a-sable` existe ;
il n'a pas encore tourné avec des clés.

---
## 0.7.0

Le chemin est complet : l'abonné reçoit une relance, ouvre un lien, paie, et
son échéance avance — sans que l'hôte écrive une requête ni une page.

### Ajouté

**Le lien de relance est signé et périssable** — `src/page/lien.ts`. Le README
montrait `/valider/ab-1` ; il avait tort, et c'était un défaut de
confidentialité. Un lien qui porte l'identifiant en clair est **énumérable** :
quiconque en reçoit un — un abonné, quelqu'un à qui il l'a transféré, un
opérateur qui voit passer le SMS — change un chiffre et lit la page d'un autre.
Il n'y a rien à deviner, il suffit de compter.

Deux contraintes que le SMS impose : l'alphabet est celui de base64url, dont
les soixante-quatre caractères sont tous dans l'alphabet GSM 03.38 — le lien ne
fait donc pas basculer la relance en UCS-2 ; et le sceau est tronqué à douze
octets, soit vingt-sept caractères rendus au nom de l'offre sur chaque relance.

**La page de validation** — `src/page/`. Trois routes, aucune ressource
extérieure, aucune ligne de JavaScript. Elle s'ouvre depuis un SMS, sur un
téléphone d'entrée de gamme, en 3G, et c'est le dernier écran avant qu'un
abonné ne perde son accès.

Ce qui a demandé le plus d'attention :

- **un abonnement à jour ne montre pas de bouton.** Le lien vient d'une
  relance ; s'il mène à un abonnement à jour, c'est presque toujours que
  l'abonné vient de payer et que la relance a croisé son règlement — ce dont le
  courriel l'avertissait. Lui présenter quand même un bouton, c'est lui faire
  payer deux fois, et Ndank ne rembourse pas : il n'a jamais touché l'argent ;
- **le constat vérifie que la référence est la sienne.** Sans ce garde-fou, il
  suffirait de changer `ref` dans l'URL pour faire constater le paiement de
  quelqu'un d'autre sur son propre abonnement ;
- **`Referrer-Policy: no-referrer`.** Le jeton est dans l'URL : sans cet
  en-tête, le navigateur l'enverrait au fournisseur dans `Referer` au moment de
  la redirection, et il finirait dans les journaux d'accès d'un tiers ;
- **303 et non 302** après le formulaire, pour qu'un rechargement ne demande
  pas un second paiement ;
- **la réponse du fournisseur ne s'affiche jamais.** Elle peut porter un
  identifiant de compte ou une partie de clé. Elle va au journal de l'hôte.

**Le gestionnaire de webhooks** — `src/webhook/`. Le code de réponse y est une
**instruction**, pas un compte rendu : `200` dit « n'y revenez pas », `500` dit
« réessayez », `401` dit « ce n'est pas vous ». Rendre 200 sur une panne perd
le paiement pour de bon ; rendre 500 sur un événement qu'on ignore fait rejouer
trois jours durant, puis fait désactiver le point de terminaison.

**L'API du tableau de bord** — `src/api/`. En lecture seule **par
construction** : le port `Tableau` n'a aucun verbe qui écrit, et le routeur
refuse tout ce qui n'est pas `GET`. Le détour par une API existe pour rendre
une manipulation depuis le tableau de bord impossible plutôt qu'interdite — une
application cliente est distribuée, son jeton est extractible, et tout ce
qu'elle peut faire, quiconque tient ce jeton peut le faire.

La contrainte qui donne sa forme à la couche : **on ne peut pas demander
« combien de suspendus »**. Il n'y a pas de colonne `etat` — l'état se déduit.
Une requête filtre donc sur des dates, et `bornesDe(etat, maintenant)` traduit.
Un test confronte la traduction à `etatDe`, état par état.

**`portsPrisma` rend `dossier` et `tableau`** en plus des trois ports du cœur.
Un hôte du niveau 2 n'écrit toujours aucune requête.

### Corrigé

**Deux abonnés ne peuvent plus partager la même référence de versement.**
`referenceDeVersement(echeance, versements)` rendait `2026-02-09#1` : elle ne
dépendait que de l'échéance. Sur de la facturation mensuelle les échéances se
concentrent, donc deux abonnés recevaient la même clé — et la référence est la
clé d'idempotence chez le fournisseur. Paystack refuse une référence déjà vue,
donc le second à payer ce jour-là était rejeté ; pire, `constater(reference)`
interroge le fournisseur **par** cette clé, et aurait rendu la transaction de
quelqu'un d'autre.

Second défaut de la même ligne : le `#` ne figure pas dans le jeu de caractères
qu'accepte une référence Paystack. La forme devient `20260209-1-ab-1`, et
`reconcilier` refuse désormais une référence fabriquée pour un autre
abonnement.

### Déplacé

**`echapper` vit dans `src/html.ts`**, avant que la page n'en fasse un second
exemplaire — celui qui oublie l'apostrophe.

---
## 0.6.0

Ndank sait envoyer. Un hôte au niveau 2 n'a plus rien à écrire : il pose ses
clés, nomme ses passerelles, et le passage quotidien part.

### Ajouté

**La rédaction** — `src/envoi/redaction.ts`. `Message` portait des faits ; il
manquait les phrases. Trois formes, une par canal, et trois règles qui les
tiennent :

- **le lien ne se coupe jamais.** Un SMS trop long coûte un segment de plus ;
  un lien tronqué ne mène nulle part, donc la relance la plus chère de
  l'échelle — celle qu'on n'envoie qu'au moment où l'accès va tomber — ne sert
  plus à rien. C'est le nom de l'offre qui cède : l'abonné sait à quoi il est
  abonné, il ne sait pas qu'on va lui couper l'accès. Même règle pour le titre
  d'une notification, où le suffixe « dernier rappel » survit ;
- **on mesure après le repli.** « œ » devient « oe » : mesurer avant
  sous-estimerait le coût, et le message tiendrait sur le papier en débordant
  sur la facture. La recherche passe par `segments()`, jamais par un compte de
  septets recopié ailleurs ;
- **on prévient que le message a pu croiser un paiement.** Le webhook d'un
  opérateur arrive quand il arrive ; le passage part à heure fixe. Sans cette
  phrase, l'abonné qui a réglé la veille au soir conclut qu'on ne l'a pas vu,
  et il repaie.

**Les transporteurs et l'envoi composé** — `src/envoi/port.ts`,
`src/envoi/compose.ts`. Un `Transporteur` ne fait que la moitié qui dépend du
fournisseur : il reçoit un contenu déjà rédigé et l'expédie. `envoiCompose`
recolle, et rend un `Envoi` que le cœur consomme sans rien savoir de tout cela.

Deux règles y décident de vraies coupures d'accès :

- **un canal sans passerelle n'est pas disponible.** Le moteur descend
  l'échelle du palier et s'arrête au premier canal qui part ; au dernier
  palier, il n'y a pas de suivant. Un « disponible » menteur ferait couper
  quelqu'un qu'on n'a jamais prévenu ;
- **aucune exception ne remonte jusqu'au moteur.** Il rattrape, mais au niveau
  de l'abonnement entier : une passerelle SMS en délai d'attente ferait de cet
  abonné un incident, et le push, gratuit et disponible, ne partirait pas
  parce que le SMS était lent.

**`envoiMuet()`** rédige tout et n'expédie rien — pour un premier passage à
blanc sur la base de production, où l'on découvre qu'un libellé d'offre fait
déborder le SMS avant que les abonnés ne le découvrent.

**Quatre passerelles livrées.** Resend et Brevo pour le courriel, Twilio pour
le SMS, Expo pour la notification. Chacune évite un piège précis : Brevo
n'authentifie pas par un Bearer mais par un en-tête `api-key` ; Twilio attend
un formulaire et non du JSON, et peut rendre `failed` dès la création ; Expo
cache ses refus dans un `200`, une entrée par appareil.

**`Remise.aRetirer`** remonte les jetons d'appareil que la passerelle déclare
morts. Sans eux, `joignable("push", …)` continue de rendre vrai : un abonné
dont le seul appareil est mort semble joignable, et le palier se consomme sur
un canal qui ne mène nulle part.

**Le registre des passerelles** — `src/envoi/registre.ts`. Même promesse que
celui des paiements, plus `verifierEnvoi()`, qui refuse de laisser démarrer une
application muette. Cette vérification-là compte plus que celle des paiements :
une clé de paiement absente se découvre au premier abonné qui clique ; une clé
d'envoi absente ne se découvre pas. Le passage tourne, l'erreur est rattrapée,
le bilan compte un `injoignable` de plus — et ce chiffre n'alerte personne un
mardi matin. La panne se voit au troisième jour, quand l'accès tombe pour
quelqu'un qui n'a rien reçu.

**Les fondations d'Orange SMS, Africa's Talking, FCM et Web Push.** Même règle
que `directs.ts` du côté des paiements : on n'écrit pas d'adresse d'API sur la
foi d'un souvenir. Il fallait y résister davantage ici — ces API-là sont plus
simples, donc plus faciles à deviner. Facile à deviner ne veut pas dire juste.

### Corrigé

**On ne salue plus l'abonné par le nom de son offre.** `messagePour` repliait
sur `ou.nom ?? abonnement.libelle` : le courriel disait « Bonjour Pass
Créateur ». `Coordonnees.nom` annonçait pourtant la bonne règle depuis le début
— « `null` quand on ne sait pas, on dira Bonjour » — mais `Message.destinataire`
était un `string`, donc le repli était le seul moyen de compiler. Le `null`
remonte maintenant jusqu'à la rédaction, qui sait le dire.

**Toutes les espaces d'Unicode se replient, et plus seulement quatre.** La
table de `gsm7` en listait quatre, rencontrées au fil de l'eau ; les six autres
disparaissaient du message **et** étaient comptées comme des pertes. Les mots se
recollaient, et la liste des pertes criait au loup à chaque relance — si bien
qu'une vraie perte n'aurait plus été vue. Une règle remplace la liste, parce
qu'une liste oublie.

**`enE164` ne retire plus le zéro de tête.** La première version le retirait,
par analogie avec la France. La Côte d'Ivoire est passée à dix chiffres en
2021 : ce zéro fait **partie** du numéro. Le retirer donnait `+225700000000`,
douze chiffres, un numéro qui n'existe pas — donc un SMS refusé, sur le marché
prioritaire, au dernier palier de l'échelle. Le Bénin a fait le même changement
en 2022 ; le Sénégal, le Mali, le Burkina et le Cameroun n'ont pas de zéro de
tête du tout. `retirerZeroDeTete` existe pour les plans qui en ont un, et il
faut le demander.

### Déplacé

**Le port `Http` vit à la racine**, dans `src/http.ts`. Il était né dans la
couche d'encaissement parce que les fournisseurs de paiement furent les
premiers à avoir besoin du réseau, mais un port HTTP n'a rien d'une notion
comptable. L'y laisser aurait obligé la couche des relances à importer celle
des paiements pour envoyer un courriel. `encaissement/port.ts` le réexporte :
le chemin d'import des hôtes ne change pas.

---
## 0.5.0

Le niveau 2 devient utilisable : les ports sont écrits contre le schéma. Un hôte
qui accepte Prisma et PostgreSQL n'a plus qu'à fournir `Envoi` — Ndank ne sait
pas envoyer ses courriels à sa place.

### Ajouté

**`portsPrisma(client, { projetId })`** rend `lecture`, `ecriture` et
`creances`. Deux tests font tourner le passage quotidien du niveau 1 contre ces
ports, sans qu'une ligne du cœur ne change.

**Une interface étroite du client Prisma.** Ndank ne dépend pas de
`@prisma/client` : il décrit la forme dont il a besoin, et le client généré la
satisfait. `dependencies` reste vide, et un hôte qui reste au niveau 1
n'installe rien. Les lignes lues sont typées au champ près ; les arguments
`where` et `data` restent ouverts, parce que les reproduire à la main
donnerait une fausse sécurité — ce sont les tests contre un faux client qui
vérifient les clauses envoyées.

### Corrigé dans le schéma

**Les abonnements résiliés sont désormais écartés du lot.** Le cas était
retors : `etatDe` rend `RESILIEE` avant même de regarder les dates, donc
`gesteDuJour` rend `RIEN` — pour toujours. Le moteur ne clôt jamais un résilié.
Laissés éligibles, ils seraient restés dans un lot plafonné aussi longtemps que
la base existe, exactement comme les clos. `resilieeLe` entre donc dans l'index
du passage quotidien, avant `echeance`.

**Un index sur `identifiantFournisseur` seul.** La déduplication interroge par
cette colonne, qui est la seconde de l'unicité `(fournisseur,
identifiantFournisseur)` — position qu'un index B-tree ne sait pas exploiter.
Sans lui, chaque webhook parcourait la table des versements, et Paystack en
rejoue pendant soixante-douze heures.

**Une clé d'idempotence sur le journal.** Le moteur redit `suspendre` chaque
jour de la fenêtre de reprise : trente appels pour un seul fait. `Evenement.cle`
et l'unicité `(abonnementId, type, cle)` n'en gardent qu'un. Le champ est
nullable, et PostgreSQL considère deux `NULL` comme distincts — les événements
qui doivent se répéter le peuvent.

---

## 0.4.0

Le niveau 2 commence : les tables toutes faites, pour qui accepte Prisma et
PostgreSQL. Elles n'implémentent rien d'autre que les mêmes ports — le cœur ne
change pas d'une ligne.

### Ajouté

**`prisma/schema.prisma`** — neuf modèles, cinq énumérés, validés par
`prisma validate`. `Projet`, `Offre`, `Abonne` et `Abonnement` portent le
métier ; `Relance`, `Invitation` et `Versement` portent les faits ;
`WebhookRecu` et `Evenement` portent la trace.

**`.env.example`** — les variables attendues, fournisseur par fournisseur, y
compris ceux qui ne sont pas encore branchés : un compte marchand met des
semaines à ouvrir, et les champs sont déjà connus.

**`npm run schema`** — la validation, branchée sur l'intégration continue.

### Ce que le schéma décide

**Il n'y a pas de colonne `etat`.** ACTIVE, A_RENOUVELER, SUSPENDUE et EXPIREE
se déduisent des dates. La base garde les faits — payé, relancé, résilié, clos —
pas les conclusions. C'est la même règle que dans le cœur, et c'est la première
chose que quelqu'un voudra changer.

**Aucune clé d'API en base.** Une base est sauvegardée, répliquée, restaurée sur
un poste de développement. Les identifiants viennent de l'environnement, et
`.env` rejoint `.gitignore`.

**Le prix est recopié dans l'abonnement.** Sinon augmenter un tarif changerait
rétroactivement ce que doivent les abonnés en cours, y compris sur un cycle déjà
à moitié payé.

**Deux contraintes d'unicité portent l'idempotence** plutôt que de l'espérer :
`(abonnementId, cle)` sur les relances, `(fournisseur, identifiantFournisseur)`
sur les versements — cette dernière empêchant un webhook rejoué soixante-douze
heures durant d'avancer trois fois la même échéance.

**`closLe` et son index** rendent applicable le contrat « ne pas rendre ce qui
est déjà clos » de `aRelancer`, sans quoi les morts occupent un lot plafonné.

L'argent est en `Int`, en unités mineures. Jamais `Float`, jamais `Decimal`.

### Ce qui n'est pas livré

Pas de migrations : elles entreraient en conflit avec l'historique de l'hôte. Le
schéma se copie et se migre chez lui.

Pas encore d'implémentation des ports `Lecture`, `Ecriture` et `Creances` contre
ces tables. C'est l'étape suivante, et c'est elle qui rendra le niveau 2
utilisable sans écrire une requête.

---

## 0.3.0

La couche SDK commence. Ndank sait désormais demander un paiement à un
fournisseur et constater qu'il a eu lieu — sans jamais toucher l'argent, qui va
du portefeuille de l'abonné au compte marchand de l'hôte.

Sept intégrations de paiement africaines lues et quatre documentations
d'opérateurs dépouillées avant d'écrire une ligne. Toutes décrivent la même
chorégraphie en cinq temps, et deux seulement nous appartiennent.

### Ajouté

**La couche d'encaissement.** Un port à deux verbes — `inviter` et `constater` —
plus `lireWebhook`, parce que Ndank vit côté serveur. `Http` est un port lui
aussi : aucun appel réseau n'est fait dans le module, ce qui permet d'éprouver
un flux complet sans compte marchand.

**Trois adaptateurs branchés.** Flutterwave (trois appels par invitation, avec
la vérification que la devise correspond au moyen de paiement), Paystack (un
seul appel, et un `200` avec `status: false` traité comme un refus), MTN MoMo
(jeton d'une heure mis en cache, UUID d'idempotence dérivé de la clé de cycle).

**Quatre fondations.** Orange, Wave, Moov et Djamo déclarent leurs champs de
configuration et lèvent un message qui nomme ce qu'il reste à obtenir. Aucune
adresse d'API n'est écrite sur la foi d'un paquet communautaire : l'illusion
d'une intégration se paie au premier vrai paiement.

**La vérification des signatures.** HMAC-SHA512 pour Paystack, HMAC-SHA256 pour
Flutterwave, sur le corps brut. L'ancien en-tête `verif-hash` reste accepté,
mais jamais en repli d'une signature moderne invalide. Les rappels MTN n'étant
pas signés, ils ne produisent qu'un état `INCONNU` qui force un constat
authentifié.

**Le registre.** `fournisseur(nom, identifiants)` refuse de construire un
adaptateur dont il manque un champ, et nomme le champ. `champsManquants()`
permet de valider toute la configuration au démarrage.

**Le paiement en plusieurs fois.** Deux politiques à égalité : `CREDIT`
n'enchaîne rien tant que le compte n'y est pas, `PRORATA` accorde du temps au
prorata du versement. Elles s'accordent toujours sur le double paiement.

**`cycleAvance`.** L'échéance peut avancer d'une durée libre, et `cycleSuivant`
n'en est plus qu'un cas particulier. Les deux partagent la même arithmétique,
exception comprise.

**La réconciliation.** Du paiement constaté au cycle avancé. Elle décide, elle
n'écrit pas : faire avancer une échéance et noter le versement qui l'a payée
doivent tomber ou réussir ensemble, et seul l'hôte peut ouvrir cette
transaction.

### Modifié

`cycleSuivant` délègue à `cycleAvance`. Comportement identique — les douze tests
existants passent sans modification.

La référence transmise au fournisseur porte désormais le numéro du versement
(`2026-02-09#1`). Conséquence directe du paiement en plusieurs fois : réutiliser
la clé du cycle aurait fait reconnaître le premier versement par le fournisseur,
et le second n'aurait jamais eu lieu.

`@types/node` en dépendance de développement, pour `crypto` et `Buffer`.
`dependencies` reste vide.

### Tests

87 → 179. Les ajouts couvrent les trois adaptateurs contre un faux transport,
la vérification des signatures y compris le repli refusé, la déduplication d'un
webhook rejoué dix fois, et l'absence de dérive du prorata.

Ce dernier point a fait refaire le module de règlement : la première version
arrondissait à chaque versement et accordait quarante-quatre jours au lieu de
quarante-cinq sur trente versements de cent francs. Le modèle est désormais
cumulé, et un test énonce la propriété qui l'empêche — seul le total compte,
jamais le découpage.

---

## 0.2.0

Les correctifs d'un audit complet du cœur. Le moteur métier était juste ;
l'extraction depuis Baobart, pas encore tout à fait. Trois défauts pouvaient
couper l'accès de quelqu'un sans que rien ne le dise.

**Chaque correctif est vérifié par mutation** : le défaut a été réintroduit et
un test est tombé. Un test vert ne prouve rien tant qu'il n'a pas mordu.

### Corrigé

**Un abonnement qui échoue n'emporte plus le lot.** La boucle de `passer`
n'avait aucun rattrapage : une exception d'un port arrêtait le passage entier,
et tous les abonnements suivants ne recevaient ni relance ni suspension. Comme
l'état se déduit des dates, ils recevaient le lendemain le palier le plus avancé
— pour certains, un SMS payant à la place du courriel gratuit de la veille.
Chaque abonnement est désormais rattrapé séparément et noté dans
`Passage.echecs`, avec sa cause.

**La coupure d'accès ne dépend plus de l'heure du passage.** `etatDe` comparait
un horodatage complet à une borne ramenée à minuit : une seconde après minuit
suffisait à basculer l'état, donc un cron lancé à 3 h coupait un jour civil plus
tôt qu'un cron lancé à minuit pile. Les comparaisons passent par `joursEntre`,
qui ramène ses deux bornes au jour civil UTC.

**`joursRestants` compte comme le reste du module.** Une division de
millisecondes rendait 7 à minuit et 6 à treize heures pour le même abonnement :
le nombre annoncé à l'abonné dépendait de l'heure du cron, et l'écran pouvait
contredire le message.

**L'antislash revient dans la table d'extension GSM-7.** Le jeu s'écrivait
`"^{}\[~]|€"` : dans une chaîne JavaScript, `\[` vaut `[`, donc l'antislash
n'échappait pas lui-même mais le crochet et manquait au jeu. Il disparaissait
des messages, et — plus grave pour un module qui existe pour mesurer un coût —
`segments()` comptait en UCS-2 un texte que l'opérateur aurait facturé en GSM-7.

**`relancesAnnoncees` n'annonce plus de confirmation.** L'entrée `CONFIRMATION`
était justifiée par une fonction restée dans Baobart. Le moteur ne pousse
aucune notification au renouvellement : l'annoncer faisait mentir l'écran, ce
que cette fonction existe précisément pour empêcher.

**Une faute de frappe sur un canal ne compile plus.** `PALIERS[].canaux` était
typé `string[]`, et le moteur blanchissait le tout par `canal as Canal` :
`"courriell"` passait `tsc --strict` sans un mot, puis la relance ne partait
pas. Les canaux sont typés `Canal`, le cast a disparu.

**`FENETRE_JOURS` dérive de `PREAVIS_JOURS`.** Le moteur refaisait le calcul au
lieu d'importer la constante, avec un repli différent (`?? 3` contre `?? 0`) —
soit exactement la recopie que `PREAVIS_JOURS` existe pour supprimer.

### Ajouté

**`finaliserRenouvellement(ports, abonnement, paiement, reglages?)`** enchaîne
le cycle après un paiement confirmé et appelle le port `renouveler`, jusqu'ici
déclaré et jamais utilisé : chaque hôte devait l'implémenter pour rien.

**`replierAvecPertes(texte)`** rend `{ texte, perdus }`. Le repli pouvait vider
un texte entier sans le dire — une écriture sans équivalent latin disparaît
intégralement, et un nom d'abonné effacé n'est pas un émoji effacé. `replier`
délègue à cette fonction et garde sa signature.

**`Passage.lotPlein`** dit qu'il restait probablement du travail. Sans lui, une
base plus grosse que `LOT` se vidait silencieusement par le mauvais bout.

**Intégration continue.** `npm run typecheck` et `npm test` tournent désormais
sur chaque poussée et chaque demande de fusion.

### Modifié

Trois signatures de port, sans conséquence pour un hôte existant :

- `Lecture.relancesEnvoyees(abonnementId, cycle)` reçoit la clé du cycle en
  cours, pour que l'hôte puisse ne rendre que ce qui la concerne. L'ignorer
  reste correct.
- `Ecriture.noterRelance` reçoit `readonly Canal[]` au lieu de `string[]`.
- `Passage` gagne `echecs` et `lotPlein`.

Le passage mène ses **lectures** par grappes bornées à huit, mais garde ses
**envois** strictement en série : une passerelle SMS limitée en débit
refuserait une rafale, et ce refus deviendrait une relance qui ne part pas.

`Lecture.aRelancer` gagne une exigence de contrat : **ne pas rendre ce qui est
déjà clos.** Le moteur ne peut pas le savoir, donc il redit `clore` tant qu'il
le voit ; sur une base qui vieillit, les morts finissent par occuper le lot —
qui est plafonné — et par évincer les vivants.

### Tests

65 → 87. Les ajouts couvrent ce que la suite ne regardait pas : l'heure
d'exécution du passage (toute la suite partait de minuit UTC, et `ajouterJours`
conserve minuit), l'échec d'un port, le lot plein, l'ordre des paliers, et
l'antislash.

Le test « traite plusieurs abonnements sans qu'un échec emporte les autres » a
été réécrit : il montait deux abonnements sains et vérifiait un compteur. Son
nom affirmait une résistance que rien n'éprouvait.

---

## 0.1.0

Première extraction du cœur depuis [Baobart](https://github.com/auceps-dev-team/Baobart).

Abonnements par mobile money, sans carte bancaire : deux horloges — l'échéance
et l'accès —, un état déduit des dates plutôt que stocké, un cycle qui s'enchaîne
sur l'échéance et non sur le paiement, et une échelle de relances qui monte en
coût. Plus le repli GSM-7 pour les hôtes qui branchent un SMS.
