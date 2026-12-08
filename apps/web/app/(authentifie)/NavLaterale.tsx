"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GROUPES_MENU, lienActif } from "../../lib/menu";

// Menu du design V2 (docs/maquette) : trois groupes, Monde / Pilotage / Gestion.
// Les entrées viennent de lib/menu.ts. Une fonctionnalité qui a plusieurs écrans
// déplie ses sous-pages quand on est sur l'une d'elles.

export function NavLaterale() {
  const chemin = usePathname();
  return (
    <nav className="flex flex-col gap-4" aria-label="Menu du jeu">
      {GROUPES_MENU.map((g) => (
        <div key={g.titre} className="flex flex-col gap-0.5">
          <span className="px-2.5 pb-1 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-muted">
            {g.titre}
          </span>
          {g.liens.map((l) => {
            const actif = lienActif(l, chemin);
            const deplie = actif && (l.sousPages?.length ?? 0) > 0;
            return (
              <div key={l.href} className="flex flex-col gap-0.5">
                <Link
                  href={l.href}
                  aria-current={actif && !deplie ? "page" : undefined}
                  aria-expanded={l.sousPages ? deplie : undefined}
                  className={`flex items-center gap-[9px] rounded-lg px-2.5 py-[7px] text-sm transition ${
                    actif ? "bg-accent-soft font-semibold text-accent" : "font-medium text-ink hover:bg-surface"
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d={l.icone} />
                  </svg>
                  <span className="flex-1">{l.libelle}</span>
                  {l.sousPages ? (
                    <svg
                      viewBox="0 0 24 24"
                      className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform ${deplie ? "rotate-90" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  ) : null}
                </Link>
                {deplie ? (
                  <div className="ml-[22px] flex flex-col gap-0.5 border-l border-line pl-2">
                    {l.sousPages!.map((s) => {
                      const ici = chemin === s.href;
                      return (
                        <Link
                          key={s.href}
                          href={s.href}
                          aria-current={ici ? "page" : undefined}
                          className={`rounded-md px-2 py-[5px] text-[0.82rem] transition ${
                            ici ? "font-semibold text-accent" : "text-muted hover:bg-surface hover:text-ink"
                          }`}
                        >
                          {s.libelle}
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
