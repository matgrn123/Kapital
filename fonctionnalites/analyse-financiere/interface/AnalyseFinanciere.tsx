"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { creerClientNavigateur } from "../../../apps/web/lib/supabase/client";
import { evaluerGrille, LIBELLES_INDICATEURS, INDICATEURS_EN_MULTIPLE, type Critere, type IndicateurId, type Indicateurs } from "../regles/grille";
import { ecartAuSecteur, multiplesSecteur, resumeDirigeants, type Concurrent, type OperationDirigeant } from "../regles/notes";
import { calculerRatios } from "../regles/ratios";
import { historique, type FormatRatio, type Tendance } from "../regles/historique";
import { CLES_CHIFFRES, CLES_COMPTES, LIBELLES_CHIFFRES, type ChiffresExercice, type CleChiffre } from "../regles/types";
import { dcfFourchette, multiples, type HypothesesDcf } from "../regles/valorisation";
import { analyseACompleter, type AnalyseStockee } from "../serveur/schema";

export type DonneesAnalyse = {
  userId: string;
  societes: Array<{ id: string; nom: string; ticker: string | null }>;
  documents: Array<{ id: string; societe_id: string; exercice: number; type: string; nom_fichier: string; sha256: string }>;
  chiffres: Array<{ societe_id: string; exercice: number; source: "esef" | "manuel"; chiffres: Record<string, number> }>;
  cours: Array<{ societe_id: string; date_cours: string; cours_centimes: number }>;
  analyses: Array<{ document_id: string; resultat: AnalyseStockee }>;
  depenseMois: number;
  plafond: number;
  criteres: Critere[];
  hypothesesDcf: Record<string, number>;
  notes: Array<{ societe_id: string; concurrents: Concurrent[]; dirigeants: OperationDirigeant[]; chiffres_texte: { partPremierClient?: { valeur: number; page: number; exercice: number } } }>;
  mois: string;
};

const ONGLETS = ["Documents", "Chiffres", "Comparaison", "Valorisation", "Grille", "Budget IA"] as const;
type Onglet = (typeof ONGLETS)[number];

const champ = "rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm";
const bouton = "rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium hover:bg-black/5 disabled:opacity-50";
const principal = "rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50";

const eur = (c: number) => (c / 100).toLocaleString("fr-FR", { maximumFractionDigits: 0 });
const usd = (c: number) => `${(c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`);
const mult = (x: number | null) => (x === null ? "—" : `${x.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}x`);
const decimal = (t: string) => Number.parseFloat(t.replace(/\s/g, "").replace(",", "."));

async function appeler(url: string, methode: string, corps?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch(url, { method: methode, headers: { "content-type": "application/json" }, body: corps === undefined ? undefined : JSON.stringify(corps) });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: r.ok, data };
}

export function AnalyseFinanciere({ donnees }: { donnees: DonneesAnalyse }) {
  const [onglet, setOnglet] = useState<Onglet>("Documents");
  const [message, setMessage] = useState<string | null>(null);
  const router = useRouter();
  const rafraichir = () => router.refresh();

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-1 border-b border-line pb-2" aria-label="Sections">
        {ONGLETS.map((o) => (
          <button key={o} type="button" onClick={() => setOnglet(o)} aria-current={onglet === o}
            className={`rounded-lg px-3 py-1.5 text-sm ${onglet === o ? "bg-ink font-semibold text-white" : "text-muted hover:bg-black/5"}`}>
            {o}
          </button>
        ))}
      </nav>
      {message && <p role="status" className="rounded-lg bg-black/5 px-3 py-2 text-sm">{message}</p>}
      {onglet === "Documents" && <Documents d={donnees} dire={setMessage} rafraichir={rafraichir} />}
      {onglet === "Chiffres" && <Chiffres d={donnees} dire={setMessage} rafraichir={rafraichir} />}
      {onglet === "Comparaison" && <Comparaison d={donnees} />}
      {onglet === "Valorisation" && <Valorisation d={donnees} dire={setMessage} rafraichir={rafraichir} />}
      {onglet === "Grille" && <Grille d={donnees} dire={setMessage} rafraichir={rafraichir} />}
      {onglet === "Budget IA" && <Budget d={donnees} dire={setMessage} rafraichir={rafraichir} />}
    </div>
  );
}

type Props = { d: DonneesAnalyse; dire: (m: string | null) => void; rafraichir: () => void };

function chiffresDe(d: DonneesAnalyse, societeId: string): ChiffresExercice[] {
  return d.chiffres
    .filter((c) => c.societe_id === societeId)
    .map((c) => ({ ...c.chiffres, exercice: c.exercice, source: c.source }) as ChiffresExercice)
    .sort((a, b) => b.exercice - a.exercice);
}

