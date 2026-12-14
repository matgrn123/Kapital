import Link from "next/link";
import { lireVerrou } from "../../../../noyau/interface/partage/verrou";
import { coutMatiereParPiece } from "./comparateur";
import { coutMoyenPondere, originesParProduit, type LigneGrandLivre } from "./origines";
import { BandeauEtape, Carte, EncadreNotion, EnTete, FilRouge, Kpi, Puce, Tableau, Vide } from "../../../../noyau/interface/ui";
import { creerClientServeur } from "../../../../apps/web/lib/supabase/server";
import { COLONNES_MODULES_POSES, postesPoses, postesPosesTousLocaux, type AvecModulesPoses } from "../../../../apps/web/lib/api-helpers";
import { versQuand } from "../../../../apps/web/lib/cadre";
import { formaterEuros } from "../../../../apps/web/lib/formatage";
import { chargerParametresV1 } from "@kapital/content";
import { centimes, delaiGrossisteMinutes, margeVenteDirecte, prixGrossiste } from "@kapital/engine";
import { coutUsineParPiece, ID_GROSSISTE_LOCAL } from "@kapital/server";
import {
  LouerAtelierBouton,
  FormulaireProduction,
  type ProduitCatalogue,
  type ProduitGrossiste,
} from "./FormulaireProduction";

type Workshop = AvecModulesPoses & {
  id: string;
  surface_m2: number;
  loyer_mensuel_centimes: number;
};

type Faconnier = {
  id: string;
  nom: string;
  pays: string;
  delai_heures: number;
  minimum_commande: number;
  fiabilite: number | null;
  fournit_matiere: boolean | null;
  norme: boolean | null;
  qualite: string | null;
  taux_defauts: number | null;
  etape_debloquee: number | null;
  mode_transport: string | null;
  regime_douane: string | null;
};

type LigneCatalogueFac = {
  faconnier_id: string;
  product_id: string;
  prix_par_piece_centimes: number;
  minimum_commande: number | null;
};

type ProductionOrder = {
  id: string;
  product_id: string;
  quantite: number;
  lieu_type: string;
  faconnier_id: string | null;
  prix_facon_par_piece_centimes: number | null;
  instant_livraison_prevue: string;
};

