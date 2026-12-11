"use client";

import {
  affichagesAchetes,
  avertissementCoherence,
  campagneAffichage,
  contactsParJour,
  effetAffichage,
  NOMS_RESEAUX_AFFICHAGE,
  RESEAUX_AFFICHAGE,
  verifierCampagneAffichage,
  type ReglesAffichage,
  type ReseauAffichage,
  effetReseaux,
  malusPromotionExcessive,
  porteeCampagne,
  MESSAGES_CAMPAGNE,
  multiplicateurCoherence,
  NOMS_MESSAGES,
  probaScandale,
  type CoefficientsMarketing,
  type MessageCampagne,
  type ReglesCoherence,
  type ReglesReseaux,
  type ReglesSuiviMarque,
} from "@kapital/engine";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  Bouton,
  Choix,
  Curseur,
  EcritureComptable,
  Jauge,
  Ligne,
  Message,
  Note,
  Refus,
  Succes,
  SurTitre,
} from "../../../noyau/interface/ui";
import {
  apercuMarketing,
  bornesQuantite,
  effetsMarketing,
  type EffetTuileMarketing,
  type TypeActionMarketing,
} from "../../../apps/web/lib/apercus";
import { formaterEuros } from "../../../apps/web/lib/formatage";
import { confirmationDepense } from "../../../apps/web/lib/marketing";
import { ACTIONS, FAMILLES } from "./actions";

type Marque = { notoriete: number; desirabilite: number };

