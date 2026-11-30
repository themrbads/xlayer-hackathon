// The Latchkey component library. Every screen is built from these, so spacing, colour,
// states and wording stay the same everywhere. See /design/ for the living sheet.
import {
  createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes,
} from "react";
import { Icon, type IconName } from "./icons";
import { clock, grouped, timeOfDay } from "./format";
import "./tokens.css";
import "./components.css";

export type Tone = "neutral" | "safe" | "wait" | "danger" | "guard";
const cx = (...a: (string | false | undefined | null)[]) => a.filter(Boolean).join(" ");

// ------------------------------------------------------------------ Button
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "latch";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  loading?: boolean;
  block?: boolean;
}
export function Button({ variant = "primary", size = "md", icon, loading, block, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button {...rest} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx("lk-btn", `lk-btn-${variant}`, `lk-btn-${size}`, block && "lk-block", className)}>
      {loading ? <span className="lk-spin" aria-hidden /> : icon && <Icon name={icon} size={size === "sm" ? 16 : 18} />}
      {children && <span>{children}</span>}
    </button>
  );
}
export function IconButton({ icon, label, ...rest }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...rest} aria-label={label} title={label} className={cx("lk-iconbtn", rest.className)}><Icon name={icon} size={18} /></button>;
}

// ------------------------------------------------------------------- Field
export function Field({ label, hint, error, children, aside }: { label: string; hint?: ReactNode; error?: ReactNode; children: (id: string) => ReactNode; aside?: ReactNode }) {
  const id = useId();
  return (
    <div className="lk-field">
      <div className="lk-field-top"><label htmlFor={id}>{label}</label>{aside && <span className="lk-field-aside">{aside}</span>}</div>
      {children(id)}
      {error ? <p className="lk-field-msg lk-field-err" role="alert"><Icon name="warn" size={14} />{error}</p>
        : hint ? <p className="lk-field-msg">{hint}</p> : null}
    </div>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; mono?: boolean; suffix?: ReactNode }>(
  function TextInput({ invalid, mono, suffix, className, ...rest }, ref) {
    return (
      <span className={cx("lk-input", invalid && "lk-invalid", mono && "lk-mono", className)}>
        <input ref={ref} spellCheck={false} autoComplete="off" {...rest} />
        {suffix && <span className="lk-input-suffix">{suffix}</span>}
      </span>
    );
  });

export function AddressInput({ value, onChange, invalid, id, placeholder = "0x…", paste = true }: {
  value: string; onChange: (v: string) => void; invalid?: boolean; id?: string; placeholder?: string; paste?: boolean;
}) {
  const doPaste = async () => { try { onChange((await navigator.clipboard.readText()).trim()); } catch { /* clipboard blocked */ } };
  return (
    <div className="lk-addr-input">
      <TextInput id={id} mono invalid={invalid} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value.trim())}
        suffix={paste && !value ? <button type="button" className="lk-link" onClick={doPaste}>Paste</button> : undefined} />
      {/^0x[0-9a-fA-F]{40}$/.test(value) && (
        <div className="lk-chunks" aria-label="Address in groups of four">
          <span className="lk-chunk-edge">0x</span>
          {grouped(value).map((c, i, a) => <span key={i} className={cx("lk-chunk", (i < 2 || i > a.length - 3) && "lk-chunk-edge")}>{c}</span>)}
        </div>
      )}
    </div>
  );
}

export function AmountInput({ value, onChange, symbol, id, hint }: { value: string; onChange: (v: string) => void; symbol?: string; id?: string; hint?: ReactNode }) {
  return (
    <>
      <TextInput id={id} inputMode="decimal" value={value} placeholder="0.0" onChange={(e) => onChange(e.target.value.replace(/,/g, "."))}
        suffix={symbol && <b>{symbol}</b>} className="lk-amount" />
      {hint}
    </>
  );
}

