import type { ChiffresExercice, CleChiffre } from "./types";
import { CLES_CHIFFRES, CLES_COMPTES, CLES_FACULTATIVES } from "./types";

// Lecteur de fichiers ESEF (xHTML avec balises iXBRL, depuis filings.xbrl.org).
// Fonction pure : elle reçoit le texte du fichier et renvoie les chiffres en centimes.
// Aucune IA : on lit les faits balisés (ix:nonFraction) et leurs périodes (xbrli:context).

type Contexte = { debut?: string; fin: string; dimensionnel: boolean };

// Concepts de la taxonomie IFRS retenus pour chaque chiffre. Chaque chiffre a des « groupes »
// d'alternatives, essayés dans l'ordre : le premier groupe dont au moins un concept existe
// gagne, et on additionne les concepts trouvés dans ce groupe (exemple : la dette est soit
// un total « Borrowings », soit la somme de ses morceaux). Les sociétés ajoutent parfois
// leurs propres balises : ce qui manque est signalé (`manquants`) pour être saisi à la main.
// Table construite sur le fichier réel d'Hermès (filings.xbrl.org) ; à enrichir au fil des imports.
// Les loyers IFRS 16 (LeaseLiabilities) ne sont pas comptés dans la dette financière.
const CONCEPTS: Record<CleChiffre, { abs?: boolean; groupes: ReadonlyArray<ReadonlyArray<string>> }> = {
  chiffreAffaires: { groupes: [["ifrs-full:Revenue"], ["ifrs-full:RevenueFromContractsWithCustomers"]] },
  resultatExploitation: { groupes: [["ifrs-full:ProfitLossFromOperatingActivities"], ["ifrs-full:OperatingProfitLoss"]] },
  dotationsAmortissements: {
    groupes: [
      ["ifrs-full:DepreciationAndAmortisationExpense"],
      ["ifrs-full:AdjustmentsForDepreciationAndAmortisationExpense"],
      ["ifrs-full:DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss"],
    ],
  },
  resultatNet: { groupes: [["ifrs-full:ProfitLoss"]] },
  resultatNetPartGroupe: { groupes: [["ifrs-full:ProfitLossAttributableToOwnersOfParent"]] },
  totalActif: { groupes: [["ifrs-full:Assets"]] },
  passifCourant: { groupes: [["ifrs-full:CurrentLiabilities"]] },
  capitauxPropres: { groupes: [["ifrs-full:Equity"], ["ifrs-full:EquityAttributableToOwnersOfParent"]] },
  detteFinanciere: {
    groupes: [
      ["ifrs-full:Borrowings"],
      [
        "ifrs-full:LongtermBorrowings",
        "ifrs-full:ShorttermBorrowings",
        "ifrs-full:CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings",
      ],
    ],
  },
  tresorerie: { groupes: [["ifrs-full:CashAndCashEquivalents"]] },
  fluxOperationnel: { groupes: [["ifrs-full:CashFlowsFromUsedInOperatingActivities"]] },
  investissements: {
    abs: true,
    groupes: [
      ["ifrs-full:PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets"],
      [
        "ifrs-full:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
        "ifrs-full:PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities",
      ],
    ],
  },
  dividendesVerses: {
    abs: true,
    groupes: [["ifrs-full:DividendsPaidClassifiedAsFinancingActivities"], ["ifrs-full:DividendsPaid"]],
  },
  nombreActions: {
    groupes: [["ifrs-full:NumberOfSharesOutstanding"], ["ifrs-full:NumberOfSharesIssuedAndFullyPaid"], ["ifrs-full:NumberOfSharesIssued"]],
  },
  ecartsAcquisition: { groupes: [["ifrs-full:Goodwill"]] },
  detteCourte: {
    groupes: [["ifrs-full:CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings"], ["ifrs-full:ShorttermBorrowings"]],
  },
  dettesLocatives: {
    groupes: [["ifrs-full:CurrentLeaseLiabilities", "ifrs-full:NoncurrentLeaseLiabilities"], ["ifrs-full:LeaseLiabilities"]],
  },
  effectifs: { groupes: [["ifrs-full:AverageNumberOfEmployees"], ["ifrs-full:NumberOfEmployees"]] },
};