function arrondi(x: number): string {
  return x.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

/** Valeur estimée : le joueur ne connaît ses jauges qu'à une tranche près. */
function environ(x: number): string {
  return `≈ ${Math.round(x)}`;
}

function signe(d: number): string {
  return `${d >= 0 ? "+" : "−"}${arrondi(Math.abs(d))}`;
}

function borner(x: number): number {
  return Math.max(0, Math.min(100, x));
}

/** Ce que la page sait des réseaux sociaux ce mois-ci (ticket « Réseaux sociaux »). */
export type ContexteReseaux = {
  readonly regles: ReglesReseaux;
  readonly moisCourant: number;
  /** Affichages déjà achetés ce mois-ci : la campagne suivante rapporte moins (saturation). */
  readonly dejaAffichages: number;
  /** Produits vendus en ligne : sans eux, les clics ne donnent aucun achat. */
  readonly produitsEnLigne: number;
};

/** Ce que la page sait de l'affichage urbain (ticket « Affichage urbain »). */
export type ContexteAffichage = {
  readonly regles: ReglesAffichage;
  /** Une boutique est ouverte : on peut afficher autour d'elle. */
  readonly boutiqueOuverte: boolean;
};

function facteur(x: number): string {
  return `×${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Ligne d'effet d'une tuile : écart moyen, ou fourchette pour un influenceur. */
function texteEffet(e: EffetTuileMarketing): string {
  if (e.fourchette) {
    const [nb, nh] = e.fourchette.notoriete;
    const [db, dh] = e.fourchette.desirabilite;
    return `notoriété ${signe(nb)} à ${signe(nh)} · désirabilité ${signe(db)} à ${signe(dh)}`;
  }
  return `notoriété ${signe(e.notoriete)} · désirabilité ${signe(e.desirabilite)}`;
}

/** Budget minimum d'une action, en euros entiers (au moins 1 €). */
function minimumEuros(c: CoefficientsMarketing, action: TypeActionMarketing): number {
  return Math.max(1, Math.ceil(c.actions[action].montantMinimum / 100));
}

export function ActionsMarketing({
  tresorerie,
  marque,
  coefficients,
  etape,
  promotionsRecentes,
  suivi,
  coherenceParMessage,
  reglesCoherence,
  reseaux,
  affichage,
}: {
  tresorerie: number;
  /** Jauges estimées (milieu de la tranche que le joueur connaît), pas les valeurs exactes. */
  marque: Marque;
  /** Promotions déjà faites sur la fenêtre de suivi (mois en cours compris). */
  promotionsRecentes: number;
  suivi: ReglesSuiviMarque;
  coefficients: CoefficientsMarketing;
  /** Étape effective de la société : l'affichage dans le métro en dépend. */
  etape: number;
  /**
   * Ticket « Cohérence » : accord de chaque message avec les produits (moteur), ou null quand le
   * joueur ne le sait pas (après l'apprentissage, sans étude de marché récente).
   */
  coherenceParMessage: Readonly<Record<MessageCampagne, number>> | null;
  reglesCoherence: ReglesCoherence;
  reseaux: ContexteReseaux;
  affichage: ContexteAffichage;
}) {
  const router = useRouter();
  const [action, setAction] = useState<TypeActionMarketing>("publicite");
  const [message, setMessage] = useState<MessageCampagne>("tendance");
  // Budget en euros (saisie directe au centime possible), du minimum de l'action à toute la trésorerie disponible.
  const bornes = bornesQuantite({ minimum: minimumEuros(coefficients, action), plafonds: [tresorerie / 100] });
  const [euros, setEuros] = useState<number>(() => {
    const b = bornesQuantite({ minimum: 1, plafonds: [tresorerie / 100] });
    return Math.min(b.max, Math.max(b.min, Math.floor(b.max / 10)));
  });
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  // Montant pour lequel le joueur a confirmé une grosse dépense (toute autre valeur redemande).
  const [confirmePour, setConfirmePour] = useState<number | null>(null);

  // La saisie directe permet les centimes (12,50 €) : on arrondit au centime entier.
  // Affichage urbain : le joueur choisit réseau, affiches, semaines ; le prix en découle.
  const premierReseau = RESEAUX_AFFICHAGE.find((x) => etape >= affichage.regles.reseaux[x].etapeMinimum) ?? "abribus";
  const [reseauAff, setReseauAff] = useState<ReseauAffichage>(premierReseau);
  const [affiches, setAffiches] = useState<number>(affichage.regles.reseaux[premierReseau].affichesMin);
  const [semaines, setSemaines] = useState<number>(1);
  const [reservee, setReservee] = useState<boolean>(true);
  const [autourBoutique, setAutourBoutique] = useState<boolean>(false);
  const choixAffichage = { reseau: reseauAff, affiches, semaines, reservee };
  const campagne = campagneAffichage(choixAffichage, affichage.regles);
  const regleAffichage = verifierCampagneAffichage(choixAffichage, etape, affichage.regles);
  const montantSaisi = Math.round(Math.min(Math.max(euros, bornes.min), bornes.max) * 100);
  const montantCentimes = action === "affichage_metro" ? campagne.prix : montantSaisi;
  function choisirReseau(x: ReseauAffichage) {
    setReseauAff(x);
    const rr = affichage.regles.reseaux[x];
    setAffiches((a) => Math.min(rr.affichesMax, Math.max(rr.affichesMin, a)));
  }
  // Réseaux sociaux : le budget achète des affichages au prix du mois, et les campagnes du mois
  // s'additionnent avant l'effet (mêmes règles du moteur que le serveur).
  const montantReseaux = Math.max(montantCentimes, coefficients.actions.reseaux_sociaux.montantMinimum);
  const portee = useMemo(
    () => porteeCampagne(montantReseaux, reseaux.moisCourant, reseaux.regles),
    [montantReseaux, reseaux],
  );
  const effetRs = useMemo(
    () =>
      effetReseaux(
        reseaux.dejaAffichages,
        affichagesAchetes(montantReseaux, reseaux.moisCourant, reseaux.regles),
        coefficients,
        reseaux.regles,
      ),
    [montantReseaux, reseaux, coefficients],
  );
  const effetAffTuile = effetAffichage(campagne.contacts, reseauAff, affichage.regles);
  const effetsBruts = useMemo(
    () => effetsMarketing({ montant: montantCentimes, marque, coefficients }),
    [montantCentimes, marque, coefficients],
  );
  const effets = useMemo(() => {
    const apres = { n: borner(marque.notoriete + effetRs.deltaNotoriete), d: borner(marque.desirabilite + effetRs.deltaDesirabilite) };
    return {
      ...effetsBruts,
      affichage_metro: {
        ...effetsBruts.affichage_metro,
        notoriete: borner(marque.notoriete + effetAffTuile.deltaNotoriete) - marque.notoriete,
        desirabilite: borner(marque.desirabilite + effetAffTuile.deltaDesirabilite) - marque.desirabilite,
        sousMinimum: undefined,
      },
      reseaux_sociaux: {
        ...effetsBruts.reseaux_sociaux,
        notoriete: apres.n - marque.notoriete,
        desirabilite: apres.d - marque.desirabilite,
      },
    };
  }, [effetsBruts, effetRs, marque, effetAffTuile]);
  const apercuBrut = useMemo(
    () => apercuMarketing({ action, montant: montantCentimes, tresorerie, marque, coefficients, etape }),
    [action, montantCentimes, tresorerie, marque, coefficients, etape],
  );
  const apercuRs = useMemo(() => {
    if (!apercuBrut.ok || action !== "reseaux_sociaux") return apercuBrut;
    const apres = {
      notoriete: borner(marque.notoriete + effetRs.deltaNotoriete),
      desirabilite: borner(marque.desirabilite + effetRs.deltaDesirabilite),
    };
    return { ...apercuBrut, apres, apresMin: apres, apresMax: apres, affichages: null };
  }, [apercuBrut, action, marque, effetRs]);
  const effetAff = effetAffichage(campagne.contacts, reseauAff, affichage.regles);
  const apercuAffiche =
    action === "affichage_metro" && apercuBrut.ok
      ? !regleAffichage.ok
        ? ({ ok: false as const, message: regleAffichage.message })
        : (() => {
            const apres = {
              notoriete: borner(marque.notoriete + effetAff.deltaNotoriete),
              desirabilite: borner(marque.desirabilite + effetAff.deltaDesirabilite),
            };
            return { ...apercuBrut, apres, apresMin: apres, apresMax: apres, affichages: null };
          })()
      : apercuRs;
  const apercu = apercuAffiche;
  const libelle = ACTIONS.find((a) => a.type === action)?.libelle ?? "";
  const avertissement = confirmationDepense(montantCentimes, tresorerie);
  const attendConfirmation = avertissement !== null && confirmePour !== montantCentimes;
  const incertain = apercu.ok && apercu.alea.min < apercu.alea.max;
  // Promotion de trop : le serveur retirera ces points de désirabilité en plus (même règle du moteur).
  const malus = action === "promotion" ? malusPromotionExcessive(promotionsRecentes, suivi) : 0;

  function choisir(type: TypeActionMarketing) {
    setAction(type);
    setErreur(null);
    setOk(null);
    // Le budget remonte au minimum de la nouvelle action s'il était en dessous.
    setEuros((e) => Math.max(e, minimumEuros(coefficients, type)));
  }

  async function lancer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setOk(null);
    if (!apercu.ok) {
      setErreur(apercu.message);
      return;
    }
    if (attendConfirmation) return;
    setEnCours(true);
    try {
      const reponse = await fetch("/api/actions/action-marketing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: action,
          montantCentimes,
          message,
          ...(action === "affichage_metro" ? { affichage: { ...choixAffichage, autourBoutique } } : {}),
        }),
      });
      const data = (await reponse.json().catch(() => ({}))) as {
        error?: string;
        alea?: number;
        notoriete?: number;
        desirabilite?: number;
        malusPromotion?: number;
        multiplicateur?: number;
      };
      if (!reponse.ok || data.error) {
        setErreur(data.error ?? `Action impossible (erreur ${reponse.status}).`);
        return;
      }
      let texte = `${libelle} : action lancée pour ${formaterEuros(montantCentimes)} €.`;
      if (incertain && typeof data.alea === "number") {
        const sens = data.alea >= 1 ? "mieux" : "moins bien";
        texte +=
          ` La publication a marché ${sens} que la moyenne (${facteur(data.alea)}) :` +
          ` notoriété ${signe(data.notoriete ?? 0)}, désirabilité ${signe(data.desirabilite ?? 0)}.`;
      }
      if (coherenceParMessage && typeof data.multiplicateur === "number" && data.multiplicateur < 0.95) {
        texte += ` Message peu crédible : effet ${facteur(data.multiplicateur)}.`;
      }
      if (typeof data.malusPromotion === "number" && data.malusPromotion > 0) {
        texte += ` Promotion de trop : désirabilité −${arrondi(data.malusPromotion)} en plus.`;
      }
      setOk(texte);
      setConfirmePour(null);
      router.refresh();
    } catch {
      setErreur("Impossible de joindre le serveur. Vérifie ta connexion et réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form onSubmit={lancer} className="flex flex-col gap-4">
      {FAMILLES.map((f) => (
        <section key={f.id} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <SurTitre>{f.titre}</SurTitre>
            <span className="text-[0.76rem] text-muted">{f.desc}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {ACTIONS.filter((a) => a.famille === f.id).map((a) => {
              const regles = coefficients.actions[a.type];
              const verrouillee = regles.etapeMinimum !== undefined && etape < regles.etapeMinimum;
              const effet = effets[a.type];
              const minimum = regles.montantMinimum > 1 ? `dès ${formaterEuros(regles.montantMinimum)} € · ` : "";
              return (
                <Choix
                  key={a.type}
                  actif={a.type === action}
                  onClick={() => choisir(a.type)}
                  desactive={verrouillee}
                  titre={a.libelle}
                  prix={
                    verrouillee
                      ? `se débloque à l'étape ${regles.etapeMinimum}`
                      : `${minimum}${texteEffet(effet)}${effet.sousMinimum ? " (au minimum)" : ""}`
                  }
                >
                  {a.desc}
                </Choix>
              );
            })}
          </div>
        </section>
      ))}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <SurTitre>Message de la campagne</SurTitre>
          <span className="text-[0.76rem] text-muted">Ce que ta campagne promet au public</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          {MESSAGES_CAMPAGNE.map((m) => {
            const c = coherenceParMessage?.[m];
            const prix =
              c === undefined
                ? "crédibilité inconnue"
                : probaScandale(c, reglesCoherence) > 0
                  ? "risque de scandale"
                  : `effet ${facteur(multiplicateurCoherence(c, reglesCoherence))}`;
            return <Choix key={m} actif={m === message} onClick={() => setMessage(m)} titre={NOMS_MESSAGES[m]} prix={prix} />;
          })}
        </div>
        {coherenceParMessage ? (
          (() => {
            const texte = avertissementCoherence(message, coherenceParMessage[message], reglesCoherence);
            return texte ? <Message ton="erreur">{texte}</Message> : null;
          })()
        ) : (
          <Note>
            Sans étude de marché récente, tu ne sais pas si le public croira ton message. Une promesse que tes produits ne
            tiennent pas n&apos;a presque pas d&apos;effet, et peut finir en scandale quelques mois plus tard.
          </Note>
        )}
      </section>

      {action === "affichage_metro" ? (
        <PanneauAffichage
          regles={affichage.regles}
          etape={etape}
          reseau={reseauAff}
          choisirReseau={choisirReseau}
          affiches={affiches}
          setAffiches={setAffiches}
          semaines={semaines}
          setSemaines={setSemaines}
          reservee={reservee}
          setReservee={setReservee}
          boutiqueOuverte={affichage.boutiqueOuverte}
          autourBoutique={autourBoutique}
          setAutourBoutique={setAutourBoutique}
          campagne={campagne}
        />
      ) : (
      <Curseur
        libelle="Budget"
        valeur={montantCentimes}
        min={bornes.min * 100}
        max={bornes.max * 100}
        pas={100}
        onChange={(c) => setEuros(c / 100)}
        saisie="euros"
        aide={`Trésorerie disponible : ${formaterEuros(tresorerie)} €. L'effet de chaque action au budget choisi s'affiche sur sa tuile.`}
      />
      )}

      {apercu.ok ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Jauge libelle="Notoriété aujourd'hui" valeur={marque.notoriete} max={100} texte={environ(marque.notoriete)} />
              <Jauge
                libelle={incertain ? "Après l'action (en moyenne)" : "Après l'action"}
                valeur={apercu.apres.notoriete}
                max={100}
                texte={environ(apercu.apres.notoriete)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Jauge libelle="Désirabilité aujourd'hui" valeur={marque.desirabilite} max={100} ton="or" texte={environ(marque.desirabilite)} />
              <Jauge
                libelle={incertain ? "Après l'action (en moyenne)" : "Après l'action"}
                valeur={apercu.apres.desirabilite}
                max={100}
                ton={apercu.apres.desirabilite - malus < marque.desirabilite ? "critique" : "or"}
                texte={environ(Math.max(0, apercu.apres.desirabilite - malus))}
              />
            </div>
          </div>
          <div>
            <Ligne libelle="Notoriété">
              {environ(marque.notoriete)} →{" "}
              {incertain
                ? `entre ${arrondi(apercu.apresMin.notoriete)} et ${arrondi(apercu.apresMax.notoriete)}`
                : environ(apercu.apres.notoriete)}
            </Ligne>
            <Ligne libelle="Désirabilité" ton={apercu.apres.desirabilite - malus < marque.desirabilite ? "critique" : undefined}>
              {environ(marque.desirabilite)} →{" "}
              {incertain
                ? `entre ${arrondi(apercu.apresMin.desirabilite)} et ${arrondi(apercu.apresMax.desirabilite)}`
                : environ(Math.max(0, apercu.apres.desirabilite - malus))}
            </Ligne>
            {malus > 0 && (
              <Ligne libelle="Promotion de trop" ton="critique">
                désirabilité −{arrondi(malus)} en plus ({promotionsRecentes} promotion
                {promotionsRecentes > 1 ? "s" : ""} déjà faite{promotionsRecentes > 1 ? "s" : ""} en{" "}
                {suivi.fenetrePromotionsMois} mois)
              </Ligne>
            )}
            {incertain && (
              <Ligne libelle="Effet incertain">
                de {facteur(apercu.alea.min)} à {facteur(apercu.alea.max)} l&apos;effet moyen
              </Ligne>
            )}
            {apercu.honoraires > 0 && (
              <>
                <Ligne libelle="Honoraires de l'agence">{formaterEuros(apercu.honoraires)} €</Ligne>
                <Ligne libelle="Budget qui travaille pour ta marque">
                  {formaterEuros(montantCentimes - apercu.honoraires)} €
                </Ligne>
              </>
            )}
            {apercu.affichages !== null && (
              <Ligne libelle="Affichages achetés">environ {apercu.affichages.toLocaleString("fr-FR")}</Ligne>
            )}
            {action === "reseaux_sociaux" && <PorteeReseaux portee={portee} reseaux={reseaux} />}
            <Ligne libelle="Sortie de trésorerie">tout de suite</Ligne>
            <Ligne libelle="Trésorerie après l'action">{formaterEuros(apercu.tresorerieApres)} €</Ligne>
          </div>
          <Note>
            Cette écriture est passée dès que tu lances l&apos;action
            {incertain ? ", quel que soit le résultat de la publication" : ""}
            {apercu.honoraires > 0 ? " ; les honoraires de l'agence sont compris dans la charge" : ""} :
          </Note>
          <EcritureComptable libelle={`Marketing : ${libelle.toLowerCase()}`} etiquette="aperçu" lignes={apercu.ecriture} />
        </div>
      ) : (
        <Refus>{apercu.message}</Refus>
      )}

      {erreur && <Refus>{erreur}</Refus>}
      {ok && <Succes>{ok}</Succes>}
      {apercu.ok && avertissement && (
        <Message ton="erreur">
          <p>{avertissement}</p>
          {attendConfirmation && (
            <div className="mt-2">
              <Bouton petit onClick={() => setConfirmePour(montantCentimes)}>
                Je confirme cette dépense
              </Bouton>
            </div>
          )}
        </Message>
      )}
      <div className="flex justify-end">
        <Bouton type="submit" variante="principal" disabled={enCours || !apercu.ok || attendConfirmation}>
          {enCours ? "Lancement…" : `Lancer : ${libelle.toLowerCase()}`}
        </Bouton>
      </div>
    </form>
  );
}

