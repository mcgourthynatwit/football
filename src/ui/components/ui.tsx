// Design-system primitives: minimal, token-driven, keyboard-friendly.
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ---------- Button ----------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; icon?: ReactNode }) {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors select-none disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent whitespace-nowrap';
  const sizes = size === 'sm' ? 'h-7 px-2 text-xs' : 'h-8 px-3 text-[13px]';
  const variants: Record<Variant, string> = {
    primary: 'bg-accent text-on-accent hover:bg-accent-hover',
    secondary: 'border border-line-strong bg-surface text-fg hover:bg-hover',
    ghost: 'text-muted hover:bg-hover hover:text-fg',
    danger: 'border border-line-strong bg-surface text-bad hover:bg-bad-soft',
  };
  return (
    <button className={cx(base, sizes, variants[variant], className)} {...rest}>
      {icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx('inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-30', className)}
      {...rest}
    >
      {children}
    </button>
  );
}

// ---------- Card ----------
export function Card({
  title,
  subtitle,
  action,
  children,
  className,
  pad = true,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <section className={cx('rounded-lg border border-line bg-surface', className)}>
      {(title || action) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <div className="min-w-0">
            {title && <h2 className="truncate text-[13px] font-semibold text-fg">{title}</h2>}
            {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={pad ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-fg">{title}</h1>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'bad' | 'warn' | 'accent' }) {
  const tones = {
    neutral: 'bg-elevated text-muted border-line',
    good: 'bg-good-soft text-good border-transparent',
    bad: 'bg-bad-soft text-bad border-transparent',
    warn: 'bg-warn-soft text-warn border-transparent',
    accent: 'bg-accent-soft text-accent border-transparent',
  };
  return <span className={cx('inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[11px] font-medium', tones[tone])}>{children}</span>;
}

// ---------- Hover card ----------
/** Rich tooltip on hover or keyboard focus, portalled so table overflow and modals don't clip it. */
export function Hover({ content, children, width = 300 }: { content: ReactNode; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const above = r.bottom > window.innerHeight * 0.6;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: above ? r.top - 6 : r.bottom + 6, above });
  };
  const hide = () => setPos(null);
  return (
    <>
      <span
        ref={ref}
        tabIndex={0}
        className="inline-flex cursor-help rounded outline-none focus-visible:outline-2 focus-visible:outline-accent"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{ left: pos.left, top: pos.top, width, transform: pos.above ? 'translateY(-100%)' : undefined }}
            className="pointer-events-none fixed z-[60] rounded-lg border border-line-strong bg-elevated p-3 text-xs text-fg shadow-xl shadow-black/30"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-[13px] text-faint">{children}</p>;
}

// ---------- Select (custom dropdown) ----------
export interface Option<T extends string | number> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  className,
  width = 'w-44',
  placeholder = 'Select…',
  label,
}: {
  value: T | null;
  options: Option<T>[];
  onChange: (v: T) => void;
  className?: string;
  width?: string;
  placeholder?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean }>({ top: 0, left: 0, width: 0, up: false });
  const id = useId();
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = Math.min(320, options.length * 32 + 8);
    const up = r.bottom + h > window.innerHeight - 8 && r.top > h;
    setPos({ top: up ? r.top - h - 4 : r.bottom + 4, left: r.left, width: Math.max(r.width, 180), up });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (i: number) => {
    const o = options[i];
    if (!o) return;
    onChange(o.value);
    setOpen(false);
    btn.current?.focus();
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        className={cx(
          'inline-flex h-8 items-center justify-between gap-2 rounded-md border border-line-strong bg-surface px-2.5 text-[13px] text-fg transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent',
          width,
          className,
        )}
        onClick={() => {
          setActive(
            Math.max(
              0,
              options.findIndex((o) => o.value === value),
            ),
          );
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setActive(
              Math.max(
                0,
                options.findIndex((o) => o.value === value),
              ),
            );
            setOpen(true);
          } else if (open) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(options.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(active);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }
        }}
      >
        <span className={cx('truncate', !current && 'text-faint')}>
          {label && <span className="text-faint">{label}: </span>}
          {current ? current.label : placeholder}
        </span>
        <ChevronDown size={14} className="shrink-0 text-faint" />
      </button>
      {open &&
        createPortal(
          <div
            ref={list}
            id={id}
            role="listbox"
            className="fixed z-[100] max-h-80 overflow-y-auto rounded-lg border border-line-strong bg-elevated p-1 shadow-xl shadow-black/30"
            style={{ top: pos.top, left: pos.left, width: pos.width }}
          >
            {options.map((o, i) => (
              <div
                key={String(o.value)}
                data-idx={i}
                role="option"
                aria-selected={o.value === value}
                className={cx('flex h-8 cursor-pointer items-center justify-between gap-3 rounded px-2 text-[13px]', i === active ? 'bg-hover text-fg' : 'text-fg')}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
              >
                <span className="truncate">{o.label}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-faint">
                  {o.hint}
                  {o.value === value && <Check size={14} className="text-accent" />}
                </span>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

// ---------- Tabs ----------
export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            '-mb-px flex h-9 items-center gap-1.5 border-b-2 px-3 text-[13px] font-medium transition-colors',
            value === t.value ? 'border-fg text-fg' : 'border-transparent text-muted hover:text-fg',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded bg-elevated px-1.5 text-[11px] text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- Segmented control ----------
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  full,
}: {
  value: T | null;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  full?: boolean;
}) {
  return (
    <div role="radiogroup" className={cx('inline-flex rounded-md border border-line-strong bg-elevated p-0.5', full && 'flex w-full')}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-7 rounded px-3 text-[13px] font-medium transition-colors',
            full && 'flex-1',
            value === o.value ? 'bg-surface text-fg shadow-sm ring-1 ring-line-strong' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Switch ----------
export function Switch({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-[13px] text-fg">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
      <button
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-line-strong')}
      >
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

// ---------- Input ----------
export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx('h-8 rounded-md border border-line-strong bg-surface px-2.5 text-[13px] text-fg placeholder:text-faint focus:outline-2 focus:outline-accent', props.className)}
    />
  );
}

// ---------- Modal ----------
export function Modal({ children, onClose, width = 'max-w-lg', title }: { children: ReactNode; onClose?: () => void; width?: string; title?: ReactNode }) {
  useEffect(() => {
    if (!onClose) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-[8vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className={cx('w-full rounded-xl border border-line-strong bg-surface shadow-2xl shadow-black/40', width)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {(title || onClose) && (
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <div className="text-[13px] font-semibold text-fg">{title}</div>
            {onClose && (
              <IconButton label="Close" onClick={onClose}>
                <X size={16} />
              </IconButton>
            )}
          </div>
        )}
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- Key/value list ----------
export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[13px]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="text-right text-fg tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- Sortable tables ----------
export type SortDir = 'asc' | 'desc';
export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

/**
 * Column sorting for a table. `get` maps each sortable column to a comparable value.
 * Clicking a new column uses its default direction (desc unless listed in `ascFirst`);
 * clicking the active column flips it. Sorting is stable, so ties keep their prior order.
 */
export function useSort<T, K extends string>(rows: T[], get: Record<K, (r: T) => number | string>, init: SortState<K>, ascFirst: K[] = []) {
  const [sort, setSort] = useState<SortState<K>>(init);
  const f = get[sort.key];
  const m = sort.dir === 'asc' ? 1 : -1;
  const sorted = [...rows].sort((a, b) => {
    const va = f(a);
    const vb = f(b);
    return (va < vb ? -1 : va > vb ? 1 : 0) * m;
  });
  const onSort = (k: K) => setSort((prev) => (prev.key === k ? { key: k, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: ascFirst.includes(k) ? 'asc' : 'desc' }));
  return { sorted, sort, onSort };
}

export function SortTh<K extends string>({
  k,
  sort,
  onSort,
  children,
  className,
  num,
}: {
  k: K;
  sort: SortState<K>;
  onSort: (k: K) => void;
  children: ReactNode;
  className?: string;
  num?: boolean;
}) {
  const active = sort.key === k;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={cx(num && 'num', className)} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k)} className={cx('group inline-flex items-center gap-1 rounded hover:text-fg', active && 'text-fg', num && 'flex-row-reverse')}>
        {children}
        <Icon size={12} className={cx('shrink-0 transition-opacity', active ? 'opacity-100' : 'opacity-0 group-hover:opacity-60')} />
      </button>
    </th>
  );
}
