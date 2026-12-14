"use client";

import type { Parametres } from "@kapital/content";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { BandeauEtape, Bouton, EcritureComptable, Puce } from "../../../../noyau/interface/ui";
import { Choix, Curseur, Ligne, Note, Options, Refus, Resultat, Succes, Tableau, Verrou, Vide } from "../../../../noyau/interface/ui";
import type { VerrouAffiche } from "../../../../noyau/interface/partage/verrou";
import { comparerOptions, type OptionProduction } from "./comparateur";
import {
  centimes,
  fraisApproche,
  idMatiere,
  piecesPermisesParLaMatiere,
  quantiteMaxPayable,
  type ModeTransport,
  type RegimeDouane,
} from "@kapital/engine";
import { apercuAtelier, apercuFaconnier, bornesQuantite, texteDelai, texteLivraison } from "../../../../apps/web/lib/apercus";
import { heureLisible, versQuand } from "../../../../apps/web/lib/cadre";
import { useMaintenant } from "../../../../apps/web/lib/useMaintenant";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { lireErreur, MESSAGE_RESEAU, type MessageErreur } from "./erreurs";

const ID_GROSSISTE_LOCAL = "gros_local";

export type ProduitGrossiste = {
  id: string;
  nom: string;
  /** Estimation serveur du prix de la pièce (null si non calculable) : le prix définitif est confirmé à la commande. */
  prixEstimeCentimes: number | null;
};

export type ProduitCatalogue = {
  id: string;
  nom: string;
  prixVenteTtc: number;
  stock: number;
  /** Nomenclature et stock de la matière du produit (fabrication en atelier), ou null. */
  fabrication: {
    consommationParPiece: number;
    fournituresParPiece: number;
    nomMatiere: string;
    stock: { quantite: number; valeurTotale: number } | null;
  } | null;
  /** Coût estimé de la matière et des fournitures d'une pièce (comparateur), ou null. */
  coutMatiereEstime: number | null;
};

type Mode = "faire_produire" | "fabriquer";

type ResultatGrossiste = { quantite: number; prixParPieceCentimes: number; totalCentimes: number; livraisonPrevue: string };

type Faconnier = {
  id: string;
  nom: string;
  pays: string;
  /** Délai de fabrication et livraison en heures réelles (faconniers.delai_heures). */
  delai_heures: number;
  minimum_commande: number;
  /** Fiabilité de 0 à 1 (faconniers.fiabilite). */
  fiabilite?: number | null;
  /** Vrai si le producteur livre la pièce finie, matière comprise. */
  fournit_matiere?: boolean | null;
  norme?: boolean | null;
  mode_transport?: string | null;
  regime_douane?: string | null;
  qualite?: string | null;
};

type LigneCatalogueFac = {
  faconnier_id: string;
  product_id: string;
  prix_par_piece_centimes: number;
  /** Minimum propre à ce produit chez ce producteur (sinon celui du producteur). */
  minimum_commande?: number | null;
};

function BlocErreur({ erreur }: { erreur: MessageErreur }) {
  return <Refus details={erreur.conditions}>{erreur.texte}</Refus>;
}