// Faits qui sont des comptes (pas des montants) : déduits de la table, pour rester cohérents.
const NOMBRES_NON_MONETAIRES = new Set(
  CLES_COMPTES.flatMap((cle) => CONCEPTS[cle].groupes.flat()),
);

export type ResultatEsef = {
  /** Du plus récent au plus ancien. */
  readonly exercices: ReadonlyArray<ChiffresExercice>;
  readonly devise: string | null;
  /** Chiffres introuvables dans l'exercice le plus récent : à saisir à la main. */
  readonly manquants: ReadonlyArray<CleChiffre>;
};

/** Décimal en texte × 10^échelle, arrondi au centime, sans nombres à virgule. */
export function versCentimes(decimal: string, echelle: number, enCentimes = true): number {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(decimal.trim());
  if (!m || (m[2] === "" && !m[3])) throw new Error(`Nombre illisible : ${decimal}`);
  const signe = m[1] === "-" ? -1n : 1n;
  const entier = m[2] ?? "";
  const frac = m[3] ?? "";
  // chiffres = entier+frac ; valeur = chiffres × 10^(échelle − |frac|) ; en centimes : × 100
  let exp = echelle - frac.length + (enCentimes ? 2 : 0);
  let chiffres = BigInt((entier + frac) || "0");
  if (exp >= 0) chiffres *= 10n ** BigInt(exp);
  else {
    const d = 10n ** BigInt(-exp);
    const reste = chiffres % d;
    chiffres = chiffres / d + (reste * 2n >= d ? 1n : 0n);
    exp = 0;
  }
  return Number(signe * chiffres);
}

