"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  centimes,
  chancesNegociation,
  estModeRemboursement,
  estObjetPret,
  instantSignaturePossible,
  leviersPossibles,
  meilleureOffre,
  montantMaximalPreteur,
  noteAuMoins,
  noteMaxPreteur,
  reponsesPreteurs,
  verifierDemandeOffre,
  type LevierNegociation,
  type ModeRemboursement,
  type ObjetPret,
  type OptionsOffre,
  type Preteur,
  type ReglesOffres,
  type ReglesPret,
  type SituationEmprunteur,
} from "@kapital/engine";
import type { DemandeEnregistree } from "@kapital/server";
import { curseurMontant, dureesProposees } from "../../../../apps/web/lib/apercu-lot4";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { useMaintenant } from "../../../../apps/web/lib/useMaintenant";
import {
  BandeauEtape,
  Bouton,
  Carte,
  CLASSE_SAISIE,
  Champ,
  Curseur,
  EncadreNotion,
  Message,
  Options,
  Vide,
} from "../../../../noyau/interface/ui";
import { appelerAction } from "../../../../noyau/interface/partage/reponses";
import type { VerrouAffiche } from "../../../../noyau/interface/partage/verrou";
import { CarteOffre, CarteRefus, type NegociationAffichee } from "./CarteOffre";
import { dureeTexte, heureTexte, LIBELLE_OBJET_COURT, MODES_LIBELLES, OBJETS_LIBELLES, pourcent } from "./format";
import { PanneauSignature } from "./PanneauSignature";

// Banque, chantier C : la demande en trois questions (plus le mode), puis les réponses des cinq
// prêteurs côte à côte. Le moteur chiffre tout en direct dans le navigateur ; le serveur refait
// le même calcul pour déposer, négocier et signer.

type Brouillon = { objet: ObjetPret; montant: number; dureeMois: number; mode: ModeRemboursement };

const euros = (c: number) => `${formaterEuros(c)} €`;

function brouillonInitial(
  params: { get(cle: string): string | null } | null,
  demande: DemandeEnregistree | null,
  reglesPret: ReglesPret,
  situation: SituationEmprunteur,
  preteurs: readonly Preteur[],
  contexte: { readonly estrAnnuel: number; readonly reglesPret: ReglesPret; readonly regles: ReglesOffres },
): Brouillon {
  const objetUrl = params?.get("objet");
  if (estObjetPret(objetUrl)) {
    const r = reglesPret.parObjet[objetUrl];
    const montant = Number.parseInt(params?.get("montant") ?? "", 10);
    const duree = Number.parseInt(params?.get("duree") ?? "", 10);
    const mode = params?.get("mode");
    return {
      objet: objetUrl,
      montant: Number.isInteger(montant) && montant > 0 ? Math.min(montant, r.plafondMontant) : Math.min(r.plafondMontant, 1_000_000),
      dureeMois: Number.isInteger(duree) ? Math.min(Math.max(duree, r.dureeMinMois), r.dureeMaxMois) : r.dureeMinMois,
      mode: estModeRemboursement(mode) ? mode : "amortissable",
    };
  }
  if (demande) return { objet: demande.objet, montant: demande.montant, dureeMois: demande.dureeMois, mode: demande.mode };
  const objet: ObjetPret = "tresorerie";
  const dureeMois = reglesPret.parObjet[objet].dureeMaxMois;
  const maxi = Math.max(
    ...preteurs.map((p) => montantMaximalPreteur(situation, { objet, dureeMois, mode: "amortissable" }, p, contexte)),
    0,
  );
  const montant = maxi > 0 ? Math.max(Math.floor(maxi / 2 / 10_000) * 10_000, Math.min(maxi, 10_000)) : 500_000;
  return { objet, montant, dureeMois, mode: "amortissable" };
}