export function LouerAtelierBouton() {
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<MessageErreur | null>(null);

  async function louer() {
    setErreur(null);
    setEnCours(true);
    try {
      const reponse = await fetch("/api/actions/louer-atelier", { method: "POST" });
      if (!reponse.ok) {
        setErreur(await lireErreur(reponse));
        return;
      }
      router.refresh();
    } catch {
      setErreur({ texte: MESSAGE_RESEAU, conditions: [] });
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Bouton petit onClick={louer} disabled={enCours}>
        {enCours ? "Location…" : "Louer un petit atelier"}
      </Bouton>
      {erreur && <BlocErreur erreur={erreur} />}
    </div>
  );
}

export function FormulaireProduction({
  aUnAtelier,
  verrouAtelier,
  faconniers,
  catalogueFaconnier,
  produits,
  produitsGrossiste,
  delaiGrossisteMinutes,
  tresorerie,
  params,
  maintenantMs,
}: {
  aUnAtelier: boolean;
  /** Verrou d'étape sur la location d'un atelier (null si permise). */
  verrouAtelier: VerrouAffiche | null;
  faconniers: readonly Faconnier[];
  catalogueFaconnier: readonly LigneCatalogueFac[];
  /** Produits du catalogue du joueur. */
  produits: readonly ProduitCatalogue[];
  produitsGrossiste: readonly ProduitGrossiste[];
  delaiGrossisteMinutes: number;
  /** Trésorerie du joueur : sert à borner le curseur de quantité. */
  tresorerie: number;
  params: Parametres;
  /** Instant du rendu serveur (ms) : point de départ de l'heure de livraison affichée. */
  maintenantMs: number;
}) {
  const router = useRouter();
  const maintenant = useMaintenant(maintenantMs);
  const tauxChute = params["taux_chute_matiere_defaut"]?.valeur ?? 0;
  // « Réapprovisionner » (écran Stock) arrive ici avec ?produit=… : ce produit est présélectionné.
  const produitDemande = useSearchParams().get("produit");
  const [productId, setProductId] = useState<string>(
    produits.find((p) => p.id === produitDemande)?.id ?? produits[0]?.id ?? "",
  );
  const premierFaconnier = faconniers.find((f) => f.id !== ID_GROSSISTE_LOCAL)?.id ?? faconniers[0]?.id ?? "";
  const [mode, setMode] = useState<Mode>(aUnAtelier ? "fabriquer" : "faire_produire");
  const [lieu, setLieu] = useState<string>(aUnAtelier ? "atelier" : premierFaconnier);
  function choisirMode(m: Mode) {
    setMode(m);
    setErreur(null);
    setConfirmation(null);
    if (m === "fabriquer") setLieu("atelier");
    else if (lieu === "atelier") setLieu(premierFaconnier);
  }
  function choisirSource(id: string) {
    choisirMode(id === "atelier" ? "fabriquer" : "faire_produire");
    if (id !== "atelier") setLieu(id);
  }
  const [quantiteN, setQuantiteN] = useState<number>(faconniers[0]?.minimum_commande ?? 1);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<MessageErreur | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const produit = produits.find((p) => p.id === productId);
  const grossiste = lieu === ID_GROSSISTE_LOCAL;
  const faconnier = faconniers.find((f) => f.id === lieu);

  /** Prix par pièce chez un façonnier pour le produit choisi (estimation pour le grossiste). */
  function prixChez(idLieu: string): number | null {
    if (idLieu === ID_GROSSISTE_LOCAL) return produitsGrossiste.find((p) => p.id === productId)?.prixEstimeCentimes ?? null;
    return (
      catalogueFaconnier.find((l) => l.faconnier_id === idLieu && l.product_id === productId)?.prix_par_piece_centimes ?? null
    );
  }
  /** Minimum de commande d'un producteur pour le produit choisi. */
  function minimumChez(f: Faconnier): number {
    if (f.id === ID_GROSSISTE_LOCAL) return 1;
    const ligne = catalogueFaconnier.find((l) => l.faconnier_id === f.id && l.product_id === productId);
    return ligne?.minimum_commande ?? f.minimum_commande;
  }
  /** Transport + droits de douane par pièce chez un producteur (coût « rendu chez toi »). */
  function fraisParPiece(f: Faconnier, prixPiece: number): number {
    if (f.id === ID_GROSSISTE_LOCAL) return 0;
    const r = fraisApproche({
      quantite: 1,
      prixParPiece: centimes(prixPiece),
      modeTransport: (f.mode_transport ?? "camion") as ModeTransport,
      regimeDouane: (f.regime_douane ?? "ue") as RegimeDouane,
      params,
    });
    return r.total;
  }
  /** « + 0,15 € de transport, 12 % de douane » : ce que coûte l'arrivée de la commande. */
  function libelleFrais(f: Faconnier, prixPiece: number | null): string {
    if (prixPiece === null || f.id === ID_GROSSISTE_LOCAL) return "";
    const r = fraisApproche({
      quantite: 1,
      prixParPiece: centimes(prixPiece),
      modeTransport: (f.mode_transport ?? "camion") as ModeTransport,
      regimeDouane: (f.regime_douane ?? "ue") as RegimeDouane,
      params,
    });
    const douane = f.regime_douane === "standard" ? " + douane" : f.regime_douane === "accord" ? " · douane 0 % (accord UE)" : "";
    return ` · rendu chez toi ${formaterEuros(prixPiece + r.total)} €${r.transport > 0 ? ` (transport ${formaterEuros(r.transport)} €${douane})` : ""}`;
  }
  /** Infobulle « Pourquoi 0 % ? » : explique le régime douanier du producteur. */
  function pourquoiDouane(f: Faconnier): string {
    if (f.regime_douane === "accord")
      return "Pourquoi 0 % de douane ? Accord commercial avec l'Union européenne : préférences pour le Bangladesh et le Pakistan, union douanière avec la Turquie. La TVA à l'import (20 %) est récupérable, donc sans coût.";
    if (f.regime_douane === "standard")
      return "Droits de douane de l'Union européenne sur les vêtements (environ 12 %), ajoutés au coût de la pièce. La TVA à l'import (20 %) est récupérable.";
    return "Marché unique européen : ni douane ni TVA à l'import.";
  }
  const prix = lieu === "atelier" ? null : prixChez(lieu);
  const minimum = lieu === "atelier" || grossiste ? 1 : faconnier ? minimumChez(faconnier) : 1;
  // Plafond tiré des données : ta matière en stock (atelier) ou ce que ta trésorerie peut payer.
  const plafonds =
      lieu === "atelier"
        ? [
            produit?.fabrication?.stock
              ? piecesPermisesParLaMatiere(
                  produit.fabrication.stock.quantite,
                  {
                    matiere: idMatiere("apercu"),
                    consommationParPiece: produit.fabrication.consommationParPiece,
                    fournituresParPiece: centimes(produit.fabrication.fournituresParPiece),
                    tempsStandardMinutes: 0,
                  },
                  tauxChute,
                )
              : 0,
          ]
        : prix && prix > 0
          ? [quantiteMaxPayable(tresorerie, prix)]
          : [];
  const bornes = bornesQuantite({ minimum, plafonds });
  // Plafond réel (avant de forcer le curseur au minimum) : 0 si rien n'est possible.
  const plafondReel = plafonds.length > 0 ? Math.floor(Math.min(...plafonds)) : Number.POSITIVE_INFINITY;
  const rienPossible = plafondReel < bornes.min;
  const quantiteBornee = Math.min(Math.max(quantiteN, bornes.min), bornes.max);

  const apercu = useMemo(() => {
    if (!produit) return null;
    if (lieu === "atelier")
      return {
        mode: "atelier" as const,
        r: apercuAtelier({
          quantite: quantiteBornee,
          fiche: produit.fabrication,
          stockMatiere: produit.fabrication?.stock ?? null,
          tauxChute,
        }),
      };
    if (!faconnier) return null;
    if (prix === null) {
      return {
        mode: "faconnier" as const,
        r: { ok: false as const, message: `${faconnier.nom} ne fabrique pas ce produit.` },
      };
    }
    return {
      mode: "faconnier" as const,
      r: apercuFaconnier({
        faconnier: {
          id: faconnier.id,
          nom: faconnier.nom,
          pays: faconnier.pays,
          // Le grossiste livre en grossiste_delai_minutes (paramètre) ; sa ligne en base vaut 0.
          delaiHeures: grossiste ? delaiGrossisteMinutes / 60 : Number(faconnier.delai_heures),
          // Le grossiste n'impose pas de minimum (route commander-grossiste).
          minimumCommande: grossiste ? 1 : minimumChez(faconnier),
        },
        produit: produit.id,
        prixParPiece: prix,
        quantite: quantiteBornee,
        instantCommandeMs: maintenant,
        prixVenteTtc: produit.prixVenteTtc,
        params,
        // Le façonnier travaille avec ta matière ; le grossiste fournit tout.
        matiere:
          grossiste || faconnier.fournit_matiere || !produit.fabrication
            ? null
            : {
                consommationParPiece: produit.fabrication.consommationParPiece,
                fournituresParPiece: produit.fabrication.fournituresParPiece,
                stock: produit.fabrication.stock,
              },
      }),
    };
  }, [produit, lieu, faconnier, prix, grossiste, quantiteBornee, tauxChute, params, maintenant, delaiGrossisteMinutes]);

  // Comparateur : toutes les sources côte à côte pour la quantité choisie.
  const comparaison = useMemo(() => {
    if (!produit) return [];
    const coutMatiere = produit.coutMatiereEstime;
    const options: OptionProduction[] = [
      {
        id: "atelier",
        nom: "Ton atelier",
        type: "atelier",
        coutParPiece: aUnAtelier ? coutMatiere : null,
        minimum: 1,
        delaiHeures: null,
        fiabilite: null,
        disponible: aUnAtelier,
        raison: "Il te faut un atelier.",
      },
      ...faconniers.map((f): OptionProduction => {
        const estGrossiste = f.id === ID_GROSSISTE_LOCAL;
        const facon = prixChez(f.id);
        return {
          id: f.id,
          nom: estGrossiste ? "Grossiste (express)" : f.nom,
          type: estGrossiste ? "grossiste" : "faconnier",
          pays: f.pays,
          // Le grossiste fournit tout ; le façonnier travaille avec ta matière.
          coutParPiece:
            facon === null
              ? null
              : (estGrossiste || f.fournit_matiere ? facon : facon + (coutMatiere ?? 0)) + fraisParPiece(f, facon),
          minimum: minimumChez(f),
          delaiHeures: estGrossiste ? delaiGrossisteMinutes / 60 : Number(f.delai_heures),
          fiabilite: f.fiabilite == null ? null : Number(f.fiabilite),
          disponible: true,
        };
      }),
    ];
    return comparerOptions(options, quantiteBornee);
    // prixChez dépend de productId et des catalogues, déjà listés.
  }, [produit, aUnAtelier, faconniers, catalogueFaconnier, produitsGrossiste, delaiGrossisteMinutes, quantiteBornee, productId]);

  async function lancer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setConfirmation(null);
    if (!produit || !apercu) {
      setErreur({ texte: "Choisis un produit et un lieu de fabrication.", conditions: [] });
      return;
    }
    if (!apercu.r.ok) {
      setErreur({ texte: apercu.r.message, conditions: [] });
      return;
    }
    setEnCours(true);
    try {
      const reponse = grossiste
        ? await fetch("/api/actions/commander-grossiste", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ productId: produit.id, quantite: quantiteBornee }),
          })
        : await fetch("/api/actions/lancer-production", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              productId: produit.id,
              quantite: quantiteBornee,
              lieuType: lieu === "atelier" ? "atelier" : "faconnier",
              faconnierId: lieu === "atelier" ? undefined : lieu,
            }),
          });
      if (!reponse.ok) {
        setErreur(await lireErreur(reponse));
        return;
      }
      if (grossiste) {
        const r = (await reponse.json()) as ResultatGrossiste;
        setConfirmation(
          `Commande passée : ${r.quantite} pièces à ${formaterEuros(r.prixParPieceCentimes)} € la pièce, soit ${formaterEuros(r.totalCentimes)} €. Livraison ${versQuand(r.livraisonPrevue, Date.now())}.`,
        );
      } else {
        setConfirmation(
          apercu.mode === "faconnier" && apercu.r.ok
            ? `Production lancée. Livraison ${versQuand(apercu.r.instantLivraisonMs, Date.now())}.`
            : "Production lancée.",
        );
      }
      router.refresh();
    } catch {
      setErreur({ texte: MESSAGE_RESEAU, conditions: [] });
    } finally {
      setEnCours(false);
    }
  }

  if (produits.length === 0) {
    return (
      <Vide>
        Ton catalogue est vide. Ajoute d&apos;abord un produit dans{" "}
        <Link href="/produits" className="text-accent underline">
          Vente et prix
        </Link>
        , puis reviens le faire fabriquer.
      </Vide>
    );
  }

  return (
    <form onSubmit={lancer} className="flex flex-col gap-4">
      <div>
        <h4 className="mb-2 text-[0.9rem] font-bold">Quoi ?</h4>
        <div className="grid gap-2 sm:grid-cols-3">
          {produits.map((p) => (
            <Choix
              key={p.id}
              actif={p.id === productId}
              onClick={() => setProductId(p.id)}
              titre={p.nom}
              prix={`Prix public ${formaterEuros(p.prixVenteTtc)} €`}
            >
              En stock : {p.stock}
            </Choix>
          ))}
        </div>
      </div>

      <div>
        <h4 className="mb-2 text-[0.9rem] font-bold">Comment ?</h4>
        <Options<Mode>
          libelle="Mode de production"
          valeur={mode}
          onChange={choisirMode}
          options={[
            {
              id: "faire_produire",
              titre: "Faire produire",
              detail: "Un façonnier fabrique pour toi. Tu paies à la pièce, sans loyer ni salaire.",
            },
            {
              id: "fabriquer",
              titre: "Fabriquer",
              detail: aUnAtelier ? "Dans ton atelier, avec tes couturiers et ta matière." : "Il te faut d'abord un atelier.",
            },
          ]}
        />
      </div>

      {mode === "fabriquer" && !aUnAtelier ? (
        <div className="flex flex-col gap-3">
          <Verrou icone="🏭">
            <p className="font-semibold">Il te faut un atelier pour fabriquer toi-même.</p>
            <p className="font-normal">
              En attendant, fais produire chez un façonnier : c&apos;est comme ça que démarrent presque toutes les marques.
            </p>
          </Verrou>
          {verrouAtelier ? (
            <BandeauEtape verrou={verrouAtelier} action="La location d'un atelier" />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <LouerAtelierBouton />
              <Link href="/locaux" className="text-[0.84rem] text-accent underline">
                Comparer les locaux (louer ou acheter)
              </Link>
            </div>
          )}
        </div>
      ) : (
        <>
      {mode === "faire_produire" && (
      <div>
        <h4 className="mb-2 text-[0.9rem] font-bold">Chez qui ?</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          {faconniers.map((f) => {
            const p = prixChez(f.id);
            const estGrossiste = f.id === ID_GROSSISTE_LOCAL;
            return (
              <Choix
                key={f.id}
                actif={lieu === f.id}
                onClick={() => setLieu(f.id)}
                titre={f.nom}
                desactive={p === null}
                prix={
                  p === null
                    ? "Ne fait pas ce produit"
                    : `${formaterEuros(p)} € la pièce${estGrossiste ? " (estimation)" : ""} · ${
                        texteDelai(estGrossiste ? delaiGrossisteMinutes / 60 : Number(f.delai_heures))
                      }`
                }
              >
                <span title={pourquoiDouane(f)}>
                {estGrossiste
                  ? "Livraison express, plus cher, sans minimum."
                  : `${f.pays} · minimum ${minimumChez(f)} pièces${libelleFrais(f, p)}${f.norme === true ? " · normé" : f.norme === false ? " · non normé" : ""}${
                      f.qualite === "superieure" ? " · qualité supérieure" : ""
                    }${f.fiabilite != null ? ` · fiabilité ${Math.round(Number(f.fiabilite) * 100)} %` : ""}`}
                </span>
              </Choix>
            );
          })}
        </div>
      </div>
      )}

      <Curseur
        libelle="Quantité"
        valeur={quantiteBornee}
        min={bornes.min}
        max={bornes.max}
        onChange={setQuantiteN}
        saisie="nombre"
        unite="pièces"
        aide={
          lieu === "atelier"
            ? rienPossible
              ? "Aucune matière en stock pour ce produit : commande-la d'abord (écran Achats)."
              : `De 1 à ${bornes.max} pièces (ce que permet ta matière en stock).`
            : rienPossible
              ? `Ta trésorerie ne couvre pas le minimum de ${bornes.min} pièces.`
              : `De ${bornes.min} (minimum${faconnier && !grossiste ? ` chez ${faconnier.nom}` : ""}) à ${bornes.max} (ce que ta trésorerie peut payer).`
        }
      />

      {comparaison.length > 1 && (
        <details className="rounded-xl border border-line px-3.5 py-2.5" open={!aUnAtelier}>
          <summary className="cursor-pointer text-[0.9rem] font-bold">
            Comparer : {quantiteBornee.toLocaleString("fr-FR")} pièces ici ou là
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <Tableau
              entetes={[
                { texte: "Où" },
                { texte: "Coût par pièce", droite: true },
                { texte: "Total", droite: true },
                { texte: "Délai" },
                { texte: "Fiabilité", droite: true },
                { texte: "" },
              ]}
            >
              {comparaison.map((l) => (
                <tr key={l.id} className={l.possible ? undefined : "text-muted"}>
                  <td>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{l.nom}</span>
                      {l.pays && l.type === "faconnier" && <span className="text-muted">· {l.pays}</span>}
                      {l.moinsChere && <Puce ton="bon">moins cher</Puce>}
                      {l.plusRapide && <Puce ton="accent">plus rapide</Puce>}
                    </div>
                    {l.obstacle && <div className="text-[0.8rem]">{l.obstacle}</div>}
                  </td>
                  <td className="text-right tabular-nums">
                    {l.coutParPiece === null ? "—" : `${formaterEuros(l.coutParPiece)} €`}
                    {l.type === "atelier" && l.coutParPiece !== null && (
                      <div className="text-[0.75rem] text-muted">matière seule</div>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{l.total === null ? "—" : `${formaterEuros(l.total)} €`}</td>
                  <td>{l.delaiHeures === null ? "au fil du mois" : texteDelai(l.delaiHeures)}</td>
                  <td className="text-right tabular-nums">
                    {l.fiabilite === null ? (l.type === "atelier" ? "tes couturiers" : "—") : `${Math.round(l.fiabilite * 100)} %`}
                  </td>
                  <td className="text-right">
                    {l.possible && !(l.id === lieu && (l.type === "atelier") === (mode === "fabriquer")) && (
                      <Bouton petit onClick={() => choisirSource(l.id)}>
                        Choisir
                      </Bouton>
                    )}
                  </td>
                </tr>
              ))}
            </Tableau>
            <Note>
              Estimations : le coût d&apos;un façonnier comprend sa façon et ta matière ; à l&apos;atelier, seule la matière
              varie avec la quantité, tes salaires et ton loyer tombent chaque mois quoi qu&apos;il arrive.
            </Note>
          </div>
        </details>
      )}

      {apercu && apercu.mode === "faconnier" && apercu.r.ok && (
        <div className="flex flex-col gap-3">
          <div className="grid gap-4 sm:grid-cols-3">
            <Resultat libelle="Coût total" valeur={`${formaterEuros(apercu.r.total)} €`} />
            <Resultat
              libelle="Coût complet par pièce"
              valeur={`${formaterEuros(apercu.r.coutParPiece)} €`}
              detail={grossiste ? "tout compris chez le grossiste" : `dont façon ${formaterEuros(apercu.r.prixParPiece)} € ; matière et fournitures en plus`}
            />
            <Resultat
              libelle="Livraison"
              valeur={`vers ${heureLisible(apercu.r.instantLivraisonMs)}`}
              detail={texteLivraison(apercu.r.instantLivraisonMs, maintenant)}
            />
          </div>
          <div className="grid gap-x-6 sm:grid-cols-2">
            <div>
              {apercu.r.margeParPiece !== null && (
                <Ligne libelle="Marge par pièce vendue en ligne" ton={apercu.r.margeParPiece < 0 ? "critique" : "bon"}>
                  {formaterEuros(apercu.r.margeParPiece)} €
                </Ligne>
              )}
              <Ligne libelle="Sortie de trésorerie aujourd'hui">0,00 €</Ligne>
            </div>
            <div>
              <Ligne libelle="Dette envers le façonnier à la livraison">{formaterEuros(apercu.r.total)} €</Ligne>
            </div>
          </div>
          {grossiste && (
            <Note>Prix estimé : le serveur le recalcule et le confirme à la commande.</Note>
          )}
          <Note>
            Rien n&apos;est écrit maintenant. À la livraison, le moteur entrera les pièces en stock et notera la facture du
            façonnier :
          </Note>
          <EcritureComptable libelle={`Livraison : ${produit?.nom ?? ""}`} etiquette="à la livraison" lignes={apercu.r.ecritureLivraison} />
        </div>
      )}

      {apercu && apercu.mode === "atelier" && apercu.r.ok && (
        <div className="flex flex-col gap-3">
          <div>
            <Ligne libelle={`Matière utilisée (${produit?.fabrication?.nomMatiere.toLowerCase() ?? "stock"}, chutes comprises)`}>
              {formaterEuros(apercu.r.valeurMatiere)} €
            </Ligne>
            <Ligne libelle="Fournitures payées comptant">{formaterEuros(apercu.r.valeurFournitures)} €</Ligne>
            {apercu.r.piecesCouvertes < quantiteBornee && (
              <Ligne libelle="Pièces sans matière" ton="critique">
                {quantiteBornee - apercu.r.piecesCouvertes}
              </Ligne>
            )}
          </div>
          <Note>
            Rien n&apos;est écrit maintenant. Au fil du mois, l&apos;atelier fabrique selon la production mensuelle réglée
            dans Vente et prix et la capacité de tes couturiers ; le moteur passe alors :
          </Note>
          <EcritureComptable libelle="Fabrication en atelier" etiquette="au fil du mois" lignes={apercu.r.ecritureFabrication} />
        </div>
      )}

      {apercu && !apercu.r.ok && <Refus>{apercu.r.message}</Refus>}
      {erreur && <BlocErreur erreur={erreur} />}
      {confirmation && <Succes>{confirmation}</Succes>}

      <div className="flex justify-end">
        <Bouton type="submit" variante="principal" disabled={enCours || rienPossible || !apercu?.r.ok}>
          {enCours ? "Lancement…" : grossiste ? "Commander au grossiste" : "Lancer la production"}
        </Bouton>
      </div>
        </>
      )}
    </form>
  );
}
