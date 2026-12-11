import { chargerParametresV1 } from "@kapital/content";
import {
  centimes,
  coefficientsMarketingDepuisParametres,
  etapeEffective,
  estimationJauge,
  imageDepuisDonnees,
  oublierNotoriete,
  disponibiliteDepuisDonnees,
  joursDeStock,
  malusAttraitRupture,
  niveauStock,
  reglesDisponibiliteDepuisParametres,
  effetDePoints,
  avertissementVisible,
  coherence,
  MESSAGES_CAMPAGNE,
  PRIX_REFERENCE_PAR_GAMME_FALLBACK,
  realiteDepuisCatalogue,
  reglesCoherenceDepuisParametres,
  type MessageCampagne,
  rapportMarketing,
  type ProduitVendu,
  reglesImageDepuisParametres,
  reglesSuiviMarqueDepuisParametres,
  type DepenseMarketing,
  type EtapeEntreprise,
  affichagesAchetes,
  effacerNotorieteReseaux,
  reglesReseauxDepuisParametres,
  reglesAffichageDepuisParametres,
} from "@kapital/engine";
import { Carte, EncadreNotion, EnTete, FilRouge, Tableau, Vide } from "../../../noyau/interface/ui";
import { COMPTE_MARKETING, estActionMarketing } from "../../../apps/web/lib/marketing";
import { creerClientServeur } from "../../../apps/web/lib/supabase/server";
import { dateHeureLisible } from "../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../apps/web/lib/formatage";
import { ActionsMarketing } from "./ActionsMarketing";
import { ACTIONS } from "./actions";
import { SuiviMarque, type EcritureMarketing } from "./SuiviMarque";
import { ImageDeMarque } from "./ImageMarque";
import { Attractivite, type ProduitAttractivite } from "./Attractivite";
import { ScoreEsg } from "./ScoreEsg";
import { EffetVentes } from "./EffetVentes";
import { EtudeMarche } from "./EtudeMarche";
import { chargerScoreEsg } from "../serveur/esg";

/** Nombre de mois montrés dans la courbe de la marque. */
const MOIS_HISTORIQUE = 12;

type Marque = { notoriete: number; desirabilite: number; image?: unknown; notoriete_reseaux?: number | string | null };

// `alea` : migration 0042, rempli pour les influenceurs seulement.
type Action = { id: string; type: string; montant_centimes: number; instant: string; alea?: number | string | null };

