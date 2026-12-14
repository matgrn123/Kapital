import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { PARAMETRES_ANALYSE as P } from "../regles/parametres";
import type { PageTexte } from "../regles/tri-pdf";
import { analyseTexteSchema, garderPagesValides, type AnalyseTexte } from "./schema";

// Appel de l'API Claude. La clé ANTHROPIC_API_KEY est lue ici, côté serveur uniquement.
// L'IA ne lit que le TEXTE du DEU : jamais les chiffres (ils viennent de l'ESEF ou de la saisie).

const CONSIGNE = `Tu analyses des extraits d'un Document d'enregistrement universel (DEU) d'une société cotée.
Chaque page est introduite par « [Page N] » : N est le numéro réel de la page (pour un fichier HTML, le numéro de section du fichier).
Extrais uniquement ce que le texte dit, sans rien inventer et sans aucun chiffre financier chiffré de ta part :
- modeleEconomique : comment la société gagne de l'argent (activités, clients, sources de revenus)
- strategie : orientations et priorités annoncées
- risques : principaux risques cités
- concurrents : concurrents nommés explicitement dans le texte
Chaque élément cite la page où il se trouve (« page »). N'utilise que les pages fournies. Rédige en français, de façon concise.`;

export type ResultatClaude = {
  readonly analyse: AnalyseTexte;
  readonly retirees: number;
  readonly usage: { entree: number; sortie: number; cacheLecture: number };
};

export async function analyserTexteDeu(pages: ReadonlyArray<PageTexte>): Promise<ResultatClaude> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY manquante côté serveur.");
  const client = new Anthropic();
  const texte = pages.map((p) => `[Page ${p.numero}]\n${p.texte}`).join("\n\n");
  const reponse = await client.messages.parse({
    model: P.modele.valeur,
    max_tokens: P.tokensSortieMax.valeur,
    system: CONSIGNE,
    output_config: { effort: "low", format: zodOutputFormat(analyseTexteSchema) },
    messages: [{ role: "user", content: texte }],
  });
  const usage = {
    entree: reponse.usage.input_tokens,
    sortie: reponse.usage.output_tokens,
    cacheLecture: reponse.usage.cache_read_input_tokens ?? 0,
  };
  if (reponse.stop_reason === "refusal") throw new ErreurAnalyse("L'IA a refusé de traiter ce document.", usage);
  if (reponse.stop_reason === "max_tokens") throw new ErreurAnalyse("La réponse de l'IA a été coupée : réessayez avec moins de pages.", usage);
  if (!reponse.parsed_output) throw new ErreurAnalyse("Réponse de l'IA illisible.", usage);
  const { analyse, retirees } = garderPagesValides(reponse.parsed_output, pages.map((p) => p.numero));
  return { analyse, retirees, usage };
}

/** Erreur après un appel facturé : l'appelant doit quand même enregistrer les tokens. */
export class ErreurAnalyse extends Error {
  constructor(message: string, readonly usage: { entree: number; sortie: number; cacheLecture: number }) {
    super(message);
  }
}