/** Ce que la campagne sur les réseaux achète, avant de payer. */
function PorteeReseaux({ portee, reseaux }: { portee: ReturnType<typeof porteeCampagne>; reseaux: ContexteReseaux }) {
  const saison =
    portee.coefSaison > 1.05
      ? `plus cher que d'habitude (${facteur(portee.coefSaison)}) : fin d'année, tout le monde fait de la pub`
      : portee.coefSaison < 0.95
        ? `moins cher que d'habitude (${facteur(portee.coefSaison)})`
        : "prix habituel";
  const achats = Math.round(portee.achats);
  return (
    <>
      <Ligne libelle="Prix pour 1 000 affichages ce mois-ci">
        {formaterEuros(portee.cpm)} €, {saison}
      </Ligne>
      <Ligne libelle="Affichages achetés">environ {portee.affichages.toLocaleString("fr-FR")}</Ligne>
      <Ligne libelle="Personnes touchées">
        environ {portee.personnes.toLocaleString("fr-FR")}, qui voient la pub {arrondi(portee.repetition)} fois en moyenne
      </Ligne>
      <Ligne libelle="Coût par personne touchée">
        {(portee.coutParPersonne / 100).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} €
      </Ligne>
      <Ligne libelle="Clics vers ta boutique en ligne">environ {portee.clics.toLocaleString("fr-FR")}</Ligne>
      <Ligne libelle="Achats en ligne attendus">
        {reseaux.produitsEnLigne === 0
          ? "aucun : tu ne vends encore rien en ligne"
          : `environ ${achats.toLocaleString("fr-FR")} ce mois-ci, s'il te reste du stock (moins si le mois est déjà bien avancé)`}
      </Ligne>
      {reseaux.dejaAffichages > 0 && (
        <Ligne libelle="Déjà ce mois-ci" ton="critique">
          {reseaux.dejaAffichages.toLocaleString("fr-FR")} affichages : le public sature, cette campagne rapporte moins que la première
        </Ligne>
      )}
      <Ligne libelle="Durée de l'effet">
        la notoriété gagnée sur les réseaux retombe vite : environ {Math.round(reseaux.regles.partNotorieteEphemere * 100)} % s&apos;efface
        en quelques semaines
      </Ligne>
    </>
  );
}

