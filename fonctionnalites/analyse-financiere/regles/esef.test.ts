import { describe, expect, it } from "vitest";
import { lireEsef, versCentimes } from "./esef";

const ctx = (id: string, periode: string, extra = "") =>
  `<xbrli:context id="${id}"><xbrli:entity><xbrli:identifier scheme="http://www.example.com">X</xbrli:identifier>${extra}</xbrli:entity><xbrli:period>${periode}</xbrli:period></xbrli:context>`;
const duree = (a: string, b: string) => `<xbrli:startDate>${a}</xbrli:startDate><xbrli:endDate>${b}</xbrli:endDate>`;
const nf = (name: string, c: string, v: string, o = "") =>
  `<ix:nonFraction name="${name}" contextRef="${c}" unitRef="EUR" decimals="-5" scale="6" ${o}>${v}</ix:nonFraction>`;

const HTML = `<html xmlns:ix="http://www.xbrl.org/2013/inlineXBRL"><body>
<ix:header><ix:resources>
 ${ctx("D24", duree("2024-01-01", "2024-12-31"))}
 ${ctx("D23", duree("2023-01-01", "2023-12-31"))}
 ${ctx("I24", "<xbrli:instant>2024-12-31</xbrli:instant>")}
 ${ctx("I23", "<xbrli:instant>2023-12-31</xbrli:instant>")}
 ${ctx("D26", duree("2026-01-01", "2026-12-31"))}
 ${ctx("SEG", duree("2024-01-01", "2024-12-31"), '<xbrli:segment><xbrldi:explicitMember dimension="ifrs-full:SegmentsAxis">x:Europe</xbrldi:explicitMember></xbrli:segment>')}
 <xbrli:unit id="EUR"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit>
</ix:resources></ix:header>
<table>
<tr><td>Chiffre d'affaires</td><td>${nf("ifrs-full:Revenue", "D24", "1&#160;234,5", 'format="ixt:num-comma-decimal"')}</td><td>${nf("ifrs-full:Revenue", "D23", "1 000,0", 'format="ixt:num-comma-decimal"')}</td></tr>
<tr><td>Segment Europe</td><td>${nf("ifrs-full:Revenue", "SEG", "999", 'format="ixt:num-comma-decimal"')}</td></tr>
<tr><td>EBIT</td><td><span>${nf("ifrs-full:ProfitLossFromOperatingActivities", "D24", "150.5", 'format="ixt:num-dot-decimal"')}</span></td></tr>
<tr><td>Résultat net</td><td>${nf("ifrs-full:ProfitLoss", "D24", "(100.0)", 'sign="-"')}</td></tr>
<tr><td>Dotations</td><td>${nf("ifrs-full:DepreciationAndAmortisationExpense", "D24", "50")}</td></tr>
<tr><td>Actif</td><td>${nf("ifrs-full:Assets", "I24", "2,000")}</td><td>${nf("ifrs-full:Assets", "I23", "1,800")}</td></tr>
<tr><td>Passif courant</td><td>${nf("ifrs-full:CurrentLiabilities", "I24", "500")}</td></tr>
<tr><td>Trésorerie</td><td>${nf("ifrs-full:CashAndCashEquivalents", "I24", "200")}</td><td>${nf("ifrs-full:CashAndCashEquivalents", "I23", "150")}</td></tr>
<tr><td>Résultat net N-1</td><td>${nf("ifrs-full:ProfitLoss", "D23", "80")}</td></tr>
<tr><td>Emprunts</td><td>${nf("ifrs-full:Borrowings", "I24", "600")}</td></tr>
<tr><td>Flux op</td><td>${nf("ifrs-full:CashFlowsFromUsedInOperatingActivities", "D24", "180")}</td></tr>
<tr><td>Capex corp</td><td>${nf("ifrs-full:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities", "D24", "60")}</td></tr>
<tr><td>Capex incorp</td><td>${nf("ifrs-full:PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities", "D24", "20")}</td></tr>
<tr><td>Actions</td><td><ix:nonFraction name="ifrs-full:NumberOfSharesOutstanding" contextRef="I24" unitRef="shares" decimals="0" scale="0">1 000 000</ix:nonFraction></td></tr>
<tr><td>Nil</td><td><ix:nonFraction name="ifrs-full:Equity" contextRef="I24" unitRef="EUR" xsi:nil="true"/></td></tr>
</table></body></html>`;

describe("versCentimes", () => {
  it("applique l'échelle sans passer par les flottants", () => {
    expect(versCentimes("1234.5", 6)).toBe(123_450_000_000);
    expect(versCentimes("0.07", 0)).toBe(7);
    expect(versCentimes("12", 3)).toBe(1_200_000);
    expect(versCentimes("1.005", 0)).toBe(101); // arrondi au centime
  });
});

