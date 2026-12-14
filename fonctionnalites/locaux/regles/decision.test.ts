import { chargerBatimentsV1, chargerParametresV1 } from "@kapital/content";
import { describe, expect, it } from "vitest";
import { BATIMENT_PAR_DEFAUT, decisionLocation } from "./decision.js";

const CATALOGUE = chargerBatimentsV1();
const PARAMS = chargerParametresV1();

function demande(o: Partial<Parameters<typeof decisionLocation>[0]> = {}): Parameters<typeof decisionLocation>[0] {
  return { mode: "louer", batimentId: "petit_atelier", ville: "petite", etapeEntreprise: 2, catalogue: CATALOGUE, params: PARAMS, ...o };
}

function ok(r: ReturnType<typeof decisionLocation>) {
  if (!r.ok) throw new Error(`refus inattendu : ${r.code} ${r.message}`);
  return r;
}

describe("decisionLocation : que veut-on louer ou acheter ?", () => {
  it("louer un atelier en petite ville : prix du catalogue, verrou louer_atelier, 2 postes de départ", () => {
    const d = ok(decisionLocation(demande()));
    expect(d.categorie).toBe("atelier");
    expect(d.ville).toBe("petite");
    expect(d.verrou).toBe("louer_atelier");
    expect(d.prix).toEqual({ loyerMensuel: 90_000, chargesMensuelles: 15_000, prixAchat: 11_000_000, amenagement: 400_000 });
    expect(d.nombreMachines).toBe(2);
  });

  it("acheter : verrou achat_local", () => {
    expect(ok(decisionLocation(demande({ mode: "acheter" }))).verrou).toBe("achat_local");
  });

  it("sans bâtiment ni ville dans la demande : le petit atelier en petite ville (anciens appels)", () => {
    const d = ok(decisionLocation(demande({ batimentId: undefined, ville: undefined })));
    expect(d.batiment.id).toBe(BATIMENT_PAR_DEFAUT);
    expect(d.ville).toBe("petite");
  });

  it("grande ville : loyer, charges et prix × 1,6, aménagement inchangé", () => {
    const d = ok(decisionLocation(demande({ batimentId: "petit_atelier", ville: "grande" })));
    expect(d.prix).toEqual({ loyerMensuel: 144_000, chargesMensuelles: 24_000, prixAchat: 17_600_000, amenagement: 400_000 });
  });

  it("la grande usine se loue à l'étape 2 : catégorie usine, 2 postes de départ", () => {
    const d = ok(decisionLocation(demande({ batimentId: "grande_usine" })));
    expect(d.categorie).toBe("usine");
    expect(d.prix.loyerMensuel).toBe(480_000);
    expect(d.nombreMachines).toBe(2);
  });

  it("un bureau n'a aucun poste de départ", () => {
    const d = ok(decisionLocation(demande({ batimentId: "petit_bureau" })));
    expect(d.categorie).toBe("bureau");
    expect(d.nombreMachines).toBe(0);
  });

  it("refuse un local inconnu", () => {
    expect(decisionLocation(demande({ batimentId: "chateau" }))).toMatchObject({ ok: false, code: "batiment_inconnu", status: 400 });
    expect(decisionLocation(demande({ batimentId: 42 }))).toMatchObject({ ok: false, code: "batiment_inconnu" });
  });

  it("le magasin (boutique) ne passe pas par cette action : renvoi vers l'écran Magasin", () => {
    const r = decisionLocation(demande({ batimentId: "boutique_quartier_createurs" }));
    expect(r).toMatchObject({ ok: false, code: "magasin_ailleurs", status: 400 });
    expect(!r.ok && r.message).toMatch(/magasin/i);
  });

  it("refuse une ville inconnue", () => {
    expect(decisionLocation(demande({ ville: "lyon" }))).toMatchObject({ ok: false, code: "ville_invalide", status: 400 });
  });

  it("refuse un local pas encore débloqué, avec l'étape à atteindre", () => {
    const r = decisionLocation(demande({ batimentId: "plateau_bureaux", etapeEntreprise: 2 }));
    expect(r).toMatchObject({ ok: false, code: "etape_insuffisante", status: 403 });
    expect(!r.ok && r.message).toMatch(/étape 3/);
  });
});
