import type { Parametres } from "@kapital/content";
import {
  comparerAuMarche,
  conseilsAttrait,
  MORCEAUX_ATTRAIT,
  NOMS_MORCEAUX,
  type NiveauStock,
  type OffreJoueur,
} from "@kapital/engine";
import { Note, Tableau } from "../../../noyau/interface/ui";

export type ProduitAttractivite = {
  readonly nom: string;
  readonly offre: OffreJoueur;
  /** Ticket « Disponibilité » : stock en pièces, jours couverts au rythme du mois dernier, niveau. */
  readonly stock: { readonly pieces: number; readonly jours: number | null; readonly niveau: NiveauStock };
};

const TEXTE_NIVEAU: Record<NiveauStock, string> = { ok: "", alerte: "bientôt vide", rupture: "en rupture" };

function points(x: number): string {
  const v = x.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return x > 0.05 ? `+${v}` : v;
}

/**
 * Pourquoi chaque produit attire ou non, en vente directe : écart avec l'offre moyenne du marché,
 * morceau par morceau (calcul du moteur : comparerAuMarche), et le conseil qui en découle.
 */
export function Attractivite({ produits, params }: { produits: readonly ProduitAttractivite[]; params: Parametres }) {
  if (produits.length === 0) {
    return <Note>Fixe un prix à un produit pour voir ce qui attire tes clients.</Note>;
  }
  const lignes = produits.map((p) => {
    const c = comparerAuMarche(p.offre, params);
    return { ...p, c, conseils: conseilsAttrait(p.offre, c) };
  });
  return (
    <div className="flex flex-col gap-3">
      <Tableau
        entetes={[{ texte: "Ce qui compte" }, ...lignes.map((l) => ({ texte: l.nom, droite: true }))]}
      >
        {MORCEAUX_ATTRAIT.map((m) => (
          <tr key={m}>
            <td>{NOMS_MORCEAUX[m]}</td>
            {lignes.map((l) => {
              const e = l.c.joueur[m] - l.c.marche[m];
              return (
                <td
                  key={l.nom}
                  className={`text-right tabular-nums ${e < -0.05 ? "text-bad" : e > 0.05 ? "text-good" : "text-muted"}`}
                >
                  {points(e)}
                </td>
              );
            })}
          </tr>
        ))}
        <tr>
          <td>Stock (jours de ventes)</td>
          {lignes.map((l) => (
            <td
              key={l.nom}
              className={`text-right tabular-nums ${
                l.stock.niveau === "rupture" ? "text-bad font-semibold" : l.stock.niveau === "alerte" ? "text-thread font-semibold" : ""
              }`}
            >
              {l.stock.pieces.toLocaleString("fr-FR")} pcs
              {l.stock.jours !== null ? ` · ${l.stock.jours} j` : ""}
              {TEXTE_NIVEAU[l.stock.niveau] ? ` · ${TEXTE_NIVEAU[l.stock.niveau]}` : ""}
            </td>
          ))}
        </tr>
        <tr>
          <td>
            <b>Au total</b>
          </td>
          {lignes.map((l) => (
            <td key={l.nom} className="text-right font-semibold tabular-nums">
              {points(l.c.joueur.total - l.c.marche.total)}
            </td>
          ))}
        </tr>
      </Tableau>
      {lignes.map((l) =>
        l.conseils.length > 0 ? (
          <p key={l.nom} className="text-[0.84rem]">
            <b>{l.nom} :</b> {l.conseils.join(" ")}
          </p>
        ) : null,
      )}
      <Note>
        Écart avec l&apos;offre moyenne du marché, en vente directe : au-dessus de 0, ce morceau t&apos;amène plus de
        clients que la moyenne ; en dessous, il t&apos;en fait perdre. Un point d&apos;écart multiplie environ par 2,7 ta
        part de clients. Le stock est compté en jours au rythme de la demande du mois dernier : à zéro, une partie
        des clients part chez la concurrence et les autres s&apos;en souviennent le mois suivant.
      </Note>
    </div>
  );
}