export function Select({ children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <span className="lk-select"><select {...rest}>{children}</select><Icon name="chevron" size={16} style={{ transform: "rotate(90deg)" }} /></span>;
}

export function Segmented<T extends string | number>({ options, value, onChange, label }: { options: { value: T; label: string; hint?: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="lk-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={String(o.value)} role="radio" aria-checked={o.value === value} className={cx("lk-seg-i", o.value === value && "on")} onClick={() => onChange(o.value)}>
          <span>{o.label}</span>{o.hint && <small>{o.hint}</small>}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={cx("lk-toggle", checked && "on")} onClick={() => onChange(!checked)}><i /></button>
  );
}

// -------------------------------------------------------------- Containers
export function Card({ title, aside, tone, children, className, pad = true }: { title?: ReactNode; aside?: ReactNode; tone?: Tone; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("lk-card", tone && `lk-card-${tone}`, className)}>
      {(title || aside) && <header className="lk-card-head"><h3>{title}</h3>{aside}</header>}
      <div className={pad ? "lk-card-body" : undefined}>{children}</div>
    </section>
  );
}

export function Badge({ tone = "neutral", children, icon }: { tone?: Tone; children: ReactNode; icon?: IconName }) {
  return <span className={cx("lk-badge", `lk-badge-${tone}`)}>{icon && <Icon name={icon} size={13} />}{children}</span>;
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  return <div className={cx("lk-stat", tone && `lk-stat-${tone}`)}><span className="lk-stat-l">{label}</span><span className="lk-stat-v">{value}</span>{sub && <span className="lk-stat-s">{sub}</span>}</div>;
}

const bannerIcon: Record<Tone, IconName> = { neutral: "info", safe: "check", wait: "clock", danger: "warn", guard: "shield" };
export function Banner({ tone = "neutral", title, children, action, icon }: { tone?: Tone; title?: ReactNode; children?: ReactNode; action?: ReactNode; icon?: IconName }) {
  return (
    <div className={cx("lk-banner", `lk-banner-${tone}`)} role={tone === "danger" ? "alert" : "status"}>
      <span className="lk-banner-ic"><Icon name={icon ?? bannerIcon[tone]} size={20} /></span>
      <div className="lk-banner-tx">{title && <b>{title}</b>}{children && <div>{children}</div>}</div>
      {action && <div className="lk-banner-act">{action}</div>}
    </div>
  );
}

export function EmptyState({ icon = "lock", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="lk-empty"><span className="lk-empty-ic"><Icon name={icon} size={22} /></span><b>{title}</b>{children && <p>{children}</p>}{action}</div>;
}

export function Skeleton({ h = 16, w = "100%" }: { h?: number; w?: number | string }) {
  return <span className="lk-skel" style={{ height: h, width: w }} aria-hidden />;
}

export function Disclosure({ title, children, defaultOpen }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  return <details className="lk-disc" open={defaultOpen}><summary><span>{title}</span><Icon name="chevron" size={16} /></summary><div>{children}</div></details>;
}

// -------------------------------------------------------------------- Tabs
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="lk-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={cx("lk-tab", t.id === value && "on")} onClick={() => onChange(t.id)}>
          {t.label}{!!t.count && <span className="lk-tab-n">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="lk-steps" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s} className={cx(i < current && "done", i === current && "now")} aria-current={i === current ? "step" : undefined}>
          <span className="lk-step-dot">{i < current ? <Icon name="check" size={14} /> : i + 1}</span><span className="lk-step-l">{s}</span>
        </li>
      ))}
    </ol>
  );
}

// ----------------------------------------------------------------- Address
export function AddressChip({ address, explorer, label, you }: { address: string; explorer?: string; label?: string; you?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = () => { navigator.clipboard?.writeText(address).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }).catch(() => {}); };
  return (
    <span className="lk-chip">
      {label && <span className="lk-chip-l">{label}</span>}
      <code title={address}>{address.slice(0, 6)}…{address.slice(-4)}</code>
      {you && <Badge tone="guard">you</Badge>}
      <button type="button" className="lk-chip-b" onClick={copy} aria-label={`Copy ${label ?? "address"}`}><Icon name={done ? "check" : "copy"} size={14} /></button>
      {explorer && <a className="lk-chip-b" href={`${explorer}/address/${address}`} target="_blank" rel="noreferrer" aria-label="Open in the block explorer"><Icon name="external" size={14} /></a>}
    </span>
  );
}

