import { ChevronRight } from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Breadcrumbs: the path you drilled through lives in history state (`trail`), so back/forward and
// reloads keep it. Each page provides its own full crumb path via context; `useGo` navigates deeper
// and records it.

export interface Crumb {
  label: string;
  to: string;
}

const Scope = createContext<Crumb[]>([]);

export function CrumbScope({ crumbs, children }: { crumbs: Crumb[]; children: ReactNode }) {
  return <Scope.Provider value={crumbs}>{children}</Scope.Provider>;
}

/** The ancestors this page was reached through (empty when opened from the sidebar or directly). */
export function useTrail(): Crumb[] {
  const s = useLocation().state as { trail?: Crumb[] } | null;
  return s?.trail ?? [];
}

/** Incoming trail, or `root` when the page was opened directly. */
export function useBase(root: Crumb): Crumb[] {
  const trail = useTrail();
  return trail.length ? trail : [root];
}

/** Navigate to `to`, recording the current page. Going to a page already in the path pops back to it. */
export function useGo() {
  const nav = useNavigate();
  const here = useContext(Scope);
  return (to: string) => {
    const i = here.findIndex((c) => c.to === to);
    nav(to, { state: { trail: i >= 0 ? here.slice(0, i) : here } });
  };
}

/** Breadcrumb bar for a detail page; `here` is this page's crumbs (the last one is the current page). */
export function Crumbs({ root, here, children }: { root: Crumb; here: Crumb[]; children: ReactNode }) {
  const nav = useNavigate();
  const full = [...useBase(root), ...here];
  return (
    <CrumbScope crumbs={full}>
      <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-[13px]">
        {full.map((c, i) => {
          const last = i === full.length - 1;
          return (
            <span key={c.to} className="inline-flex items-center gap-1">
              {i > 0 && <ChevronRight size={13} className="text-faint" />}
              {last ? (
                <span aria-current="page" className="font-medium text-fg">
                  {c.label}
                </span>
              ) : (
                <button type="button" className="text-muted hover:text-fg" onClick={() => nav(c.to, { state: { trail: full.slice(0, i) } })}>
                  {c.label}
                </button>
              )}
            </span>
          );
        })}
      </nav>
      {children}
    </CrumbScope>
  );
}
