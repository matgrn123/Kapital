import { enregistrer, type EcritureComptable } from "../../../../noyau/regles/comptabilite/index.js";
import { planComptableV1 } from "../../../../noyau/regles/comptabilite/planComptable.js";
import { centimes, moisJeu } from "../../../../noyau/regles/types/primitifs.js";
import type { OffreDetaillee } from "./offres.js";

// Chantier C : écritures de la signature d'une offre, en partie double. Les mêmes que la
// fonction SQL signer_offre_pret (migration 0048) : mise à disposition 512 / 164, puis frais
// de dossier et coût des sûretés en charges (6228) payés par la banque (512).

/** Compte de charge des frais de dossier et des sûretés (le plan V1 n'a pas encore de 627). */
export const COMPTE_FRAIS_PRET = "6228";

export function ecrituresSignature(
  offre: Pick<OffreDetaillee, "montant" | "fraisDossier" | "coutSuretes" | "preteurNom">,
  a: { readonly idPret: string; readonly mois: number },
): readonly EcritureComptable[] {
  const mois = moisJeu(a.mois);
  const ecritures: EcritureComptable[] = [
    {
      id: `pret_${a.idPret}`,
      mois,
      libelle: "Mise à disposition du prêt",
      lignes: [
        { compte: "512", sens: "debit", montant: offre.montant },
        { compte: "164", sens: "credit", montant: offre.montant },
      ],
    },
  ];
  const frais = offre.fraisDossier + offre.coutSuretes;
  if (frais > 0) {
    ecritures.push({
      id: `frais_pret_${a.idPret}`,
      mois,
      libelle: `Frais de dossier et garanties (${offre.preteurNom})`,
      lignes: [
        { compte: COMPTE_FRAIS_PRET, sens: "debit", montant: centimes(frais) },
        { compte: "512", sens: "credit", montant: centimes(frais) },
      ],
    });
  }
  // Contrôle : chaque écriture est équilibrée et n'utilise que des comptes du plan.
  let gl = planComptableV1();
  for (const e of ecritures) gl = enregistrer(gl, e);
  return ecritures;
}