function pourcent(x: number): string {
  return `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
}

export default async function PageMarketing() {
  const supabase = await creerClientServeur();

  const { data: entreprises } = await supabase.from("companies").select("id, tresorerie_centimes, etape, gamme").limit(1);
  const entreprise = entreprises?.[0];
  if (!entreprise) return null;

  const { data: monde } = await supabase.from("worlds").select("mois_courant").eq("etat", "actif").limit(1).maybeSingle();
  const moisCourant = Number((monde as { mois_courant?: number } | null)?.mois_courant ?? 0);

  const [{ data: brand }, { data: actions }, { data: ecritures }, { data: produitsEntreprise }, { data: produits }] = await Promise.all([
    // Toutes les colonnes : l'image (migration 0047) s'affiche dès que la migration est passée.
    supabase.from("brand_state").select("*").eq("company_id", entreprise.id).maybeSingle(),
    supabase
      .from("marketing_actions")
      // Toutes les colonnes : l'aléa (0042) s'affiche dès que la migration est passée.
      .select("*")
      .eq("company_id", entreprise.id)
      .order("instant", { ascending: false })
      .limit(10),
    // Dépenses marketing des 12 derniers mois de jeu, lues au grand livre (mois de jeu et type) :
    // elles servent à recalculer la courbe de la marque et les causes du mois.
    supabase
      .from("ledger_entries")
      .select("mois_jeu, libelle, montant_centimes")
      .eq("company_id", entreprise.id)
      .eq("compte", COMPTE_MARKETING)
      .eq("sens", "debit")
      .gte("mois_jeu", moisCourant - MOIS_HISTORIQUE + 1)
      .like("libelle", "Marketing : %"),
    supabase
      .from("company_products")
      .select("product_id, qualite_visee, prix_vente_directe_centimes, prix_revendeur_centimes")
      .eq("company_id", entreprise.id),
    supabase.from("products").select("id, nom"),
  ]);
  // Affichage urbain : une boutique ouverte permet d'afficher autour d'elle.
  const { data: boutiqueActive } = await supabase
    .from("points_de_vente")
    .select("id")
    .eq("company_id", entreprise.id)
    .eq("statut", "actif")
    .maybeSingle();
  const { data: stocks } = await supabase
    .from("product_stock")
    .select("product_id, quantite_pieces")
    .eq("company_id", entreprise.id);

  const params = chargerParametresV1();
  const scoreEsg = await chargerScoreEsg(supabase, entreprise.id, moisCourant, params);
  // Ticket « Cohérence » : l'avertissement avant de payer est montré pendant l'apprentissage, puis
  // seulement avec une étude de marché récente (qui donne aussi les jauges exactes).
  const reglesCoherence = reglesCoherenceDepuisParametres(params);
  const { data: derniereEtude } = await supabase
    .from("ledger_entries")
    .select("mois_jeu")
    .eq("company_id", entreprise.id)
    .eq("compte", "617")
    .eq("sens", "debit")
    .order("mois_jeu", { ascending: false })
    .limit(1)
    .maybeSingle();
  const moisEtude = (derniereEtude as { mois_jeu?: number } | null)?.mois_jeu ?? null;
  const etapeJoueur = etapeEffective((entreprise.etape ?? 0) as EtapeEntreprise, params);
  const apprentissage = etapeJoueur <= reglesCoherence.etapeApprentissage;
  const etudeRestante = moisEtude === null ? 0 : Math.max(0, moisEtude + reglesCoherence.dureeEtudeMois - moisCourant);
  const coherenceVisible = avertissementVisible(etapeJoueur, moisEtude, moisCourant, reglesCoherence);
  const coefficients = coefficientsMarketingDepuisParametres(params);
  const suiviBrut = reglesSuiviMarqueDepuisParametres(params);
  // Avec une étude de marché en cours, les jauges sont connues au point près.
  const suivi = etudeRestante > 0 ? { ...suiviBrut, largeurTranche: 1 } : suiviBrut;
  const marque = (brand ?? { notoriete: 0, desirabilite: 0 }) as Marque;
  const depenses: EcritureMarketing[] = [];
  for (const e of (ecritures ?? []) as { mois_jeu: number; libelle: string; montant_centimes: number }[]) {
    const type = String(e.libelle).slice("Marketing : ".length);
    if (!estActionMarketing(type)) continue;
    const depense: DepenseMarketing = { action: type, montant: centimes(Number(e.montant_centimes)) };
    depenses.push({ mois: Number(e.mois_jeu), depense });
  }
  const actionsTab = (actions ?? []) as Action[];
  // Le joueur ne voit ses jauges qu'à une tranche près : l'aperçu part du milieu de la tranche.
  const marqueEstimee = {
    notoriete: estimationJauge(marque.notoriete, suivi).milieu,
    desirabilite: estimationJauge(marque.desirabilite, suivi).milieu,
  };
  // Oubli progressif : ce que les jauges (telles que le joueur les connaît) perdront sans action.
  // La part gagnée sur les réseaux sociaux (migration 0050) s'efface plus vite que le reste.
  const reglesReseaux = reglesReseauxDepuisParametres(params);
  const reserveBrute = Number(marque.notoriete_reseaux ?? 0);
  const reserve = Math.max(0, Math.min(Number.isFinite(reserveBrute) ? reserveBrute : 0, marqueEstimee.notoriete));
  const perteNoto = Math.round(
    marqueEstimee.notoriete -
      (oublierNotoriete(marqueEstimee.notoriete - reserve, 1, coefficients) +
        effacerNotorieteReseaux(reserve, 1, reglesReseaux)),
  );
  // Réseaux sociaux : affichages déjà achetés ce mois-ci (saturation) et produits vendus en ligne.
  const dejaAffichages = depenses
    .filter((d) => d.mois === moisCourant && d.depense.action === "reseaux_sociaux")
    .reduce((s, d) => s + affichagesAchetes(d.depense.montant, moisCourant, reglesReseaux), 0);
  const produitsEnLigne = ((produitsEntreprise ?? []) as { prix_vente_directe_centimes: number }[]).filter(
    (p) => Number(p.prix_vente_directe_centimes) > 0,
  ).length;
  const perteDesi = Math.round(marqueEstimee.desirabilite * (1 - Math.exp(-coefficients.decroissanceDesirabilite)));
  const reglesImage = reglesImageDepuisParametres(params);
  const image = imageDepuisDonnees(marque.image);
  // Attractivité : chaque produit vendu en direct, avec les jauges et l'image que le joueur connaît
  // (milieu de la tranche), comparé à l'offre moyenne du marché.
  const imageEstimee = image
    ? {
        luxe: estimationJauge(image.luxe, suivi).milieu,
        tendance: estimationJauge(image.tendance, suivi).milieu,
        ethique: estimationJauge(image.ethique, suivi).milieu,
        prixBas: estimationJauge(image.prixBas, suivi).milieu,
      }
    : undefined;
  const nomsProduits = new Map(((produits ?? []) as { id: string; nom: string }[]).map((p) => [p.id, p.nom]));
  const vendus = ((produitsEntreprise ?? []) as { product_id: string; qualite_visee: number; prix_vente_directe_centimes: number }[]).filter(
    (p) => Number(p.prix_vente_directe_centimes) > 0,
  );
  const gamme = (entreprise.gamme ?? "entree") as "entree" | "milieu" | "haut";
  // Disponibilité : ruptures du dernier mois clos (migration 0048) et stock du moment.
  const reglesDispo = reglesDisponibiliteDepuisParametres(params);
  const dispo = disponibiliteDepuisDonnees((marque as { disponibilite?: unknown }).disponibilite);
  const stockDe = new Map(
    ((stocks ?? []) as { product_id: string; quantite_pieces: number }[]).map((s) => [s.product_id, Number(s.quantite_pieces)]),
  );
  const produitsAttractivite: ProduitAttractivite[] = vendus.map((p) => ({
    nom: nomsProduits.get(p.product_id) ?? p.product_id,
    offre: {
      gamme,
      qualite: Number(p.qualite_visee),
      prix: Number(p.prix_vente_directe_centimes),
      notoriete: marqueEstimee.notoriete,
      desirabilite: marqueEstimee.desirabilite,
      ...(imageEstimee ? { image: imageEstimee } : {}),
      presenceRevendeur: 0,
      nombreProduits: vendus.length,
      malusRupture: malusAttraitRupture(dispo, p.product_id, moisCourant, reglesDispo),
    },
    stock: (() => {
      const pieces = stockDe.get(p.product_id) ?? 0;
      const jours = joursDeStock(pieces, dispo?.produits[p.product_id]?.demandees, reglesDispo);
      return { pieces, jours, niveau: niveauStock(jours, pieces, reglesDispo) };
    })(),
  }));
  // Effet sur les ventes : la marque telle que le joueur la connaît (milieu des tranches).
  const produitsVendus: ProduitVendu[] = (
    (produitsEntreprise ?? []) as {
      product_id: string;
      qualite_visee: number;
      prix_vente_directe_centimes: number;
      prix_revendeur_centimes: number | null;
    }[]
  )
    .filter((p) => Number(p.prix_vente_directe_centimes) > 0 || Number(p.prix_revendeur_centimes ?? 0) > 0)
    .map((p) => ({
      produit: p.product_id,
      qualite: Number(p.qualite_visee),
      prixDirect: Number(p.prix_vente_directe_centimes),
      prixRevendeur: Number(p.prix_revendeur_centimes ?? 0),
    }));
  const marquePourVentes = { ...marqueEstimee, ...(imageEstimee ? { image: imageEstimee } : {}) };
  const plus10Notoriete = effetDePoints(gamme, produitsVendus, marquePourVentes, "notoriete", 10, moisCourant, params);
  const plus10Desirabilite = effetDePoints(gamme, produitsVendus, marquePourVentes, "desirabilite", 10, moisCourant, params);
  const depensesMoisDernier = depenses.filter((d) => d.mois === moisCourant - 1).map((d) => d.depense);
  const rapport =
    produitsVendus.length > 0
      ? rapportMarketing(gamme, produitsVendus, marquePourVentes, depensesMoisDernier, moisCourant, params, coefficients)
      : null;
  const realite = realiteDepuisCatalogue(
    vendus.map((p) => ({ qualite: Number(p.qualite_visee), prixDirect: Number(p.prix_vente_directe_centimes) })),
    PRIX_REFERENCE_PAR_GAMME_FALLBACK[gamme],
    scoreEsg?.total ?? null,
  );
  const coherenceParMessage = coherenceVisible
    ? (Object.fromEntries(MESSAGES_CAMPAGNE.map((m) => [m, coherence(m, realite, reglesCoherence)])) as Record<
        MessageCampagne,
        number
      >)
    : null;
  const promotionsRecentes = depenses.filter(
    (d) => d.depense.action === "promotion" && d.mois > moisCourant - suivi.fenetrePromotionsMois,
  ).length;
  const libelle = (t: string) => ACTIONS.find((a) => a.type === t)?.libelle ?? "Action";
  const etape = etapeEffective((entreprise.etape ?? 0) as EtapeEntreprise, params);
  const avecAlea = actionsTab.some((a) => a.alea !== null && a.alea !== undefined);
  const amplitude = (t: "influenceur_nano" | "influenceur_macro") => pourcent(coefficients.actions[t].amplitudeAlea);
  const tauxAgence = pourcent(coefficients.actions.agence_publicite.tauxHonoraires);

  return (
    <div className="flex flex-col gap-5">
      <EnTete surTitre="Marque" titre="Publicité">
        Ta marque a deux jauges. La notoriété fait venir des clients, la désirabilité leur fait accepter un prix plus
        élevé. Sans étude de marché, tu ne les connais qu&apos;à {suivi.largeurTranche} points près.
      </EnTete>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Carte titre="Ta marque aujourd'hui">
            <SuiviMarque
              marque={marque}
              moisCourant={moisCourant}
              depenses={depenses}
              nbMois={MOIS_HISTORIQUE}
              coefficients={coefficients}
              suivi={suivi}
              libelle={libelle}
            />
          </Carte>

          <Carte titre="L'image de ta marque">
            <ImageDeMarque image={image} regles={reglesImage} suivi={suivi} />
          </Carte>

          <Carte titre="Ton score ESG">
            <ScoreEsg score={scoreEsg} />
          </Carte>

          <Carte titre="Ce que ta marque rapporte">
            <EffetVentes
              plus10Notoriete={plus10Notoriete}
              plus10Desirabilite={plus10Desirabilite}
              rapport={rapport}
              aDesProduits={produitsVendus.length > 0}
            />
          </Carte>

          <Carte titre="Ce qui attire tes clients">
            <Attractivite produits={produitsAttractivite} params={params} />
          </Carte>

          <Carte titre="Choisis une action">
            <ActionsMarketing
              tresorerie={entreprise.tresorerie_centimes}
              marque={marqueEstimee}
              promotionsRecentes={promotionsRecentes}
              suivi={suivi}
              coefficients={coefficients}
              etape={etape}
              coherenceParMessage={coherenceParMessage}
              reglesCoherence={reglesCoherence}
              reseaux={{ regles: reglesReseaux, moisCourant, dejaAffichages, produitsEnLigne }}
              affichage={{ regles: reglesAffichageDepuisParametres(params), boutiqueOuverte: Boolean(boutiqueActive) }}
            />
          </Carte>

          <Carte titre="Étude de marché">
            <EtudeMarche
              cout={reglesCoherence.coutEtudeMarche}
              dureeMois={reglesCoherence.dureeEtudeMois}
              active={etudeRestante}
              apprentissage={apprentissage}
            />
          </Carte>

          <Carte titre="Dernières actions">
            {actionsTab.length === 0 ? (
              <Vide>Aucune action pour l&apos;instant. Une première publicité fait connaître ta marque.</Vide>
            ) : (
              <Tableau
                entetes={[
                  { texte: "Action" },
                  { texte: "Montant", droite: true },
                  ...(avecAlea ? [{ texte: "Résultat", droite: true }] : []),
                  { texte: "Date" },
                ]}
              >
                {actionsTab.map((a) => (
                  <tr key={a.id}>
                    <td>{libelle(a.type)}</td>
                    <td className="text-right tabular-nums">{formaterEuros(a.montant_centimes)} €</td>
                    {avecAlea && (
                      <td className="text-right tabular-nums text-muted">
                        {a.alea === null || a.alea === undefined
                          ? ""
                          : `×${Number(a.alea).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                      </td>
                    )}
                    <td className="text-muted">{dateHeureLisible(a.instant)}</td>
                  </tr>
                ))}
              </Tableau>
            )}
          </Carte>
        </div>

        <div className="flex flex-col gap-4">
          <EncadreNotion titre="La publicité est une charge">
            Elle réduit le résultat du mois où tu la paies, même si son effet dure plus longtemps. C&apos;est un pari : elle
            doit rapporter plus de marge qu&apos;elle ne coûte.
          </EncadreNotion>
          <EncadreNotion titre="Les rendements décroissants">
            Doubler le budget ne double pas l&apos;effet : chaque euro de plus rapporte un peu moins que le précédent.
            Plusieurs petites actions valent souvent mieux qu&apos;une grosse.
          </EncadreNotion>
          <EncadreNotion titre="Le risque : même prix, résultat incertain">
            Un influenceur, c&apos;est un pari. Tu paies sa publication d&apos;avance, mais son effet peut être plus faible
            ou plus fort que prévu : à ± {amplitude("influenceur_nano")} pour un petit compte, jusqu&apos;à ±{" "}
            {amplitude("influenceur_macro")} pour un gros. La charge, elle, est la même quel que soit le résultat.
          </EncadreNotion>
          <EncadreNotion titre="Payer un intermédiaire">
            Une agence garde des honoraires (environ {tauxAgence} du budget) mais connaît son métier : le reste de
            l&apos;argent travaille mieux. Toute la dépense va au compte 623, honoraires compris.
          </EncadreNotion>
          <EncadreNotion titre="Une marque s'entretient">
            Sans dépense, les jauges baissent chaque mois : la notoriété d&apos;environ {pourcent(coefficients.decroissanceNotoriete)}{" "}
            pour une petite marque (une marque très connue s&apos;oublie moins vite), la désirabilité d&apos;environ{" "}
            {pourcent(coefficients.decroissanceDesirabilite)}, et l&apos;image s&apos;efface aussi. Sans action, le mois
            prochain, ta notoriété perdra environ {perteNoto} point{perteNoto > 1 ? "s" : ""} et ta désirabilité environ{" "}
            {perteDesi} point{perteDesi > 1 ? "s" : ""}. Une promotion fait venir du monde mais abîme l&apos;image.
          </EncadreNotion>
          <EncadreNotion titre="Trop de soldes tue la marque">
            Au-delà de {suivi.seuilPromotions} promotions en {suivi.fenetrePromotionsMois} mois, ta marque passe pour une
            marque qui solde tout le temps : chaque promotion de plus coûte {suivi.malusDesirabilitePromotion} points de
            désirabilité en plus.
          </EncadreNotion>
          <FilRouge ecran="publicite" />
        </div>
      </div>
    </div>
  );
}