// -------------------------------------------------------------- Hold ring
/** The signature component. A ring that drains while something is held, and turns green when it can run. */
export function HoldRing({ remaining, total, size = 120, caption, at }: { remaining: number; total: number; size?: number; caption?: string; at?: number }) {
  const ready = remaining <= 0;
  const r = 52, c = 2 * Math.PI * r;
  const frac = ready ? 1 : Math.max(0, Math.min(1, remaining / Math.max(1, total)));
  return (
    <div className={cx("lk-ring", ready && "ready")} style={{ width: size, height: size }} role="timer" aria-live="off" aria-label={ready ? "Ready to run" : at ? `Can run at ${timeOfDay(at)}, ${clock(remaining)} left` : `${clock(remaining)} left`}>
      <svg viewBox="0 0 120 120" width={size} height={size}>
        <circle cx="60" cy="60" r={r} className="lk-ring-track" />
        <circle cx="60" cy="60" r={r} className="lk-ring-bar" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 60 60)" />
      </svg>
      <div className="lk-ring-in">
        {ready ? <><Icon name="check" size={26} /><small>ready</small></> : <><b>{clock(remaining)}</b><small>{caption ?? "until it can run"}</small></>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Timeline
export function Row({ icon, tone = "neutral", title, meta, right }: { icon: IconName; tone?: Tone; title: ReactNode; meta?: ReactNode; right?: ReactNode }) {
  return (
    <li className="lk-row">
      <span className={cx("lk-row-ic", `lk-tone-${tone}`)}><Icon name={icon} size={18} /></span>
      <div className="lk-row-tx"><div className="lk-row-t">{title}</div>{meta && <div className="lk-row-m">{meta}</div>}</div>
      {right && <div className="lk-row-r">{right}</div>}
    </li>
  );
}
export const List = ({ children }: { children: ReactNode }) => <ul className="lk-list">{children}</ul>;

// ------------------------------------------------------------------- Modal
export function Modal({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="lk-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lk-modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header><h3>{title}</h3><IconButton icon="x" label="Close" onClick={onClose} /></header>
        <div className="lk-modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- Toast
interface ToastItem { id: number; tone: Tone; text: ReactNode; href?: string; n: number }
const ToastCtx = createContext<(tone: Tone, text: ReactNode, href?: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
/** One toast at a time per message: the same words again become "×2" instead of a second card. At most three show. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const drop = useCallback((id: number) => { clearTimeout(timers.current.get(id)); timers.current.delete(id); setItems((x) => x.filter((i) => i.id !== id)); }, []);
  const arm = useCallback((id: number) => { clearTimeout(timers.current.get(id)); timers.current.set(id, setTimeout(() => drop(id), 7000)); }, [drop]);
  const push = useCallback((tone: Tone, text: ReactNode, href?: string) => {
    setItems((x) => {
      const same = typeof text === "string" ? x.find((i) => i.tone === tone && i.text === text) : undefined;
      if (same) { arm(same.id); return x.map((i) => (i === same ? { ...i, n: i.n + 1, href: href ?? i.href } : i)); }
      const id = Date.now() + Math.random();
      arm(id);
      return [...x.slice(-2), { id, tone, text, href, n: 1 }];
    });
  }, [arm]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="lk-toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx("lk-toast", `lk-toast-${t.tone}`)}>
            <Icon name={bannerIcon[t.tone]} size={18} /><span>{t.text}{t.n > 1 && <b className="lk-toast-n"> ×{t.n}</b>}</span>
            {t.href && <a href={t.href} target="_blank" rel="noreferrer">View</a>}
            <button aria-label="Dismiss" onClick={() => drop(t.id)}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches));
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next; setDark(!dark);
    try { localStorage.setItem("lk-theme", next); } catch { /* private mode */ }
  };
  return <IconButton icon={dark ? "sun" : "moon"} label={dark ? "Light mode" : "Dark mode"} onClick={flip} />;
}

// ---------------------------------------------------------------- Bottom bar
export interface BarItem<T extends string> { id: T; label: string; icon: IconName; count?: number }
/** The phone navigation: the few things people do, always within reach of a thumb. CSS shows it only on narrow screens. */
export function BottomBar<T extends string>({ items, value, onChange, label }: { items: BarItem<T>[]; value: T | null; onChange: (v: T) => void; label: string }) {
  return (
    <nav className="lk-bar" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} className={cx("lk-bar-i", i.id === value && "on")} aria-label={i.count ? `${i.label}, ${i.count} waiting` : undefined} aria-current={i.id === value ? "page" : undefined} onClick={() => onChange(i.id)}>
          <span className="lk-bar-ic"><Icon name={i.icon} size={22} />{!!i.count && <span className="lk-bar-n" aria-hidden="true">{i.count}</span>}</span>
          <span>{i.label}</span>
        </button>
      ))}
    </nav>
  );
}

/** An address in groups of four, with the ends bold, for places where the whole address must be checked. */
export function GroupedAddress({ address, mark }: { address: string; mark?: boolean[] }) {
  let at = 0;
  return (
    <span className="lk-grouped mono">
      {grouped(address).map((g, i, all) => {
        const start = at; at += g.length;
        const edge = i === 0 || i === all.length - 1;
        return <span key={i} className={cx("lk-grp", edge && !mark && "lk-grp-edge")}>{mark ? [...g].map((ch, j) => (mark[start + j] ? ch : <mark key={j}>{ch}</mark>)) : g}</span>;
      })}
    </span>
  );
}
