/**
 * Ndank — le scénario que `epreuve-base.mjs` joue contre un vrai PostgreSQL.
 *
 * Il n'est pas lancé seul : `epreuve-base.mjs` le recopie dans un projet
 * jetable par version de Prisma, à côté d'un `client.mjs` qui fabrique le
 * client de cette version. Le même fichier tourne donc, octet pour octet, sous
 * Prisma 6 et sous Prisma 7 — et ce qu'il rend se compare.
 *
 * Il passe par les parcours de Ndank et non par les méthodes une à une : la
 * souscription, le passage quotidien, le paiement manuel en transaction, les
 * gestes du tableau de bord, le journal, les signaux. Ce sont eux qui
 * fabriquent les arguments qu'un hôte enverra vraiment.
 *
 * Chaque étape est rattrapée : une requête refusée par la base n'arrête pas les
 * suivantes, elle est notée avec le message de Prisma.
 */
import { fabriquer } from "./client.mjs";

import { passer } from "ndank";
import { ajouterJours, cleDeCycle } from "ndank/cycle";
import { souscrire } from "ndank/souscription";
import { marquerPaye, resilier, retablir, suspendre } from "ndank/intervention";
import { bornesDe } from "ndank/api/tableau";
import { portsPrisma } from "ndank/prisma";
import { journalPrisma } from "ndank/prisma/journal";
import { signauxPrisma } from "ndank/prisma/sante";

const prisma = fabriquer();
const resultats = [];

/** Une étape : sa valeur si elle passe, le message de la base sinon. */
async function etape(nom, travail) {
  try {
    const valeur = await travail();
    resultats.push({ nom, ok: true, valeur: valeur ?? null });
    return valeur;
  } catch (e) {
    const message = String(e?.message ?? e)
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-2)
      .join(" ⏎ ");
    resultats.push({ nom, ok: false, erreur: message.slice(0, 400) });
    return undefined;
  }
}

function attendu(lu, voulu, quoi) {
  if (JSON.stringify(lu) !== JSON.stringify(voulu)) {
    throw new Error(`${quoi} : attendu ${JSON.stringify(voulu)}, lu ${JSON.stringify(lu)}`);
  }
}

const DEPART = new Date("2026-01-10T00:00:00Z");
const iso = (d) => (d instanceof Date ? d.toISOString() : d);

// ── la base d'un projet ────────────────────────────────────────────────────

const projet = await prisma.projet.create({ data: { nom: "Épreuve" } });
await prisma.offre.create({
  data: {
    projetId: projet.id,
    libelle: "Pass Créateur",
    montant: 2000,
    devise: "XOF",
    cadence: "MENSUEL",
  },
});

const p = portsPrisma(prisma, { projetId: projet.id });

const grille = await etape("la grille lue en base", async () => {
  const g = await p.offres();
  attendu(g.length, 1, "offres");
  return g;
});

// ── la souscription ────────────────────────────────────────────────────────

const abonne = {
  reference: "usr-42",
  nom: "Awa",
  courriel: "awa@ndank.test",
  telephone: "+2250700000000",
  appareils: [],
};

const premiere = await etape("souscrire après un premier paiement", async () => {
  const s = await souscrire(p.souscriptions, { offre: grille[0], abonne, paiement: DEPART });
  attendu(s.cree, true, "cree");
  return s;
});
const id = premiere?.abonnement.id;
const cycle = premiere?.abonnement.cycle;

await etape("souscrire deux fois rend le même abonnement", async () => {
  const s = await souscrire(p.souscriptions, { offre: grille[0], abonne, paiement: DEPART });
  attendu(s.cree, false, "cree");
  attendu(s.abonnement.id, id, "id");
  return { cree: s.cree };
});

await etape("retrouver l'abonné par sa référence", async () => {
  const c = await p.souscriptions.abonneParReference("usr-42");
  attendu(c?.nom, "Awa", "nom");
  return c;
});

// ── le passage quotidien ───────────────────────────────────────────────────

const envoyes = [];
const ports = {
  lecture: p.lecture,
  ecriture: p.ecriture,
  envoi: {
    disponible: (canal, ou) => canal === "courriel" && ou.courriel !== null,
    async envoyer(canal, _ou, message) {
      envoyes.push({ canal, destinataire: message.destinataire });
      return true;
    },
  },
};
const redaction = {
  lien: (a) => `https://exemple.ci/v/${a.id}`,
  montant: (a) => `${a.montant} ${a.devise}`,
};
const bilan = (b) => ({
  vus: b.vus,
  relances: b.relances,
  suspendus: b.suspendus,
  clos: b.clos,
  injoignables: b.injoignables,
  echecs: b.echecs.map((e) => String(e?.cause?.message ?? e?.cause ?? e?.motif ?? JSON.stringify(e))),
});

await etape("le passage relance à J-7", async () => {
  const b = await passer(ports, redaction, ajouterJours(cycle.echeance, -7));
  attendu(b.relances, 1, "relances");
  attendu(b.echecs.length, 0, "échecs");
  return bilan(b);
});

await etape("le même passage, rejoué, ne relance pas deux fois", async () => {
  const b = await passer(ports, redaction, ajouterJours(cycle.echeance, -7));
  attendu(b.relances, 0, "relances");
  return bilan(b);
});

await etape("les relances notées pour ce cycle", async () =>
  p.lecture.relancesEnvoyees(id, cleDeCycle(cycle.echeance)),
);

await etape("le passage après la grâce suspend", async () => {
  const b = await passer(ports, redaction, ajouterJours(cycle.accesJusquA, 1));
  attendu(b.echecs.length, 0, "échecs");
  return bilan(b);
});

// ── le paiement manuel, dans une transaction ───────────────────────────────

