import { DESCRIPTION_SURETES, expositionSurete } from "@kapital/engine";
import { chargerContexte, estErreurAction } from "../../../../apps/web/lib/api-helpers";
import { libelleMois } from "../../../../apps/web/lib/cadre";
import { Alerte, BoutonLien, Carte, EncadreNotion, Faits, Kpi, Message, SurTitre } from "../../../../noyau/interface/ui";
import { lireGaranties, type LectureGaranties } from "../../serveur/garanties/lecture";
import { CartePretGaranti } from "../garanties/CartePretGaranti";
import { CatalogueSuretes } from "../garanties/CatalogueSuretes";
import { eurosRonds } from "../suretes/format";
import type { ContexteBanque } from "../contexte";

// Chantier D : « Garanties ». Ce que tu as donné en garantie pour chaque prêt, ce que tu risques,
// et tes engagements financiers (covenants) avec leur marge avant manquement.
export async function OngletGaranties({ contexte }: { contexte: ContexteBanque }) {
  const ctx = await chargerContexte();
  if (estErreurAction(ctx)) return null;
  let g: LectureGaranties;
  try {
    g = await lireGaranties(ctx.supabaseAdmin, { companyId: contexte.entrepriseId, moisCourant: contexte.moisCourant });
  } catch {
    return (
      <Message ton="erreur">
        Tes garanties n&apos;ont pas pu être chargées pour le moment. Recharge la page dans un instant.
      </Message>
    );
  }

  let engage = 0;
  let personnel = 0;
  for (const p of g.prets) {
    for (const s of p.suretes) {
      const e = expositionSurete(s, p.capitalRestant);
      engage += e;
      if (s.type === "caution_dirigeant") personnel += e;
    }
  }
  const constats = g.prets.flatMap((p) => p.constats);
  const nb = (statut: string) => constats.filter((c) => c.statut === statut).length;
  const manques = nb("manque");
  const proches = nb("proche");

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi
          libelle="Engagé en garanties"
          valeur={eurosRonds(engage)}
          detail="Ce que tes prêteurs peuvent saisir ou réclamer aujourd'hui si tu ne paies plus."
        />
        <Kpi
          libelle="Sur ton argent personnel"
          valeur={eurosRonds(personnel)}
          ton={personnel > 0 ? "critique" : "neutre"}
          detail={personnel > 0 ? "Tes cautions : la banque peut te le réclamer à toi." : "Aucune caution : ton patrimoine personnel est à l'abri."}
        />
        <Kpi
          libelle="Covenants"
          valeur={constats.length === 0 ? "aucun" : manques > 0 ? `${manques} dépassé${manques > 1 ? "s" : ""}` : proches > 0 ? `${proches} à surveiller` : "tous sains"}
          ton={manques > 0 ? "critique" : constats.length > 0 && proches === 0 ? "bon" : "neutre"}
          detail={
            constats.length === 0
              ? "Pas d'engagement financier dans tes contrats."
              : manques > 0
                ? "Dangereux : un avertissement, puis le prêteur peut tout exiger."
                : proches > 0
                  ? "À surveiller : moins de 15 % de marge."
                  : "Sain : tu respectes tous tes engagements."
          }
        />
      </div>

      {g.appels.length > 0 && (
        <Carte surTitre="Défaut de paiement" titre="Garanties appelées par tes prêteurs">
          <div className="flex flex-col gap-1.5">
            {g.appels.map((a, i) => (
              <Alerte key={`${a.loanId}-${a.type}-${i}`} ton="critique">
                <b>{DESCRIPTION_SURETES[a.type].nom}</b> ({libelleMois(a.mois)}) : {a.message}
              </Alerte>
            ))}
          </div>
        </Carte>
      )}

      {g.prets.length === 0 ? (
        <Carte surTitre="Garanties" titre="Tu n'as encore rien donné en garantie">
          <div className="flex flex-col gap-3">
            <p className="text-[0.9rem]">
              Quand tu empruntes, le prêteur peut te demander une garantie : un bien qu&apos;il pourra faire vendre,
              ou une personne qui paiera à ta place. En échange, il te prête moins cher. Voici ce que tu pourrais
              proposer aujourd&apos;hui.
            </p>
            <div className="flex flex-wrap gap-2">
              <BoutonLien href="/banque?onglet=besoin" variante="principal">
                Calculer mon besoin
              </BoutonLien>
              <BoutonLien href="/banque?onglet=emprunter">Comparer les prêteurs</BoutonLien>
            </div>
          </div>
        </Carte>
      ) : (
        g.prets.map((p) => <CartePretGaranti key={p.id} pret={p} ebeMesurable={g.ebeMesurable} />)
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Carte surTitre="Ton potentiel de garanties" titre="Ce que tu possèdes et pourrais gager">
          <Faits
            lignes={[
              ["Stocks (tissu et pièces)", eurosRonds(g.valeurs.valeurStocks)],
              ["Matériel et agencements", eurosRonds(g.valeurs.valeurMateriel)],
              ["Locaux achetés", eurosRonds(g.valeurs.valeurLocauxPossedes)],
            ]}
          />
          <p className="mt-2 text-[0.78rem] text-muted">
            Valeurs au bilan. Un prêteur n&apos;en retient qu&apos;une partie : un stock vendu en urgence vaut bien moins que
            ce qu&apos;il t&apos;a coûté.
          </p>
        </Carte>
        <div className="flex flex-col gap-3">
          <EncadreNotion titre="Sûreté réelle ou personnelle ?">
            Une sûreté <b>réelle</b> porte sur un bien (ton local, tes machines, ton stock) : le prêteur se paie sur son
            prix. Une sûreté <b>personnelle</b> engage une personne : avec la caution, c&apos;est toi qui paies sur ton
            argent à toi. Plus la garantie est solide, plus le taux baisse.
          </EncadreNotion>
          <EncadreNotion titre="Covenant">
            Une promesse chiffrée inscrite dans le contrat : garder assez de trésorerie, ne pas trop s&apos;endetter. Tant
            que tu la tiens, rien ne se passe ; si tu la rates, le prêteur peut exiger d&apos;être remboursé tout de suite.
          </EncadreNotion>
        </div>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="catalogue-suretes">
        <div>
          <SurTitre>Pour comprendre</SurTitre>
          <h3 id="catalogue-suretes" className="text-base font-bold">
            Les six garanties qu&apos;un prêteur peut te demander
          </h3>
        </div>
        <CatalogueSuretes />
      </section>
    </div>
  );
}