export default async function PageAtelier() {
  const supabase = await creerClientServeur();
  const maintenant = Date.now();

  const { data: entreprises } = await supabase.from("companies").select("id, tresorerie_centimes").limit(1);
  const entreprise = entreprises?.[0];
  if (!entreprise) return null;

  const [
    { data: workshops },
    { data: faconniers },
    { data: catalogueFac },
    { data: ordres },
    { data: produits },
    { data: catalogueMatieres },
    { verrou: verrouAtelier, etape: etapeJoueur },
  ] = await Promise.all([
    supabase
      .from("workshops")
      .select(`id, surface_m2, loyer_mensuel_centimes, ${COLONNES_MODULES_POSES}`)
      .eq("company_id", entreprise.id)
      .order("cree_le"),
    supabase.from("faconniers").select("id, nom, pays, delai_heures, minimum_commande, fiabilite, fournit_matiere, norme, qualite, taux_defauts, etape_debloquee, mode_transport, regime_douane").order("nom"),
    supabase.from("faconnier_catalogue").select("faconnier_id, product_id, prix_par_piece_centimes, minimum_commande"),
    supabase
      .from("production_orders")
      .select("id, product_id, quantite, lieu_type, faconnier_id, prix_facon_par_piece_centimes, instant_livraison_prevue")
      .eq("company_id", entreprise.id)
      .eq("statut", "en_cours")
      .order("instant_livraison_prevue"),
    supabase.from("products").select("id, nom, matiere_id, consommation_par_piece, fournitures_par_piece_centimes"),
    supabase.from("supplier_catalogue").select("material_id, prix_centimes"),
    lireVerrou(supabase, entreprise.id, "louer_atelier"),
  ]);

  // 3D-7 : tous les locaux de la société, du plus ancien au plus récent.
  const ateliers = (workshops ?? []) as Workshop[];
  // Un producteur n'apparaît qu'une fois son étape atteinte (liste qui s'agrandit avec le temps).
  const faconniersTab = ((faconniers ?? []) as Faconnier[]).filter((f) => Number(f.etape_debloquee ?? 0) <= etapeJoueur);
  const catalogueFacTab = (catalogueFac ?? []) as LigneCatalogueFac[];
  const ordresTab = (ordres ?? []) as ProductionOrder[];
  const prodMap = new Map<string, string>(
    (produits ?? []).map((p) => [p.id as string, p.nom as string]),
  );

  // Grossiste local : produits du catalogue du joueur, avec une estimation du prix de la pièce
  // (coût de revient à l'usine majoré). Le prix définitif est recalculé par le serveur à la commande.
  const params = chargerParametresV1();
  const { data: lignesCatalogue } = await supabase
    .from("company_products")
    .select("product_id, prix_vente_directe_centimes")
    .eq("company_id", entreprise.id);
  const produitsGrossiste: ProduitGrossiste[] = await Promise.all(
    ((lignesCatalogue ?? []) as { product_id: string; prix_vente_directe_centimes: number }[])
      .filter((l) => prodMap.has(l.product_id))
      .map(async (l) => {
        let prixEstimeCentimes: number | null = null;
        try {
          const cout = await coutUsineParPiece(supabase, l.product_id);
          prixEstimeCentimes = prixGrossiste(centimes(cout), params);
        } catch {
          prixEstimeCentimes = null;
        }
        return { id: l.product_id, nom: prodMap.get(l.product_id) ?? l.product_id, prixEstimeCentimes };
      }),
  );
  const delaiMinutes = Math.round(delaiGrossisteMinutes(params));

  const [{ data: stocksFinis }, { data: stocksMat }, { data: matieres }, { data: entreesStock }, { data: tousOrdres }] = await Promise.all([
    supabase.from("product_stock").select("product_id, quantite_pieces, valeur_totale_centimes").eq("company_id", entreprise.id),
    supabase.from("material_stock").select("material_id, quantite, valeur_totale_centimes").eq("company_id", entreprise.id),
    supabase.from("materials").select("id, nom"),
    // Production mixte : chaque entrée en stock de produits finis (débit du compte 35).
    supabase
      .from("ledger_entries")
      .select("ecriture_id, libelle, compte, sens, montant_centimes")
      .eq("company_id", entreprise.id)
      .eq("compte", "35")
      .eq("sens", "debit"),
    supabase.from("production_orders").select("id, faconnier_id").eq("company_id", entreprise.id),
  ]);
  const stockFini = new Map(
    ((stocksFinis ?? []) as Array<{ product_id: string; quantite_pieces: number }>).map((s) => [s.product_id, s.quantite_pieces]),
  );
  // En atelier, le moteur consomme la matière du produit (moteur/flux.ts) : on prépare
  // pour chaque produit sa nomenclature et le stock de SA matière.
  const nomsMat = new Map((matieres ?? []).map((m) => [m.id as string, m.nom as string]));
  const stocksMatTab = (stocksMat ?? []) as Array<{ material_id: string; quantite: number; valeur_totale_centimes: number }>;
  const fiches = new Map(
    ((produits ?? []) as Array<{ id: string; matiere_id: string | null; consommation_par_piece: number | null; fournitures_par_piece_centimes: number | null }>).map((p) => [p.id, p]),
  );
  function ficheEtStock(productId: string): ProduitCatalogue["fabrication"] {
    const f = fiches.get(productId);
    if (!f || !f.matiere_id || f.consommation_par_piece == null) return null;
    const st = stocksMatTab.find((x) => x.material_id === f.matiere_id && Number(x.quantite) > 0);
    return {
      consommationParPiece: Number(f.consommation_par_piece),
      fournituresParPiece: Number(f.fournitures_par_piece_centimes ?? 0),
      nomMatiere: nomsMat.get(f.matiere_id) ?? "Matière",
      stock: st ? { quantite: Number(st.quantite), valeurTotale: Number(st.valeur_totale_centimes) } : null,
    };
  }
  // Comparateur : coût de la matière d'une pièce, au prix moyen de ton stock, sinon au prix médian
  // des fournisseurs (estimation d'affichage ; le serveur recalcule à la commande).
  const prixCatalogue = (catalogueMatieres ?? []) as Array<{ material_id: string; prix_centimes: number }>;
  function coutMatiereEstime(productId: string): number | null {
    const f = fiches.get(productId);
    if (!f || !f.matiere_id || f.consommation_par_piece == null) return null;
    const st = stocksMatTab.find((x) => x.material_id === f.matiere_id && Number(x.quantite) > 0);
    let prixUnite: number | null = st ? Number(st.valeur_totale_centimes) / Number(st.quantite) : null;
    if (prixUnite === null) {
      const prix = prixCatalogue.filter((c) => c.material_id === f.matiere_id).map((c) => Number(c.prix_centimes)).sort((a, b) => a - b);
      prixUnite = prix.length > 0 ? prix[Math.floor(prix.length / 2)]! : null;
    }
    if (prixUnite === null) return null;
    return coutMatiereParPiece({
      prixMatiereParUnite: prixUnite,
      consommationParPiece: Number(f.consommation_par_piece),
      tauxChute: Number(params["taux_chute_matiere_defaut"]?.valeur ?? 0),
      fournituresParPiece: Number(f.fournitures_par_piece_centimes ?? 0),
    });
  }
  // Production mixte (ticket validé le 11 décembre) : d'où viennent les pièces, à quel coût,
  // et la marge que chaque origine laisse au prix de vente actuel.
  const nomsFaconniers = new Map(faconniersTab.map((f) => [f.id, f.nom]));
  const ordresConnus = new Map(
    ((tousOrdres ?? []) as Array<{ id: string; faconnier_id: string | null }>)
      .filter((o) => o.faconnier_id)
      .map((o) => [
        o.id,
        {
          faconnierId: o.faconnier_id!,
          nom: o.faconnier_id === ID_GROSSISTE_LOCAL ? "Grossiste (express)" : (nomsFaconniers.get(o.faconnier_id!) ?? "Façonnier"),
        },
      ]),
  );
  const origines = originesParProduit((entreesStock ?? []) as LigneGrandLivre[], ordresConnus);
  const valeursStock = new Map(
    ((stocksFinis ?? []) as Array<{ product_id: string; quantite_pieces: number; valeur_totale_centimes: number }>).map((s) => [
      s.product_id,
      coutMoyenPondere(Number(s.quantite_pieces), Number(s.valeur_totale_centimes)),
    ]),
  );
  const prixVente = new Map(
    ((lignesCatalogue ?? []) as { product_id: string; prix_vente_directe_centimes: number }[]).map((l) => [
      l.product_id,
      Number(l.prix_vente_directe_centimes),
    ]),
  );
  function marge(productId: string, coutParPiece: number): number | null {
    const prix = prixVente.get(productId);
    if (!prix || prix <= 0) return null;
    return margeVenteDirecte({
      prixTtcUnitaire: centimes(prix),
      coutRevientUnitaire: centimes(coutParPiece),
      tauxTva: Number(params["tva_standard"]?.valeur ?? 0),
      tauxRetour: Number(params["taux_retour_vente_en_ligne"]?.valeur ?? 0),
      coutTraitementRetourUnitaire: centimes(Math.round(Number(params["cout_traitement_retour"]?.valeur ?? 0))),
    });
  }
  const produitsAvecOrigines = [...origines.entries()].filter(([id]) => prodMap.has(id));

  const produitsCatalogue: ProduitCatalogue[] = (
    (lignesCatalogue ?? []) as { product_id: string; prix_vente_directe_centimes: number }[]
  )
    .filter((l) => prodMap.has(l.product_id))
    .map((l) => ({
      id: l.product_id,
      nom: prodMap.get(l.product_id)!,
      prixVenteTtc: l.prix_vente_directe_centimes,
      stock: stockFini.get(l.product_id) ?? 0,
      fabrication: ficheEtStock(l.product_id),
      coutMatiereEstime: coutMatiereEstime(l.product_id),
    }));

  return (
    <div className="flex flex-col gap-5">
      <EnTete surTitre="Fabrication" titre="Production">
        Au début, tu fais produire chez un façonnier. Avec un atelier, tu fabriques toi-même. Tu peux toujours faire les
        deux : les pièces arrivent dans le même stock.
      </EnTete>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Carte titre="Lancer une production">
            <FormulaireProduction
              aUnAtelier={ateliers.length > 0}
              verrouAtelier={verrouAtelier}
              faconniers={faconniersTab}
              catalogueFaconnier={catalogueFacTab}
              produits={produitsCatalogue}
              produitsGrossiste={produitsGrossiste}
              delaiGrossisteMinutes={delaiMinutes}
              tresorerie={Number(entreprise.tresorerie_centimes ?? 0)}
              params={params}
              maintenantMs={maintenant}
            />
          </Carte>

          <Carte titre="Productions en cours" action={<Puce>{ordresTab.length}</Puce>}>
            {ordresTab.length === 0 ? (
              <Vide>Aucune production en cours. Sans nouvelle production, ton stock finira par s&apos;épuiser.</Vide>
            ) : (
              <Tableau
                entetes={[
                  { texte: "Produit" },
                  { texte: "Quantité", droite: true },
                  { texte: "Lieu" },
                  { texte: "Prix par pièce", droite: true },
                  { texte: "Arrivée prévue" },
                ]}
              >
                {ordresTab.map((o) => {
                  const fac = faconniersTab.find((f) => f.id === o.faconnier_id);
                  const grossiste = o.faconnier_id === ID_GROSSISTE_LOCAL;
                  return (
                    <tr key={o.id}>
                      <td>{prodMap.get(o.product_id) ?? "Produit"}</td>
                      <td className="text-right tabular-nums">{o.quantite}</td>
                      <td>
                        {o.lieu_type === "atelier" ? "Ton atelier" : grossiste ? "Grossiste (express)" : (fac?.nom ?? "Façonnier")}
                      </td>
                      <td className="text-right tabular-nums">
                        {o.prix_facon_par_piece_centimes != null ? `${formaterEuros(o.prix_facon_par_piece_centimes)} €` : "—"}
                      </td>
                      <td className="text-muted">{versQuand(o.instant_livraison_prevue, maintenant)}</td>
                    </tr>
                  );
                })}
              </Tableau>
            )}
          </Carte>

          <Carte titre="D'où viennent tes pièces">
            {produitsAvecOrigines.length === 0 ? (
              <Vide>Aucune pièce reçue pour l&apos;instant. Tes premières livraisons apparaîtront ici, avec leur coût.</Vide>
            ) : (
              <div className="flex flex-col gap-4">
                {produitsAvecOrigines.map(([productId, liste]) => {
                  const moyen = valeursStock.get(productId) ?? null;
                  return (
                    <div key={productId} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-[0.92rem] font-semibold">{prodMap.get(productId)}</span>
                        {moyen !== null && (
                          <span className="text-[0.84rem] text-muted">
                            Coût moyen de ton stock actuel : <span className="tabular-nums">{formaterEuros(moyen)} €</span>
                          </span>
                        )}
                      </div>
                      <Tableau
                        entetes={[
                          { texte: "Origine" },
                          { texte: "Pièces reçues", droite: true },
                          { texte: "Coût par pièce", droite: true },
                          { texte: "Marge par pièce en ligne", droite: true },
                        ]}
                      >
                        {liste.map((o) => {
                          const m = marge(productId, o.coutParPiece);
                          return (
                            <tr key={o.cle}>
                              <td>{o.nom}</td>
                              <td className="text-right tabular-nums">{o.pieces.toLocaleString("fr-FR")}</td>
                              <td className="text-right tabular-nums">{formaterEuros(o.coutParPiece)} €</td>
                              <td className={`text-right tabular-nums ${m !== null && m < 0 ? "text-bad" : ""}`}>
                                {m === null ? "—" : `${formaterEuros(m)} €`}
                              </td>
                            </tr>
                          );
                        })}
                      </Tableau>
                    </div>
                  );
                })}
                <p className="text-[0.84rem] text-muted">
                  Toutes les pièces d&apos;un produit vont dans le même stock, quelle que soit leur origine. Leur valeur se
                  mélange : c&apos;est le coût moyen pondéré. À l&apos;atelier, le coût affiché est celui de la matière et des
                  fournitures ; tes salaires et ton loyer s&apos;ajoutent chaque mois.
                </p>
              </div>
            )}
          </Carte>

          <Carte titre={ateliers.length > 1 ? `Tes ateliers (${ateliers.length})` : "Ton atelier"}>
            {ateliers.length > 0 ? (
              <div className="flex flex-col gap-3">
              {ateliers.length > 1 && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Kpi libelle="Surface totale" valeur={`${ateliers.reduce((s, a) => s + a.surface_m2, 0)} m²`} />
                  <Kpi
                    libelle="Loyers mensuels"
                    valeur={`${formaterEuros(ateliers.reduce((s, a) => s + Number(a.loyer_mensuel_centimes), 0))} €`}
                  />
                  <Kpi libelle="Postes de travail" valeur={postesPosesTousLocaux(ateliers)} />
                </div>
              )}
              {ateliers.map((atelier, i) => (
                <div key={atelier.id} className="flex flex-col gap-2">
                  {ateliers.length > 1 && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[0.88rem] font-semibold">Local {i + 1}</span>
                      <Link href={`/atelier-3d?local=${atelier.id}`} className="text-[0.84rem] text-accent underline">
                        Aménager
                      </Link>
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Kpi libelle="Surface" valeur={`${atelier.surface_m2} m²`} />
                    <Kpi libelle="Loyer mensuel" valeur={`${formaterEuros(atelier.loyer_mensuel_centimes)} €`} />
                    <Kpi libelle="Postes de travail" valeur={postesPoses(atelier)} />
                  </div>
                </div>
              ))}
              <p className="text-[0.84rem] text-muted">
                Un poste, c&apos;est une machine posée dans ton plan : un artisan par poste, pas plus. Ajoute ou
                retire des postes dans{" "}
                <Link href="/atelier-3d" className="text-accent underline">
                  l&apos;aménagement de l&apos;atelier
                </Link>
                .
              </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-[0.88rem] text-muted">
                  Pas encore d&apos;atelier : tu produis chez les façonniers. Un atelier coûte un loyer chaque mois, mais
                  chaque pièce y revient moins cher quand il tourne bien. Les conditions sont dans{" "}
                  <Link href="/locaux" className="text-accent underline">
                    Locaux
                  </Link>
                  .
                </p>
                {verrouAtelier ? (
                  <BandeauEtape verrou={verrouAtelier} action="La location d'un atelier" />
                ) : (
                  <LouerAtelierBouton />
                )}
              </div>
            )}
          </Carte>
        </div>

        <div className="flex flex-col gap-4">
          <EncadreNotion titre="Coût variable, coût fixe">
            Chez le façonnier, tout est variable : tu paies chaque pièce. En atelier, le salaire et le loyer tombent chaque
            mois, que tu produises ou non. L&apos;atelier devient rentable quand il tourne à pleine capacité.
          </EncadreNotion>
          <EncadreNotion titre="Le coût de revient">
            Coût d&apos;une pièce = matière (chutes comprises) + fournitures + façon. La façon, c&apos;est le prix du façonnier,
            ou le temps de couture multiplié par le coût de la minute dans ton atelier.
          </EncadreNotion>
          <EncadreNotion titre="Le BFR (besoin en fonds de roulement)">
            Tu paies la production avant de vendre. L&apos;argent immobilisé dans le stock, c&apos;est ton BFR. Le façonnier qui
            te facture à la livraison finance ton stock un moment : c&apos;est une dette fournisseur.
          </EncadreNotion>
          <FilRouge ecran="production" />
        </div>
      </div>
    </div>
  );
}
