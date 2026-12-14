import { describe, expect, it } from "vitest";
import { htmlVersPages } from "./html-texte";

describe("DEU en HTML : découpage en pages", () => {
  it("coupe aux sauts de page CSS et numérote à partir de 1", () => {
    const html = `<html><body><div>Page un stratégie</div><div style="page-break-before: always">Page deux risques</div><div style="break-before:page">Page trois</div></body></html>`;
    const p = htmlVersPages(html);
    expect(p.map((x) => x.numero)).toEqual([1, 2, 3]);
    expect(p[1]!.texte).toBe("Page deux risques");
  });
  it("retire scripts, styles, en-tête iXBRL et balises, décode les entités", () => {
    const html = `<html><head><style>.a{}</style></head><body><script>x()</script><ix:header>caché</ix:header><p>Chiffre&nbsp;d&#39;affaires &amp; marge</p></body></html>`;
    const p = htmlVersPages(html);
    expect(p).toHaveLength(1);
    expect(p[0]!.texte).toBe("Chiffre d'affaires & marge");
  });
  it("sans saut de page, découpe en sections de taille bornée sans couper un mot", () => {
    const mot = "stratégie ";
    const html = `<html><body>${Array.from({ length: 40 }, () => `<p>${mot.repeat(100)}</p>`).join("")}</body></html>`;
    const p = htmlVersPages(html);
    expect(p.length).toBeGreaterThan(3);
    for (const x of p) {
      expect(x.texte.length).toBeLessThanOrEqual(6000);
      expect(x.texte.endsWith("stratég")).toBe(false);
    }
    expect(p.map((x) => x.numero)).toEqual(p.map((_, i) => i + 1));
  });
  it("ignore les pages vides", () => {
    expect(htmlVersPages(`<div></div><div style="page-break-before:always">  </div><div style="page-break-before:always">Texte</div>`).map((x) => x.texte)).toEqual(["Texte"]);
  });
});