function SelectSociete({ d, valeur, onChange }: { d: DonneesAnalyse; valeur: string; onChange: (v: string) => void }) {
  return (
    <select className={champ} value={valeur} onChange={(e) => onChange(e.target.value)} aria-label="Société">
      <option value="">— société —</option>
      {d.societes.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
    </select>
  );
}

/* ------------------------------------------------------------ Documents */

async function sha256(fichier: File): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await fichier.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function Documents({ d, dire, rafraichir }: Props) {
  const [nom, setNom] = useState("");
  const [societeId, setSocieteId] = useState(d.societes[0]?.id ?? "");
  const [exercice, setExercice] = useState(String(new Date().getFullYear() - 1));
  const [type, setType] = useState<"deu" | "esef">("deu");
  const [fichier, setFichier] = useState<File | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [estimation, setEstimation] = useState<{ documentId: string; texte: string; relancer: boolean } | null>(null);

  async function creerSociete() {
    if (!nom.trim()) return;
    const r = await appeler("/api/analyse-financiere/societe", "POST", { nom });
    if (!r.ok) return dire(String(r.data.error ?? "Création impossible."));
    setNom(""); setSocieteId(String(r.data.id)); dire(null); rafraichir();
  }

  async function deposer() {
    if (!fichier || !societeId) return dire("Choisissez une société et un fichier.");
    setOccupe(true); dire(null);
    try {
      const hash = await sha256(fichier);
      const ext = /\.(pdf|xhtml|html|htm)$/i.exec(fichier.name)?.[1]?.toLowerCase() ?? (type === "deu" ? "pdf" : "html");
      const chemin = `${d.userId}/${hash}.${ext}`;
      const { error } = await creerClientNavigateur().storage.from("analyse-financiere").upload(chemin, fichier, { upsert: true, contentType: fichier.type || undefined });
      if (error) return dire(`Envoi du fichier impossible : ${error.message}`);
      const r = await appeler("/api/analyse-financiere/document", "POST", { societeId, exercice: Number(exercice), type, chemin, nomFichier: fichier.name, sha256: hash, tailleOctets: fichier.size });
      if (!r.ok) return dire(String(r.data.error ?? "Classement impossible."));
      if (type === "esef") {
        const e = await appeler("/api/analyse-financiere/lire-esef", "POST", { documentId: r.data.id });
        if (!e.ok) return dire(String(e.data.error ?? "Lecture ESEF impossible."));
        const manquants = (e.data.manquants as string[] | undefined) ?? [];
        dire(`ESEF lu (exercices ${(e.data.exercices as number[]).join(", ")}).${manquants.length ? ` Chiffres absents, à saisir à la main : ${manquants.map((m) => LIBELLES_CHIFFRES[m as CleChiffre] ?? m).join(", ")}.` : ""}`);
      } else dire("DEU déposé.");
      setFichier(null); rafraichir();
    } finally { setOccupe(false); }
  }

  async function analyser(documentId: string, confirmer: boolean, relancer = false) {
    setOccupe(true); dire(null);
    const r = await appeler("/api/analyse-financiere/analyser", "POST", { documentId, confirmer, relancer });
    setOccupe(false);
    if (r.data.besoinConfirmation) {
      setEstimation({ documentId, relancer, texte: `${r.data.pagesEnvoyees} pages utiles seront envoyées à l'IA, coût estimé ${usd(Number(r.data.estimationCentimesUsd))} (ce mois : ${usd(Number(r.data.depenseMois))} sur ${usd(Number(r.data.plafond))}).` });
      return;
    }
    setEstimation(null);
    if (!r.ok) return dire(String(r.data.error ?? "Analyse impossible."));
    dire(r.data.deja ? "Analyse déjà faite pour ce document : aucun coût." : `Analyse terminée, coût ${usd(Number(r.data.coutCentimes))}.`);
    rafraichir();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <input className={champ} placeholder="Nouvelle société (ex. Hermès)" value={nom} onChange={(e) => setNom(e.target.value)} />
        <button className={bouton} type="button" onClick={creerSociete}>Ajouter la société</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
        <SelectSociete d={d} valeur={societeId} onChange={setSocieteId} />
        <input className={`${champ} w-24`} inputMode="numeric" value={exercice} onChange={(e) => setExercice(e.target.value)} aria-label="Exercice" />
        <select className={champ} value={type} onChange={(e) => setType(e.target.value as "deu" | "esef")} aria-label="Type de fichier">
          <option value="deu">DEU (PDF ou HTML)</option>
          <option value="esef">ESEF (xHTML, filings.xbrl.org)</option>
        </select>
        <input type="file" accept={type === "deu" ? ".pdf,application/pdf,.html,.xhtml,.htm" : ".html,.xhtml,.htm"} onChange={(e) => setFichier(e.target.files?.[0] ?? null)} aria-label="Fichier" />
        <button className={principal} type="button" disabled={occupe || !fichier} onClick={deposer}>{occupe ? "En cours…" : "Déposer"}</button>
      </div>
      {estimation && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-black/5 p-3 text-sm">
          <span>{estimation.texte}</span>
          <button className={principal} type="button" disabled={occupe} onClick={() => analyser(estimation.documentId, true, estimation.relancer)}>Lancer l'analyse</button>
          <button className={bouton} type="button" onClick={() => setEstimation(null)}>Annuler</button>
        </div>
      )}
      {d.societes.length === 0 && <p className="text-sm text-muted">Aucune société pour l'instant. Ajoutez-en une, puis déposez son DEU et, si vous l'avez, son fichier ESEF.</p>}
      {d.societes.map((s) => (
        <section key={s.id} className="space-y-2">
          <h3 className="font-semibold">{s.nom}</h3>
          {d.documents.filter((x) => x.societe_id === s.id).map((doc) => {
            const analyse = d.analyses.find((a) => a.document_id === doc.id)?.resultat;
            return (
              <div key={doc.id} className="rounded-lg border border-line p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{doc.exercice} · {doc.type === "deu" ? "DEU" : "ESEF"}</span>
                  <span className="text-muted">{doc.nom_fichier}</span>
                  {doc.type === "deu" && !analyse && <button className={bouton} type="button" disabled={occupe} onClick={() => analyser(doc.id, false)}>Analyser le texte</button>}
                  {doc.type === "deu" && analyse && analyseACompleter(analyse) && <button className={bouton} type="button" disabled={occupe} onClick={() => analyser(doc.id, false, true)}>Compléter l'analyse (nouvelles rubriques)</button>}
                </div>
                {analyse && <ResultatTexte a={analyse} />}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function ResultatTexte({ a }: { a: AnalyseStockee }) {
  const bloc = (titre: string, l: Array<{ texte: string; page: number }> | undefined) => !l ? null : (
    <div>
      <h4 className="mt-2 font-medium">{titre}</h4>
      {l.length === 0 ? <p className="text-muted">Rien de cité dans les pages envoyées.</p> : <ul className="list-disc pl-5">{l.map((x, i) => <li key={i}>{x.texte} <span className="text-muted">(p. {x.page})</span></li>)}</ul>}
    </div>
  );
  return (
    <div>
      {bloc("Modèle économique", a.modeleEconomique)}
      {bloc("Stratégie", a.strategie)}
      {bloc("Risques", a.risques)}
      {bloc("Concurrents cités", a.concurrents.map((c) => ({ texte: c.nom, page: c.page })))}
      {bloc("Concentration clients, fournisseurs, pays", a.concentration)}
      {bloc("Pouvoir de fixation des prix", a.prix)}
      {bloc("Gouvernance et actionnariat", a.gouvernance)}
      {bloc("Hors bilan et litiges", a.horsBilanLitiges)}
      {bloc("Objectifs de la direction", a.objectifsDirection)}
      {bloc("Répartition géographique et par activité", a.repartition)}
      {bloc("Dette : échéances, taux, covenants", a.detteEcheances)}
    </div>
  );
}

/* --------------------------------------------------------------- Chiffres */

function Chiffres({ d, dire, rafraichir }: Props) {
  const [societeId, setSocieteId] = useState(d.societes[0]?.id ?? "");
  const [exercice, setExercice] = useState(String(new Date().getFullYear() - 1));
  const [saisie, setSaisie] = useState<Record<string, string>>({});
  const lignes = societeId ? chiffresDe(d, societeId) : [];

  async function enregistrer() {
    const chiffres: Record<string, number> = {};
    for (const cle of CLES_CHIFFRES) {
      const t = saisie[cle];
      if (!t?.trim()) continue;
      const v = decimal(t);
      if (!Number.isFinite(v)) return dire(`Nombre illisible : ${LIBELLES_CHIFFRES[cle]}`);
      chiffres[cle] = CLES_COMPTES.includes(cle) ? Math.round(v) : Math.round(v * 100);
    }
    const r = await appeler("/api/analyse-financiere/chiffres-manuels", "POST", { societeId, exercice: Number(exercice), chiffres });
    dire(r.ok ? "Chiffres enregistrés." : String(r.data.error ?? "Enregistrement impossible."));
    if (r.ok) { setSaisie({}); rafraichir(); }
  }

  return (
    <div className="space-y-4">
      <SelectSociete d={d} valeur={societeId} onChange={setSocieteId} />
      {lignes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1">Montants en euros</th>{lignes.map((l) => <th key={l.exercice} className="px-2 text-right">{l.exercice} <span className="text-xs">({l.source})</span></th>)}</tr></thead>
            <tbody>
              {CLES_CHIFFRES.map((cle) => (
                <tr key={cle} className="border-t border-line">
                  <td className="py-1">{LIBELLES_CHIFFRES[cle]}</td>
                  {lignes.map((l) => <td key={l.exercice} className="px-2 text-right tabular-nums">{l[cle] === undefined ? "—" : CLES_COMPTES.includes(cle) ? l[cle]!.toLocaleString("fr-FR") : eur(l[cle]!)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="rounded-lg border border-line p-3">
        <summary className="cursor-pointer text-sm font-medium">Saisie manuelle (sans fichier ESEF)</summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input className={champ} inputMode="numeric" value={exercice} onChange={(e) => setExercice(e.target.value)} aria-label="Exercice" />
          {CLES_CHIFFRES.map((cle) => (
            <label key={cle} className="flex items-center justify-between gap-2 text-sm">
              <span>{LIBELLES_CHIFFRES[cle]}{CLES_COMPTES.includes(cle) ? "" : " (€)"}</span>
              <input className={`${champ} w-36 text-right`} inputMode="decimal" value={saisie[cle] ?? ""} onChange={(e) => setSaisie({ ...saisie, [cle]: e.target.value })} />
            </label>
          ))}
        </div>
        <button className={`${principal} mt-3`} type="button" disabled={!societeId} onClick={enregistrer}>Enregistrer</button>
      </details>
    </div>
  );
}

/* ------------------------------------------------------------ Comparaison */

function Comparaison({ d }: { d: DonneesAnalyse }) {
  const lignes = d.societes.map((s) => {
    const ex = chiffresDe(d, s.id);
    return { s, exercice: ex[0]?.exercice, r: ex[0] ? calculerRatios(ex[0], ex.find((e) => e.exercice === ex[0]!.exercice - 1)) : null };
  }).filter((l) => l.r);
  if (lignes.length === 0) return <p className="text-sm text-muted">Aucun chiffre pour l'instant : déposez un ESEF ou saisissez les chiffres clés.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-muted"><th className="py-1">Société</th><th>Exercice</th><th className="text-right">Marge op.</th><th className="text-right">Marge EBITDA</th><th className="text-right">Marge nette</th><th className="text-right">Croissance CA</th><th className="text-right">Dette nette / EBITDA</th><th className="text-right">ROCE</th></tr></thead>
        <tbody>
          {lignes.map(({ s, exercice, r }) => (
            <tr key={s.id} className="border-t border-line tabular-nums">
              <td className="py-1 font-medium">{s.nom}</td><td>{exercice}</td>
              <td className="text-right">{pct(r!.margeOperationnelle)}</td><td className="text-right">{pct(r!.margeEbitda)}</td><td className="text-right">{pct(r!.margeNette)}</td>
              <td className="text-right">{pct(r!.croissanceCa)}</td><td className="text-right">{mult(r!.detteNetteSurEbitda)}</td><td className="text-right">{pct(r!.roce)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">« — » : donnée absente ou ratio sans sens (diviseur nul ou négatif). La croissance demande l'exercice précédent.</p>
      <div className="mt-6 space-y-6">
        {d.societes.map((s) => <HistoriqueSociete key={s.id} nom={s.nom} exercices={chiffresDe(d, s.id)} />)}
      </div>
    </div>
  );
}

const FLECHES: Record<Exclude<Tendance, null>, string> = { hausse: "↗ hausse", baisse: "↘ baisse", stable: "→ stable" };

function formater(v: number | null, f: FormatRatio): string {
  if (v === null) return "—";
  return f === "pct" ? pct(v) : f === "mult" ? mult(v) : eur(v);
}

function HistoriqueSociete({ nom, exercices }: { nom: string; exercices: ChiffresExercice[] }) {
  if (exercices.length < 2) return null;
  const h = historique(exercices, 5);
  return (
    <div>
      <h3 className="font-semibold">{nom} : historique sur {h.exercices.length} exercices</h3>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-muted"><th className="py-1">Ratio</th>{h.exercices.map((e) => <th key={e} className="px-2 text-right">{e}</th>)}<th className="px-2 text-right">Sens</th></tr></thead>
        <tbody>
          {h.lignes.map((l) => (
            <tr key={l.cle} className="border-t border-line tabular-nums">
              <td className="py-1">{l.libelle}</td>
              {l.valeurs.map((v, i) => <td key={h.exercices[i]} className="px-2 text-right">{formater(v, l.format)}</td>)}
              <td className="px-2 text-right text-muted">{l.tendance ? FLECHES[l.tendance] : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted">Chaque fichier ESEF apporte deux exercices : déposez un fichier par année pour remonter jusqu'à cinq ans. Le sens indique une évolution, pas un jugement.</p>
    </div>
  );
}

/* ----------------------------------------------------------- Valorisation */

function Valorisation({ d, dire, rafraichir }: Props) {
  const [societeId, setSocieteId] = useState(d.societes[0]?.id ?? "");
  const [cours, setCours] = useState("");
  const h0 = d.hypothesesDcf;
  const [hyp, setHyp] = useState({ croissance: String(h0.croissance ?? 5), taux: String(h0.taux ?? 9), terminale: String(h0.terminale ?? 2), annees: String(h0.annees ?? 5), ecartCroissance: String(h0.ecartCroissance ?? 2), ecartTaux: String(h0.ecartTaux ?? 1) });
  const ex = societeId ? chiffresDe(d, societeId) : [];
  const dernier = ex[0];
  const dernierCours = d.cours.find((c) => c.societe_id === societeId);
  const m = dernier && dernierCours ? multiples(dernier, dernierCours.cours_centimes) : null;
  const fcf = dernier?.fluxOperationnel !== undefined && dernier.investissements !== undefined ? dernier.fluxOperationnel - dernier.investissements : null;
  const fourchette = useMemo(() => {
    if (!dernier || fcf === null || !dernier.nombreActions || dernier.detteFinanciere === undefined || dernier.tresorerie === undefined) return null;
    const h: HypothesesDcf = { fluxBase: fcf, croissance: decimal(hyp.croissance) / 100, tauxActualisation: decimal(hyp.taux) / 100, croissanceTerminale: decimal(hyp.terminale) / 100, annees: Math.round(decimal(hyp.annees)), detteNette: dernier.detteFinanciere - dernier.tresorerie, nombreActions: dernier.nombreActions };
    return dcfFourchette(h, { croissance: decimal(hyp.ecartCroissance) / 100, taux: decimal(hyp.ecartTaux) / 100 });
  }, [dernier, fcf, hyp]);

  async function enregistrerCours() {
    const v = decimal(cours);
    if (!societeId || !(v > 0)) return dire("Saisissez un cours valide.");
    const r = await appeler("/api/analyse-financiere/cours", "POST", { societeId, dateCours: new Date().toISOString().slice(0, 10), coursCentimes: Math.round(v * 100) });
    dire(r.ok ? "Cours enregistré." : String(r.data.error ?? "Enregistrement impossible."));
    if (r.ok) { setCours(""); rafraichir(); }
  }
  async function enregistrerHypotheses() {
    const r = await appeler("/api/analyse-financiere/reglages", "PUT", { hypothesesDcf: Object.fromEntries(Object.entries(hyp).map(([k, v]) => [k, decimal(v)])) });
    dire(r.ok ? "Hypothèses enregistrées." : "Enregistrement impossible.");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SelectSociete d={d} valeur={societeId} onChange={setSocieteId} />
        <input className={`${champ} w-32`} inputMode="decimal" placeholder="Cours (€)" value={cours} onChange={(e) => setCours(e.target.value)} />
        <button className={bouton} type="button" onClick={enregistrerCours}>Enregistrer le cours</button>
        {dernierCours && <span className="text-sm text-muted">Dernier cours : {(dernierCours.cours_centimes / 100).toLocaleString("fr-FR")} € au {dernierCours.date_cours}</span>}
      </div>
      {!dernier && <p className="text-sm text-muted">Choisissez une société qui a des chiffres.</p>}
      {dernier && !m && <p className="text-sm text-muted">Saisissez un cours (et le nombre d'actions dans les chiffres) pour calculer les multiples.</p>}
      {m && (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {[["PER", mult(m.per)], ["VE / EBIT", mult(m.veSurEbit)], ["VE / EBITDA", mult(m.veSurEbitda)], ["Rendement FCF", pct(m.rendementFcf)], ["Rendement dividende", pct(m.rendementDividende)]].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-line p-3"><dt className="text-muted">{k}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd></div>
          ))}
        </dl>
      )}
      <details open className="rounded-lg border border-line p-3">
        <summary className="cursor-pointer text-sm font-medium">DCF : hypothèses modifiables (%)</summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {([["croissance", "Croissance du FCF / an"], ["taux", "Taux d'actualisation"], ["terminale", "Croissance terminale"], ["annees", "Années (période explicite)"], ["ecartCroissance", "Écart de croissance (fourchette)"], ["ecartTaux", "Écart de taux (fourchette)"]] as const).map(([k, lib]) => (
            <label key={k} className="flex items-center justify-between gap-2 text-sm"><span>{lib}</span><input className={`${champ} w-20 text-right`} inputMode="decimal" value={hyp[k]} onChange={(e) => setHyp({ ...hyp, [k]: e.target.value })} /></label>
          ))}
        </div>
        <button className={`${bouton} mt-3`} type="button" onClick={enregistrerHypotheses}>Mémoriser ces hypothèses</button>
        {dernier && fcf !== null && fcf <= 0 && <p className="mt-3 text-sm">Le flux de trésorerie libre est négatif ou nul : le DCF ne s'applique pas.</p>}
        {fourchette && (
          <p className="mt-3 text-sm">
            Valeur par action, fourchette : <strong>{(fourchette.bas.valeurParAction / 100).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} € à {(fourchette.haut.valeurParAction / 100).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €</strong>
            {" "}(centrale : {(fourchette.central.valeurParAction / 100).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €). Estimation fondée sur vos hypothèses, pas une prévision.
          </p>
        )}
      </details>
    </div>
  );
}

/* ------------------------------------------------------------------ Grille */

const DEFAUT: Critere[] = [
  { id: "marge", indicateur: "margeOperationnelle", sens: "min", seuil: 0.1 },
  { id: "levier", indicateur: "detteNetteSurEbitda", sens: "max", seuil: 3 },
  { id: "roce", indicateur: "roce", sens: "min", seuil: 0.12 },
];

function Grille({ d, dire, rafraichir }: Props) {
  const [criteres, setCriteres] = useState<Critere[]>(d.criteres.length ? d.criteres : DEFAUT);
  const [societeId, setSocieteId] = useState(d.societes[0]?.id ?? "");
  const ex = societeId ? chiffresDe(d, societeId) : [];
  const dernier = ex[0];
  const resultat = useMemo(() => {
    if (!dernier) return null;
    const r = calculerRatios(dernier, ex.find((e) => e.exercice === dernier.exercice - 1));
    const cours = d.cours.find((c) => c.societe_id === societeId);
    const m = cours ? multiples(dernier, cours.cours_centimes) : null;
    const src = `${dernier.source === "esef" ? "ESEF" : "saisie manuelle"} ${dernier.exercice}`;
    const ind: Indicateurs = {
      margeOperationnelle: { valeur: r.margeOperationnelle, source: src }, margeEbitda: { valeur: r.margeEbitda, source: src },
      margeNette: { valeur: r.margeNette, source: src }, croissanceCa: { valeur: r.croissanceCa, source: src },
      detteNetteSurEbitda: { valeur: r.detteNetteSurEbitda, source: src }, roce: { valeur: r.roce, source: src },
      per: { valeur: m?.per ?? null, source: `${src}, cours saisi` }, veSurEbit: { valeur: m?.veSurEbit ?? null, source: `${src}, cours saisi` },
      rendementFcf: { valeur: m?.rendementFcf ?? null, source: `${src}, cours saisi` }, rendementDividende: { valeur: m?.rendementDividende ?? null, source: `${src}, cours saisi` },
      conversionResultat: { valeur: r.conversionResultat, source: src }, ecartsSurActif: { valeur: r.ecartsSurActif, source: src },
      detteCourteSurBrute: { valeur: r.detteCourteSurBrute, source: src }, couvertureDetteCourte: { valeur: r.couvertureDetteCourte, source: src },
      dilution: { valeur: r.dilution, source: src },
    };
    const n = d.notes.find((x) => x.societe_id === societeId);
    const pc = n?.chiffres_texte.partPremierClient;
    ind.partPremierClient = { valeur: pc?.valeur ?? null, source: pc ? `saisi, DEU ${pc.exercice} p. ${pc.page}` : "donnée absente" };
    const sect = multiplesSecteur(n?.concurrents ?? []);
    const srcSect = (x: { nombre: number } | null) => (x ? `${src}, médiane de ${x.nombre} concurrent(s) saisi(s)` : "médiane des concurrents absente");
    ind.perRelatifSecteur = { valeur: ecartAuSecteur(m?.per, sect.per?.mediane), source: srcSect(sect.per) };
    ind.veEbitRelatifSecteur = { valeur: ecartAuSecteur(m?.veSurEbit, sect.veSurEbit?.mediane), source: srcSect(sect.veSurEbit) };
    return evaluerGrille(criteres, ind);
  }, [criteres, dernier, ex, d.cours, d.notes, societeId]);

  async function memoriser() {
    const r = await appeler("/api/analyse-financiere/reglages", "PUT", { criteres });
    dire(r.ok ? "Grille mémorisée." : "Enregistrement impossible.");
    if (r.ok) rafraichir();
  }
  const maj = (i: number, p: Partial<Critere>) => setCriteres(criteres.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const affiche = (c: Critere) => (INDICATEURS_EN_MULTIPLE.has(c.indicateur) ? c.seuil : c.seuil * 100);
  const range = (c: Critere, v: number) => (INDICATEURS_EN_MULTIPLE.has(c.indicateur) ? v : v / 100);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {criteres.map((c, i) => (
          <div key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
            <select className={champ} value={c.indicateur} onChange={(e) => maj(i, { indicateur: e.target.value as IndicateurId })} aria-label="Indicateur">
              {(Object.keys(LIBELLES_INDICATEURS) as IndicateurId[]).map((k) => <option key={k} value={k}>{LIBELLES_INDICATEURS[k]}</option>)}
            </select>
            <select className={champ} value={c.sens} onChange={(e) => maj(i, { sens: e.target.value as "min" | "max" })} aria-label="Sens"><option value="min">au moins</option><option value="max">au plus</option></select>
            <input className={`${champ} w-24 text-right`} inputMode="decimal" value={Number.isFinite(affiche(c)) ? affiche(c) : ""} onChange={(e) => { const v = decimal(e.target.value); if (Number.isFinite(v)) maj(i, { seuil: range(c, v) }); }} aria-label="Seuil" />
            <span className="text-muted">{INDICATEURS_EN_MULTIPLE.has(c.indicateur) ? "x" : "%"}</span>
            <button className={bouton} type="button" onClick={() => setCriteres(criteres.filter((_, j) => j !== i))}>Retirer</button>
          </div>
        ))}
        <div className="flex gap-2">
          <button className={bouton} type="button" onClick={() => setCriteres([...criteres, { id: `c${Date.now()}`, indicateur: "margeNette", sens: "min", seuil: 0.05 }])}>Ajouter un critère</button>
          <button className={principal} type="button" onClick={memoriser}>Mémoriser la grille</button>
        </div>
      </div>
      <SelectSociete d={d} valeur={societeId} onChange={setSocieteId} />
      {resultat && (
        <div className="grid gap-3 sm:grid-cols-3">
          <ListeArguments titre="Arguments pour" lignes={resultat.pour} />
          <ListeArguments titre="Arguments contre" lignes={resultat.contre} />
          <ListeArguments titre="Données absentes" lignes={resultat.inconnus} />
        </div>
      )}
      {resultat && (
        <ul className="text-sm">
          {resultat.lignes.map((l) => (
            <li key={l.critere.id} className="flex gap-2 border-t border-line py-1"><strong className="w-16">{l.statut === "passe" ? "Passe" : l.statut === "coince" ? "Coince" : "Inconnu"}</strong><span>{l.phrase}</span></li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">La grille liste des arguments, elle ne dit pas d'acheter ou de vendre. La décision reste la vôtre.</p>
      {societeId && <NotesSociete key={societeId} d={d} societeId={societeId} dire={dire} rafraichir={rafraichir} />}
    </div>
  );
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Saisies à la main pour une société : concurrents, dirigeants, part du premier client lue dans le DEU. */
function NotesSociete({ d, societeId, dire, rafraichir }: Props & { societeId: string }) {
  const n = d.notes.find((x) => x.societe_id === societeId);
  const [concurrents, setConcurrents] = useState<Concurrent[]>(n?.concurrents ?? []);
  const [dirigeants, setDirigeants] = useState<OperationDirigeant[]>(n?.dirigeants ?? []);
  const pc = n?.chiffres_texte.partPremierClient;
  const [client, setClient] = useState({ pct: pc ? String(pc.valeur * 100) : "", page: pc ? String(pc.page) : "", exercice: pc ? String(pc.exercice) : String(new Date().getFullYear() - 1) });
  const sect = multiplesSecteur(concurrents);
  const resume = resumeDirigeants(dirigeants, `${Number(aujourdhui().slice(0, 4)) - 1}${aujourdhui().slice(4)}`);
  const nombre = (t: string) => { const v = t.trim() === "" ? undefined : decimal(t); return v !== undefined && Number.isFinite(v) ? v : undefined; };

  async function enregistrer() {
    const valeur = nombre(client.pct);
    const page = nombre(client.page);
    const chiffresTexte = valeur === undefined ? {} : { partPremierClient: { valeur: valeur / 100, page: page ?? 0, exercice: Number(client.exercice) } };
    if (valeur !== undefined && !(page && page >= 1)) return dire("Part du premier client : indiquez la page du DEU où vous l'avez lue.");
    const r = await appeler("/api/analyse-financiere/notes", "PUT", { societeId, concurrents: concurrents.filter((c) => c.nom.trim()), dirigeants: dirigeants.filter((o) => o.nom.trim()), chiffresTexte });
    dire(r.ok ? "Notes enregistrées." : String(r.data.error ?? "Enregistrement impossible (la migration 0053 est-elle appliquée ?)."));
    if (r.ok) rafraichir();
  }
  const majC = (i: number, p: Partial<Concurrent>) => setConcurrents(concurrents.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const majD = (i: number, p: Partial<OperationDirigeant>) => setDirigeants(dirigeants.map((o, j) => (j === i ? { ...o, ...p } : o)));

  return (
    <details className="rounded-lg border border-line p-3" open={Boolean(n)}>
      <summary className="cursor-pointer text-sm font-medium">Notes saisies à la main pour cette société</summary>
      <div className="mt-3 space-y-5 text-sm">
        <section className="space-y-2">
          <h4 className="font-medium">Part du premier client (lue dans le DEU)</h4>
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${champ} w-20 text-right`} inputMode="decimal" placeholder="12" value={client.pct} onChange={(e) => setClient({ ...client, pct: e.target.value })} aria-label="Part du premier client en %" /><span>% du CA, page</span>
            <input className={`${champ} w-20 text-right`} inputMode="numeric" value={client.page} onChange={(e) => setClient({ ...client, page: e.target.value })} aria-label="Page du DEU" /><span>exercice</span>
            <input className={`${champ} w-24 text-right`} inputMode="numeric" value={client.exercice} onChange={(e) => setClient({ ...client, exercice: e.target.value })} aria-label="Exercice du DEU" />
          </div>
        </section>
        <section className="space-y-2">
          <h4 className="font-medium">Concurrents : multiples saisis à la main</h4>
          {concurrents.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input className={champ} placeholder="Nom" value={c.nom} onChange={(e) => majC(i, { nom: e.target.value })} aria-label="Concurrent" />
              <input className={`${champ} w-20 text-right`} inputMode="decimal" placeholder="PER" value={c.per ?? ""} onChange={(e) => majC(i, { per: nombre(e.target.value) })} aria-label="PER" />
              <input className={`${champ} w-24 text-right`} inputMode="decimal" placeholder="VE/EBIT" value={c.veSurEbit ?? ""} onChange={(e) => majC(i, { veSurEbit: nombre(e.target.value) })} aria-label="VE sur EBIT" />
              <input className={champ} type="date" value={c.date} onChange={(e) => majC(i, { date: e.target.value })} aria-label="Date de la source" />
              <button className={bouton} type="button" onClick={() => setConcurrents(concurrents.filter((_, j) => j !== i))}>Retirer</button>
            </div>
          ))}
          <button className={bouton} type="button" onClick={() => setConcurrents([...concurrents, { nom: "", date: aujourdhui() }])}>Ajouter un concurrent</button>
          <p className="text-xs text-muted">Médiane du secteur : PER {sect.per ? `${mult(sect.per.mediane)} (${sect.per.nombre} concurrents)` : "—"} · VE/EBIT {sect.veSurEbit ? `${mult(sect.veSurEbit.mediane)} (${sect.veSurEbit.nombre})` : "—"}. Elle sert aux critères « relatif à la médiane des concurrents ».</p>
        </section>
        <section className="space-y-2">
          <h4 className="font-medium">Opérations des dirigeants (déclarations AMF, saisies à la main)</h4>
          {dirigeants.map((o, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input className={champ} type="date" value={o.date} onChange={(e) => majD(i, { date: e.target.value })} aria-label="Date" />
              <input className={champ} placeholder="Dirigeant" value={o.nom} onChange={(e) => majD(i, { nom: e.target.value })} aria-label="Dirigeant" />
              <select className={champ} value={o.sens} onChange={(e) => majD(i, { sens: e.target.value as "achat" | "vente" })} aria-label="Sens"><option value="achat">achat</option><option value="vente">vente</option></select>
              <input className={`${champ} w-28 text-right`} inputMode="decimal" placeholder="Montant (€)" value={o.montantCentimes === undefined ? "" : o.montantCentimes / 100} onChange={(e) => { const v = nombre(e.target.value); majD(i, { montantCentimes: v === undefined ? undefined : Math.round(v * 100) }); }} aria-label="Montant en euros" />
              <input className={champ} placeholder="Note" value={o.note ?? ""} onChange={(e) => majD(i, { note: e.target.value || undefined })} aria-label="Note" />
              <button className={bouton} type="button" onClick={() => setDirigeants(dirigeants.filter((_, j) => j !== i))}>Retirer</button>
            </div>
          ))}
          <button className={bouton} type="button" onClick={() => setDirigeants([...dirigeants, { date: aujourdhui(), nom: "", sens: "achat" }])}>Ajouter une opération</button>
          <p className="text-xs text-muted">Sur 12 mois : {resume.achats} achat(s) ({eur(resume.montantAchatsCentimes)} €), {resume.ventes} vente(s) ({eur(resume.montantVentesCentimes)} €){resume.montantsManquants ? `, ${resume.montantsManquants} montant(s) inconnu(s)` : ""}. Simple décompte, sans conclusion.</p>
        </section>
        <button className={principal} type="button" onClick={enregistrer}>Enregistrer les notes</button>
      </div>
    </details>
  );
}

function ListeArguments({ titre, lignes }: { titre: string; lignes: ReadonlyArray<string> }) {
  return (
    <div className="rounded-lg border border-line p-3 text-sm"><h4 className="font-medium">{titre}</h4>
      {lignes.length === 0 ? <p className="text-muted">Aucun.</p> : <ul className="mt-1 list-disc pl-4">{lignes.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}

/* ------------------------------------------------------------------ Budget */

function Budget({ d, dire, rafraichir }: Props) {
  const [plafond, setPlafond] = useState(String(d.plafond / 100));
  const part = d.plafond > 0 ? Math.min(100, (d.depenseMois / d.plafond) * 100) : 100;
  async function enregistrer() {
    const v = decimal(plafond);
    if (!(v >= 0)) return dire("Plafond invalide.");
    const r = await appeler("/api/analyse-financiere/reglages", "PUT", { plafondMensuelCentimesUsd: Math.round(v * 100) });
    dire(r.ok ? "Plafond enregistré." : "Enregistrement impossible.");
    if (r.ok) rafraichir();
  }
  return (
    <div className="space-y-3 text-sm">
      <p>Mois {d.mois} : <strong>{usd(d.depenseMois)}</strong> dépensés sur {usd(d.plafond)}.</p>
      <div className="h-2 w-full max-w-md overflow-hidden rounded bg-black/10" role="progressbar" aria-valuenow={Math.round(part)} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-ink" style={{ width: `${part}%` }} /></div>
      <div className="flex items-center gap-2"><label>Plafond mensuel ($)</label><input className={`${champ} w-24 text-right`} inputMode="decimal" value={plafond} onChange={(e) => setPlafond(e.target.value)} /><button className={bouton} type="button" onClick={enregistrer}>Enregistrer</button></div>
      <p className="text-muted">Une analyse dépassant le plafond est bloquée. Une analyse déjà faite sur le même fichier (même empreinte) n'est jamais refacturée.</p>
    </div>
  );
}