describe("lireEsef", () => {
  const r = lireEsef(HTML);
  const n = r.exercices.find((e) => e.exercice === 2024)!;
  const p = r.exercices.find((e) => e.exercice === 2023)!;

  it("trouve les deux exercices, le plus récent en premier", () => {
    expect(r.exercices.map((e) => e.exercice)).toEqual([2024, 2023]);
    expect(r.devise).toBe("EUR");
  });
  it("lit le compte de résultat (virgule décimale, échelle en millions)", () => {
    expect(n.chiffreAffaires).toBe(1_234_500_000_00);
    expect(p.chiffreAffaires).toBe(1_000_000_000_00);
    expect(n.resultatExploitation).toBe(150_500_000_00);
    expect(n.dotationsAmortissements).toBe(50_000_000_00);
  });
  it("ignore les faits dimensionnels (segments)", () => {
    expect(n.chiffreAffaires).not.toBe(999_000_000_00);
  });
  it("applique le signe et les parenthèses", () => {
    expect(n.resultatNet).toBe(-100_000_000_00);
  });
  it("lit le bilan à la date de clôture, y compris les séparateurs de milliers", () => {
    expect(n.totalActif).toBe(2_000_000_000_00);
    expect(p.totalActif).toBe(1_800_000_000_00);
    expect(n.passifCourant).toBe(500_000_000_00);
    expect(n.tresorerie).toBe(200_000_000_00);
    expect(n.detteFinanciere).toBe(600_000_000_00);
  });
  it("lit les flux et additionne les investissements", () => {
    expect(n.fluxOperationnel).toBe(180_000_000_00);
    expect(n.investissements).toBe(80_000_000_00);
  });
  it("lit le nombre d'actions sans le multiplier par 100", () => {
    expect(n.nombreActions).toBe(1_000_000);
  });
  it("laisse absent ce qui est nil ou introuvable", () => {
    expect(n.capitauxPropres).toBeUndefined();
    expect(n.dividendesVerses).toBeUndefined();
    expect(r.manquants).toContain("capitauxPropres");
  });
  it("ignore une période annuelle sans chiffres (exercice parasite)", () => {
    expect(r.exercices.some((e) => e.exercice === 2026)).toBe(false);
  });
  it("additionne les morceaux de la dette quand le total n'existe pas, sans double compte", () => {
    const morceaux = HTML.replace(nf("ifrs-full:Borrowings", "I24", "600"),
      nf("ifrs-full:LongtermBorrowings", "I24", "400") + nf("ifrs-full:CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", "I24", "150"));
    expect(lireEsef(morceaux).exercices[0]!.detteFinanciere).toBe(550_000_000_00);
    const les_deux = HTML.replace(nf("ifrs-full:Borrowings", "I24", "600"),
      nf("ifrs-full:Borrowings", "I24", "600") + nf("ifrs-full:LongtermBorrowings", "I24", "400"));
    expect(lireEsef(les_deux).exercices[0]!.detteFinanciere).toBe(600_000_000_00);
  });
  it("signale un fichier sans aucun fait", () => {
    expect(() => lireEsef("<html><body>rien</body></html>")).toThrow(/ESEF/);
  });
});

describe("chiffres complémentaires de l'ESEF", () => {
  const html = `<html xmlns:ix="http://www.xbrl.org/2013/inlineXBRL"><body><ix:header><ix:resources>
 ${ctx("D24", duree("2024-01-01", "2024-12-31"))}
 ${ctx("I24", "<xbrli:instant>2024-12-31</xbrli:instant>")}
 <xbrli:unit id="EUR"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit></ix:resources></ix:header>
 ${nf("ifrs-full:Revenue", "D24", "1000")}${nf("ifrs-full:ProfitLoss", "D24", "100")}${nf("ifrs-full:Assets", "I24", "2000")}
 ${nf("ifrs-full:Goodwill", "I24", "400")}
 ${nf("ifrs-full:CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", "I24", "150")}
 ${nf("ifrs-full:LongtermBorrowings", "I24", "450")}
 ${nf("ifrs-full:CurrentLeaseLiabilities", "I24", "30")}${nf("ifrs-full:NoncurrentLeaseLiabilities", "I24", "170")}
 <ix:nonFraction name="ifrs-full:NumberOfSharesIssued" contextRef="I24" unitRef="shares" decimals="0" scale="0">500 000 000</ix:nonFraction>
 </body></html>`;
  const r = lireEsef(html).exercices[0]!;
  it("lit écarts d'acquisition, dette courte et dettes locatives (additionnées)", () => {
    expect(r.ecartsAcquisition).toBe(400_000_000_00);
    expect(r.detteCourte).toBe(150_000_000_00);
    expect(r.dettesLocatives).toBe(200_000_000_00);
    expect(r.detteFinanciere).toBe(600_000_000_00);
  });
  it("lit le nombre d'actions émises comme un compte, pas en centimes", () => {
    expect(r.nombreActions).toBe(500_000_000);
  });
  it("ne signale pas comme manquants les chiffres facultatifs (effectifs, etc.)", () => {
    const m = lireEsef(html).manquants;
    expect(m).not.toContain("effectifs");
    expect(m).not.toContain("detteCourte");
    expect(m).toContain("resultatExploitation");
  });
});