const intervention = {
  dossier: p.dossier,
  interventions: p.interventions,
  creances: p.creances,
  ecriture: p.ecriture,
  // Refuser d'écrire hors transaction : c'est ce qui force le vrai
  // `$transaction` interactif de Prisma.
  exigerEnsemble: true,
};
const RECU = ajouterJours(cycle.accesJusquA, 2);
const paiement = { montant: 2000, piece: "RECU-001", recuLe: RECU, moyen: "especes", auteur: "epreuve" };

await etape("marquer payé, en transaction", async () => {
  const r = await marquerPaye(intervention, id, paiement, "CREDIT");
  return { faire: r.faire, jours: r.jours ?? null, motif: r.motif ?? null };
});

await etape("la même pièce, une seconde fois", async () => {
  const r = await marquerPaye(intervention, id, paiement, "CREDIT");
  return { faire: r.faire, motif: r.motif ?? null };
});

await etape("l'ardoise après paiement", async () => p.creances.etat(id));

// ── les gestes du tableau de bord ──────────────────────────────────────────

const GESTE = ajouterJours(RECU, 1);
await etape("suspendre à la main", async () => (await suspendre(intervention, id, { auteur: "epreuve" }, GESTE)).faire);
await etape("rétablir", async () => (await retablir(intervention, id, { auteur: "epreuve" }, ajouterJours(GESTE, 1))).faire);

// ── le tableau de bord ─────────────────────────────────────────────────────

const AVANT = new Date("2025-12-01T00:00:00Z");
const LOIN = new Date("2027-01-01T00:00:00Z");

await etape("compter les actifs", async () => p.tableau.compter(bornesDe("ACTIVE", ajouterJours(GESTE, 2))));
await etape("lister une page", async () => (await p.tableau.lister({}, { depuis: 0, combien: 10 })).length);
await etape("une ligne", async () => {
  const l = await p.tableau.ligne(id);
  attendu(l === null, false, "ligne introuvable");
  return "trouvée";
});
await etape("les versements d'un abonnement", async () => (await p.tableau.versements(id, { depuis: 0, combien: 10 })).length);
await etape("l'encaissé (groupBy)", async () => p.tableau.encaisse(AVANT, LOIN));
await etape("l'encaissé par fournisseur (groupBy)", async () => p.tableau.encaisseParFournisseur(AVANT, LOIN));
await etape("le récurrent (groupBy)", async () => p.tableau.recurrent(ajouterJours(GESTE, 2)));
await etape("compter les relances par canal", async () => p.tableau.compterRelances(AVANT, LOIN));
await etape("les statistiques d'un abonnement", async () => p.tableau.statistiques(id));
await etape("compter les versements par état (groupBy)", async () => p.tableau.compterVersements(AVANT));

await etape("résilier", async () => (await resilier(intervention, id, { auteur: "epreuve" }, ajouterJours(GESTE, 3))).faire);

// ── le battement ───────────────────────────────────────────────────────────

await etape("ouvrir, fermer et relire un passage", async () => {
  const trace = await p.battements.commencer(new Date("2026-03-01T03:00:00Z"));
  await p.battements.terminer(
    trace,
    { vus: 3, relances: 2, suspendus: 1, clos: 0, injoignables: 1, echecs: [], lotPlein: false },
    new Date("2026-03-01T03:00:05Z"),
  );
  const d = await p.battements.dernier();
  attendu(d?.id, trace, "dernier");
  return { relances: d.relances, injoignables: d.injoignables };
});

// ── le journal, puis les signaux qui le relisent ───────────────────────────

const DEBUT_JOURNAL = new Date(Date.now() - 60_000);
const erreursJournal = [];
const journal = journalPrisma(prisma, {
  projetId: projet.id,
  surErreur: (cause) => erreursJournal.push(String(cause?.message ?? cause)),
});

await etape("le journal écrit ses lots", async () => {
  journal.envoi({ canal: "sms", transporteur: "twilio", cle: "k-1", parti: false, reference: null, cause: new Error("refus") });
  journal.page({ quoi: "OUVERTE", abonnementId: id, fournisseur: null, reference: null });
  journal.webhook({
    quoi: "SIGNATURE",
    fournisseur: "wave",
    reference: "ref-1",
    abonnementId: null,
    corps: "{}",
    signatureValide: false,
  });
  await journal.vider();
  if (erreursJournal.length > 0) throw new Error(erreursJournal.join(" | "));
  return {
    evenements: await prisma.evenement.count({ where: { projetId: projet.id, type: { in: ["envoi.echoue", "page.OUVERTE", "webhook.SIGNATURE"] } } }),
    webhooksRecus: await prisma.webhookRecu.count(),
  };
});

const FIN = new Date(Date.now() + 60_000);
const signaux = signauxPrisma(prisma, p.battements, { projetId: projet.id });

await etape("signaux : les envois par canal", async () => signaux.envois(DEBUT_JOURNAL, FIN));
await etape("signaux : un envoi échoué en SMS est compté", async () => {
  const b = await signaux.envois(DEBUT_JOURNAL, FIN);
  const sms = b.find((x) => x.canal === "SMS");
  attendu(sms?.echoues ?? 0, 1, "échecs SMS");
  return sms;
});
await etape("signaux : paiements non comptés", async () => signaux.paiementsNonComptes(AVANT));
await etape("signaux : signatures refusées", async () => {
  const n = await signaux.signaturesRefusees(DEBUT_JOURNAL);
  attendu(n, 1, "signatures refusées");
  return n;
});
await etape("signaux : injoignables", async () => signaux.injoignables());

await prisma.$disconnect();

// Les dates en ISO, pour que deux versions se comparent au caractère près.
console.log("RESULTATS " + JSON.stringify(resultats, (_k, v) => iso(v)));