/** Choix d'une campagne d'affichage : réseau, affiches, semaines, réservation, boutique. */
function PanneauAffichage(p: {
  regles: ReglesAffichage;
  etape: number;
  reseau: ReseauAffichage;
  choisirReseau: (r: ReseauAffichage) => void;
  affiches: number;
  setAffiches: (n: number) => void;
  semaines: number;
  setSemaines: (n: number) => void;
  reservee: boolean;
  setReservee: (b: boolean) => void;
  boutiqueOuverte: boolean;
  autourBoutique: boolean;
  setAutourBoutique: (b: boolean) => void;
  campagne: ReturnType<typeof campagneAffichage>;
}) {
  const rr = p.regles.reseaux[p.reseau];
  const semainesPossibles = Array.from({ length: p.regles.semainesMax }, (_, i) => i + 1);
  return (
    <section className="flex flex-col gap-3">
      <SurTitre>Ta campagne d&apos;affichage</SurTitre>
      <div className="grid gap-2 sm:grid-cols-3">
        {RESEAUX_AFFICHAGE.map((x) => {
          const r = p.regles.reseaux[x];
          const verrou = p.etape < r.etapeMinimum;
          return (
            <Choix
              key={x}
              actif={x === p.reseau}
              onClick={() => p.choisirReseau(x)}
              desactive={verrou}
              titre={NOMS_RESEAUX_AFFICHAGE[x]}
              prix={
                verrou
                  ? `se débloque à l'étape ${r.etapeMinimum}`
                  : `${formaterEuros(r.prixAfficheSemaine)} € l'affiche par semaine`
              }
            >
              environ {r.contactsAfficheSemaine.toLocaleString("fr-FR")} passants par affiche et par semaine
            </Choix>
          );
        })}
      </div>
      <Curseur
        libelle="Nombre d'affiches"
        valeur={p.affiches}
        min={rr.affichesMin}
        max={rr.affichesMax}
        pas={1}
        onChange={(n) => p.setAffiches(Math.round(n))}
        saisie="nombre"
        unite="affiches"
      />
      <div className="flex flex-col gap-1">
        <span className="text-[0.85rem] font-semibold">Durée</span>
        <div className="grid grid-cols-4 gap-2">
          {semainesPossibles.map((n) => (
            <Choix key={n} actif={n === p.semaines} onClick={() => p.setSemaines(n)} titre={`${n} semaine${n > 1 ? "s" : ""}`} />
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Choix
          actif={p.reservee}
          onClick={() => p.setReservee(true)}
          titre="Réserver pour le mois prochain"
          prix="les meilleurs emplacements"
        >
          Tu paies maintenant, la campagne démarre au début du mois prochain.
        </Choix>
        <Choix
          actif={!p.reservee}
          onClick={() => p.setReservee(false)}
          titre="Tout de suite"
          prix={`${Math.round(p.regles.malusDerniereMinute * 100)} % de passants en moins`}
        >
          Il ne reste que les emplacements dont personne n&apos;a voulu.
        </Choix>
      </div>
      {p.boutiqueOuverte && (
        <Choix
          actif={p.autourBoutique}
          onClick={() => p.setAutourBoutique(!p.autourBoutique)}
          titre="Afficher autour de ma boutique"
          prix={`jusqu'à +${Math.round(p.regles.bonusBoutiquePlafond * 100)} % de passants dans ta boutique`}
        >
          Les affiches sont posées dans le quartier : plus de monde passe la porte pendant le mois de la campagne.
        </Choix>
      )}
      <div>
        <Ligne libelle="Prix de la campagne">{formaterEuros(p.campagne.prix)} €</Ligne>
        <Ligne libelle="Passants qui verront tes affiches">
          environ {p.campagne.contacts.toLocaleString("fr-FR")} (≈ {contactsParJour(p.campagne.contacts, p.semaines).toLocaleString("fr-FR")} par jour)
        </Ligne>
        <Ligne libelle="Coût pour 1 000 passants">
          {(p.campagne.coutPourMilleContacts / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €
        </Ligne>
        <Ligne libelle="Quand l'effet arrive">{p.reservee ? "au début du mois prochain" : "tout de suite"}</Ligne>
      </div>
    </section>
  );
}