export function EspaceEmprunt({
  situation,
  estrAnnuel,
  preteurs,
  reglesPret,
  regles,
  demande,
  moisCourant,
  maintenantMs,
  verrou,
}: {
  situation: SituationEmprunteur;
  estrAnnuel: number;
  preteurs: readonly Preteur[];
  reglesPret: ReglesPret;
  regles: ReglesOffres;
  demande: DemandeEnregistree | null;
  moisCourant: number;
  maintenantMs: number;
  verrou: VerrouAffiche | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const maintenant = useMaintenant(maintenantMs);
  const [brouillon, setBrouillon] = useState<Brouillon>(() =>
    brouillonInitial(params, demande, reglesPret, situation, preteurs, { estrAnnuel, reglesPret, regles }),
  );
  const [choix, setChoix] = useState<Record<string, readonly string[]>>({});
  const [selection, setSelection] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<null | "depot" | "negociation" | "signature">(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [negosLocales, setNegosLocales] = useState<Record<string, NegociationAffichee>>({});

  const regleObjet = reglesPret.parObjet[brouillon.objet];
  const deposee =
    demande !== null &&
    demande.objet === brouillon.objet &&
    demande.montant === brouillon.montant &&
    demande.dureeMois === brouillon.dureeMois &&
    demande.mode === brouillon.mode;
  const verif = verifierDemandeOffre(brouillon, reglesPret);
  const contexte = useMemo(() => ({ estrAnnuel, reglesPret, regles }), [estrAnnuel, reglesPret, regles]);

  const negociations = useMemo<Record<string, NegociationAffichee>>(
    () => (deposee && demande ? { ...demande.negociations, ...negosLocales } : {}),
    [deposee, demande, negosLocales],
  );
  const reponses = useMemo(() => {
    if (!verif.ok) return [];
    const options: Record<string, OptionsOffre> = {};
    for (const p of preteurs) {
      const n = negociations[p.id];
      options[p.id] = {
        suretesChoisies: choix[p.id] ?? [],
        ...(n ? { negociation: { levier: n.levier, reussi: n.reussi } } : {}),
      };
    }
    return reponsesPreteurs(
      { ...brouillon, montant: centimes(brouillon.montant) },
      situation,
      preteurs,
      contexte,
      options,
    );
  }, [verif.ok, brouillon, situation, preteurs, contexte, choix, negociations]);

  const offres = reponses.flatMap((r) => (r.statut === "offre" ? [r] : []));
  const refus = reponses.flatMap((r) => (r.statut === "refus" ? [r] : []));
  const meilleure = meilleureOffre(reponses);
  const delaiMin = Math.min(...offres.map((r) => r.offre.delaiReponseHeures));
  const plusRapides = offres.filter((r) => r.offre.delaiReponseHeures === delaiMin);
  // Le plus gros prêt possible chez un prêteur qui accepte ta note (et ce mode de remboursement).
  const maxPossible = Math.max(
    ...preteurs
      .filter((p) => noteAuMoins(situation.note.lettre, noteMaxPreteur(p, brouillon.objet)))
      .filter((p) => brouillon.mode === "amortissable" || (p.in_fine && regles.inFineParObjet[brouillon.objet]))
      .map((p) => montantMaximalPreteur(situation, brouillon, p, contexte)),
    0,
  );
  const curseur = curseurMontant(regleObjet.plafondMontant);
  const offreChoisie = offres.find((r) => r.preteur.id === selection)?.offre ?? null;

  function changer(m: Partial<Brouillon>) {
    setBrouillon((b) => {
      const suivant = { ...b, ...m };
      if (m.objet && m.objet !== b.objet) {
        const r = reglesPret.parObjet[m.objet];
        suivant.dureeMois = Math.min(Math.max(b.dureeMois, r.dureeMinMois), r.dureeMaxMois);
        suivant.montant = Math.min(b.montant, r.plafondMontant);
      }
      return suivant;
    });
    setSelection(null);
    setErreur(null);
  }

  function choisirSurete(preteurId: string, type: string, accepte: boolean) {
    setChoix((c) => {
      const actuel = new Set(c[preteurId] ?? []);
      if (accepte) actuel.add(type);
      else actuel.delete(type);
      return { ...c, [preteurId]: [...actuel] };
    });
  }

  async function deposer() {
    setEnCours("depot");
    setErreur(null);
    setSucces(null);
    const r = await appelerAction("/api/actions/offres-pret", brouillon);
    setEnCours(null);
    if (!r.ok) return setErreur(r.message);
    setNegosLocales({});
    setSucces(
      `Demande déposée auprès des ${preteurs.length} prêteurs. Les fonds répondent tout de suite, les banques dans quelques heures.`,
    );
    router.refresh();
  }

  async function negocierAvec(preteurId: string, levier: LevierNegociation) {
    if (!demande) return;
    setEnCours("negociation");
    setErreur(null);
    const r = await appelerAction("/api/actions/negocier-offre", { demandeId: demande.id, preteurId, levier });
    setEnCours(null);
    if (!r.ok) return setErreur(r.message);
    setNegosLocales((n) => ({
      ...n,
      [preteurId]: { levier, reussi: r.data["reussi"] === true, message: String(r.data["message"] ?? "") },
    }));
    router.refresh();
  }

  async function signer() {
    if (!demande || !selection) return;
    setEnCours("signature");
    setErreur(null);
    const r = await appelerAction("/api/actions/signer-offre", {
      demandeId: demande.id,
      preteurId: selection,
      suretesChoisies: choix[selection] ?? [],
    });
    setEnCours(null);
    if (!r.ok) return setErreur(r.message);
    const taux = typeof r.data["tauxAnnuel"] === "number" ? pourcent(r.data["tauxAnnuel"]) : "";
    const recu = typeof r.data["montantRecu"] === "number" ? euros(r.data["montantRecu"]) : "";
    setSucces(`Prêt signé avec ${String(r.data["preteur"] ?? "le prêteur")}${taux ? ` à ${taux}` : ""} : ${recu} sont arrivés sur ton compte.`);
    setSelection(null);
    setChoix({});
    router.refresh();
  }

  const chancesDe = (p: Preteur, relation: { bonusNegociation: number }) =>
    ({
      taux: chancesNegociation(p, situation.note.lettre, relation, "taux", regles.negociation),
      suretes: chancesNegociation(p, situation.note.lettre, relation, "suretes", regles.negociation),
    }) as const;

  return (
    <div className="flex flex-col gap-5">
      {/* 1. La demande */}
      <Carte surTitre="Étape 1" titre="Ta demande">
        <div className="flex flex-col gap-4">
          {verrou && <BandeauEtape verrou={verrou} action="L'emprunt" />}
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="flex flex-col gap-2">
              <span className="text-[0.84rem] font-semibold">Pour financer quoi ?</span>
              <Options
                libelle="Objet du prêt"
                valeur={brouillon.objet}
                onChange={(objet) => changer({ objet })}
                options={OBJETS_LIBELLES.map((o) => ({ id: o.id, titre: o.titre, detail: o.aide }))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[0.84rem] font-semibold">Comment rembourser ?</span>
              <Options
                libelle="Mode de remboursement"
                valeur={brouillon.mode}
                onChange={(mode) => changer({ mode })}
                options={MODES_LIBELLES.map((m) => ({ id: m.id, titre: m.titre, detail: m.aide }))}
              />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Curseur
              libelle="Combien ?"
              valeur={brouillon.montant}
              min={curseur.min}
              max={curseur.max}
              pas={curseur.pas}
              onChange={(montant) => changer({ montant })}
              saisie="euros"
              bornesSaisie={{ min: 100, max: regleObjet.plafondMontant }}
              aide={
                maxPossible > 0
                  ? `Le plus gros prêt qu'un prêteur accepte aujourd'hui pour ${LIBELLE_OBJET_COURT[brouillon.objet]} : ${euros(maxPossible)}.`
                  : "Aujourd'hui, aucun prêteur n'a de marge pour toi sur cet objet : regarde leurs raisons plus bas."
              }
            />
            <Champ libelle="Sur combien de temps ?" aide={`De ${regleObjet.dureeMinMois} à ${regleObjet.dureeMaxMois} mois pour cet objet.`}>
              <select
                value={brouillon.dureeMois}
                onChange={(e) => changer({ dureeMois: Number(e.target.value) })}
                className={CLASSE_SAISIE}
              >
                {dureesProposees(regleObjet.dureeMinMois, regleObjet.dureeMaxMois).map((d) => (
                  <option key={d} value={d}>
                    {dureeTexte(d)}
                  </option>
                ))}
              </select>
            </Champ>
          </div>

          {!verif.ok && <Message ton="erreur">{verif.message}</Message>}

          {deposee ? (
            <Message ton="succes">
              Demande déposée {heureTexte(demande!.creeLeMs)}, valable jusqu&apos;à {heureTexte(demande!.expireLeMs)}. Tu
              peux négocier et signer ci-dessous ; changer un chiffre prépare une nouvelle demande.
            </Message>
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-surface-2 px-3 py-2.5">
              <p className="min-w-0 flex-1 text-[0.86rem]">
                {demande
                  ? "Tu as modifié ta demande : les offres ci-dessous sont des estimations. Dépose-la pour remplacer la précédente."
                  : "Les offres ci-dessous sont des estimations. Dépose ta demande pour lancer l'étude du dossier : les fonds répondent tout de suite, les banques en quelques heures."}
              </p>
              <Bouton
                variante="principal"
                onClick={deposer}
                disabled={!verif.ok || offres.length === 0 || enCours !== null || verrou !== null}
              >
                {enCours === "depot" ? "Envoi…" : `Déposer ma demande aux ${preteurs.length} prêteurs`}
              </Bouton>
            </div>
          )}
          {succes && <Message ton="succes">{succes}</Message>}
          {erreur && <Message ton="erreur">{erreur}</Message>}
        </div>
      </Carte>

      {/* 2. Les réponses */}
      {verif.ok && (
        <section aria-labelledby="titre-offres" className="flex flex-col gap-3">
          <div>
            <h2 id="titre-offres" className="text-[1.15rem] font-bold">
              Étape 2 · {offres.length} offre{offres.length > 1 ? "s" : ""}, {refus.length} refus
            </h2>
            <p className="text-[0.86rem] text-muted">
              Compare le coût total, pas seulement le taux. {meilleure ? `La moins chère au total : ${meilleure.preteurNom}.` : ""}
            </p>
          </div>
          {offres.length === 0 ? (
            <Vide>Aucun prêteur ne te fait d&apos;offre pour cette demande. Lis leurs raisons ci-dessous : souvent, un montant plus petit suffit.</Vide>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
              {offres.map(({ preteur, offre }) => (
                <CarteOffre
                  key={preteur.id}
                  offre={offre}
                  preteur={preteur}
                  meilleure={meilleure?.preteurId === preteur.id}
                  plusRapide={plusRapides.length < offres.length && plusRapides.some((r) => r.preteur.id === preteur.id)}
                  deposee={deposee}
                  possibleA={deposee ? instantSignaturePossible(demande!.creeLeMs, preteur) : null}
                  maintenant={maintenant}
                  negociation={negociations[preteur.id] ?? null}
                  leviers={leviersPossibles(offre, preteur)}
                  chances={chancesDe(preteur, offre.relation)}
                  choisies={choix[preteur.id] ?? []}
                  surChoix={(type, accepte) => choisirSurete(preteur.id, type, accepte)}
                  surNegocier={(levier) => negocierAvec(preteur.id, levier)}
                  negociationEnCours={enCours !== null}
                  surSigner={() => setSelection(preteur.id)}
                  selectionnee={selection === preteur.id}
                  verrouille={verrou !== null}
                />
              ))}
            </div>
          )}
          {refus.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
              {refus.map(({ preteur, refus: r }) => {
                const appliquer =
                  r.montantMaximal !== undefined && r.montantMaximal >= 100
                    ? () => changer({ montant: r.montantMaximal! })
                    : r.dureeMaxMois !== undefined && r.dureeMaxMois >= regleObjet.dureeMinMois
                      ? () => changer({ dureeMois: Math.max(...dureesProposees(regleObjet.dureeMinMois, regleObjet.dureeMaxMois).filter((d) => d <= r.dureeMaxMois!)) })
                      : r.code === "in_fine_non_propose"
                        ? () => changer({ mode: "amortissable" })
                        : undefined;
                return <CarteRefus key={preteur.id} refus={r} preteur={preteur} surAppliquer={appliquer} />;
              })}
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <EncadreNotion titre="TEG : le vrai prix du crédit">
              Le taux ne dit pas tout : les frais de dossier et les garanties se paient aussi. Le TEG (taux effectif
              global) les ajoute, en tenant compte de l&apos;argent que tu reçois vraiment. Deux offres au même taux
              peuvent avoir des TEG différents.
            </EncadreNotion>
            <EncadreNotion titre="Amortissable ou in fine ?">
              En amortissable, ta dette baisse chaque mois. En in fine, tu ne paies que les intérêts et tout le
              capital à la fin : utile si un gros encaissement est prévu, mais la dette reste entière jusqu&apos;au
              bout et coûte plus d&apos;intérêts.
            </EncadreNotion>
          </div>
        </section>
      )}

      {/* 3. La signature */}
      {offreChoisie && deposee && (
        <PanneauSignature
          offre={offreChoisie}
          tresorerie={situation.tresorerie}
          moisCourant={moisCourant}
          enCours={enCours === "signature"}
          surConfirmer={signer}
          surAnnuler={() => setSelection(null)}
        />
      )}
      {succes?.startsWith("Prêt signé") && (
        <p className="text-[0.86rem]">
          Suis ce prêt dans{" "}
          <Link href="/banque?onglet=dette" className="font-semibold text-accent underline">
            Ma dette
          </Link>
          .
        </p>
      )}
    </div>
  );
}