const entites = (t: string) =>
  t.replace(/&#160;|&nbsp;|&#xa0;/gi, " ").replace(/&amp;/g, "&").replace(/&#8209;|&#8211;|&#8722;|&minus;/g, "-");

function attribut(attrs: string, nom: string): string | undefined {
  return new RegExp(`(?:^|\\s)${nom}\\s*=\\s*"([^"]*)"`, "i").exec(attrs)?.[1];
}

/** Texte brut d'un fait → décimal « 1234.5 » (point décimal, sans séparateur). */
function normaliserNombre(brut: string, format: string | undefined): string | null {
  const t = entites(brut.replace(/<[^>]*>/g, "")).replace(/\s+/g, "").replace(/^\((.*)\)$/, "$1");
  if (/zerodash|fixed-zero|zerodecimal/i.test(format ?? "") || /^[-–—]+$/.test(t)) return "0";
  if (t === "") return null;
  const virguleDecimale = /comma-?decimal|numspacecomma|numdotcomma/i.test(format ?? "");
  const sansSep = virguleDecimale ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  return /^\d*\.?\d+$|^\d+\.?$/.test(sansSep) ? sansSep : null;
}

function jours(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

export function lireEsef(texte: string): ResultatEsef {
  // 1. Contextes (périodes)
  const contextes = new Map<string, Contexte>();
  for (const m of texte.matchAll(/<xbrli:context\b[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/xbrli:context>/gi)) {
    const corps = m[2] ?? "";
    const dimensionnel = /<xbrldi:(explicit|typed)Member/i.test(corps);
    const instant = /<xbrli:instant>\s*([\d-]+)\s*</i.exec(corps)?.[1];
    const debut = /<xbrli:startDate>\s*([\d-]+)\s*</i.exec(corps)?.[1];
    const fin = /<xbrli:endDate>\s*([\d-]+)\s*</i.exec(corps)?.[1];
    if (instant) contextes.set(m[1]!, { fin: instant, dimensionnel });
    else if (debut && fin) contextes.set(m[1]!, { debut, fin, dimensionnel });
  }

  // 2. Faits numériques sans dimension, par concept et par contexte
  const faits = new Map<string, Map<string, number>>(); // concept → contexte → centimes (ou compte)
  const devises = new Set<string>();
  for (const m of texte.matchAll(/<ix:nonFraction\b([^>]*?)(\/>|>([\s\S]*?)<\/ix:nonFraction>)/gi)) {
    const attrs = m[1] ?? "";
    if (/xsi:nil\s*=\s*"true"/i.test(attrs)) continue;
    const nom = attribut(attrs, "name");
    const ref = attribut(attrs, "contextRef");
    if (!nom || !ref) continue;
    const ctx = contextes.get(ref);
    if (!ctx || ctx.dimensionnel) continue;
    const unite = attribut(attrs, "unitRef") ?? "";
    const estCompte = NOMBRES_NON_MONETAIRES.has(nom);
    const devise = /([A-Z]{3})$/.exec(unite)?.[1];
    if (!estCompte && devise) devises.add(devise);
    const dec = normaliserNombre(m[3] ?? "", attribut(attrs, "format"));
    if (dec === null) continue;
    let v = versCentimes(dec, Number(attribut(attrs, "scale") ?? "0"), !estCompte);
    if (attribut(attrs, "sign") === "-") v = -v;
    const parCtx = faits.get(nom) ?? new Map<string, number>();
    if (!parCtx.has(ref)) parCtx.set(ref, v); // le premier fait rencontré fait foi
    faits.set(nom, parCtx);
  }
  if (faits.size === 0) throw new Error("Aucun fait numérique ESEF (iXBRL) trouvé dans ce fichier.");

  // 3. Exercices : périodes d'environ un an, et bilans aux mêmes dates de clôture
  const clotures = new Set<string>();
  for (const c of contextes.values()) {
    if (!c.dimensionnel && c.debut && jours(c.debut, c.fin) >= 350 && jours(c.debut, c.fin) <= 380) clotures.add(c.fin);
  }
  const lire = (cle: CleChiffre, fin: string): number | undefined => {
    const regle = CONCEPTS[cle];
    for (const groupe of regle.groupes) {
      const valeurs: number[] = [];
      for (const nom of groupe) {
        for (const [ref, v] of faits.get(nom) ?? []) {
          const c = contextes.get(ref)!;
          const bonnePeriode = c.debut ? c.fin === fin && jours(c.debut, c.fin) >= 350 && jours(c.debut, c.fin) <= 380 : c.fin === fin;
          if (!bonnePeriode) continue;
          valeurs.push(regle.abs ? Math.abs(v) : v);
          break;
        }
      }
      if (valeurs.length) return valeurs.reduce((x, y) => x + y, 0);
    }
    return undefined;
  };

  const nbFaits = (fin: string) => CLES_CHIFFRES.filter((cle) => lire(cle, fin) !== undefined).length;
  const fins = [...clotures].sort().reverse().filter((f) => nbFaits(f) >= 3).slice(0, 2);
  if (fins.length === 0) throw new Error("Aucun exercice annuel trouvé dans ce fichier ESEF.");

  const exercices = fins.map((fin): ChiffresExercice => {
    const obj: Record<string, number | string> = { exercice: Number(fin.slice(0, 4)), source: "esef" };
    for (const cle of CLES_CHIFFRES) {
      const v = lire(cle, fin);
      if (v !== undefined) obj[cle] = v;
    }
    return obj as unknown as ChiffresExercice;
  });
  const recent = exercices[0]!;
  return {
    exercices,
    devise: devises.size === 1 ? [...devises][0]! : devises.size > 1 ? "plusieurs" : null,
    manquants: CLES_CHIFFRES.filter((c) => recent[c] === undefined && !CLES_FACULTATIVES.includes(c)),
  };
}
