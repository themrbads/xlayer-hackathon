import { toHexAddress } from "../lookalike";
// The Latchkey component library. Every screen is built from these, so spacing, colour,
// states and wording stay the same everywhere. See /design/ for the living sheet.
import {
  createContext, forwardRef, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes,
} from "react";
import { ChainMark, Icon, type IconName } from "./icons";
import { clock, grouped, timeOfDay } from "./format";
import { blockie } from "./identicon";
import { usd } from "../fiat";
import { useNow } from "../clock";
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
  const s = size === "sm" ? 16 : 18;
  // a button keeps its width while it works: the spinner takes the icon's place, or sits over the words
  return (
    <button {...rest} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx("lk-btn", `lk-btn-${variant}`, `lk-btn-${size}`, block && "lk-block", loading && !icon && "lk-btn-busy", className)}>
      {icon && (loading ? <span className="lk-spin" style={{ width: s, height: s }} aria-hidden /> : <Icon name={icon} size={s} />)}
      {children && <span className="lk-btn-tx">{children}</span>}
      {loading && !icon && <span className="lk-spin lk-btn-over" aria-hidden />}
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
  const doPaste = async () => { try { onChange(toHexAddress(await navigator.clipboard.readText())); } catch { /* clipboard blocked */ } };
  return (
    <div className="lk-addr-input">
      <TextInput id={id} mono invalid={invalid} value={value} placeholder={placeholder} onChange={(e) => onChange(toHexAddress(e.target.value))}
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
  const { price } = useContext(FiatCtx);
  const n = Number(value);
  const dollars = symbol === "OKB" && price && n > 0 && Number.isFinite(n) ? usd(n, price) : null;
  return (
    <>
      <TextInput id={id} inputMode="decimal" value={value} placeholder="0.0" onChange={(e) => onChange(e.target.value.replace(/,/g, "."))}
        suffix={symbol && <>{dollars && <span className="lk-fiat-in" aria-label={`about ${dollars.replace("≈ ", "")}`}>{dollars}</span>}<span className="lk-amt-sym"><TokenAvatar symbol={symbol} size={22} /><b>{symbol}</b></span></>} className="lk-amount" />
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

/** A grey placeholder while something loads. It fades in only after a moment, so a quick answer never flashes it. */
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
      <Identicon address={address} size={18} />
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
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Keeps Tab inside a dialog: from the last control it goes back to the first, and the other way. */
export function trapTab(e: KeyboardEvent, box: HTMLElement | null) {
  if (!box) return;
  const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!all.length) { e.preventDefault(); return; }
  const first = all[0], last = all[all.length - 1], at = document.activeElement;
  if (!box.contains(at)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
}
export function Modal({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const state = usePresence(open, 170);
  // while it closes, the sheet keeps showing what it showed when open (the screen behind may already have moved on)
  const last = useRef({ title, children, footer });
  if (open) last.current = { title, children, footer };
  const shown = last.current;
  // the latest onClose, so a parent passing a new function on each render does not move the focus around
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key === "Tab") trapTab(e, ref.current);
    };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); prev?.focus?.(); };
  }, [open]);
  if (state === "closed") return null;
  const closing = state === "closing";
  return (
    <div className="lk-scrim" data-state={state} onMouseDown={(e) => !closing && e.target === e.currentTarget && onClose()} {...(closing ? { inert: "", "aria-hidden": true } : {})}>
      <div className="lk-modal" role="dialog" aria-modal="true" aria-label={shown.title} tabIndex={-1} ref={ref}>
        <header><h3>{shown.title}</h3><IconButton icon="x" label="Close" onClick={onClose} /></header>
        <div className="lk-modal-body">{shown.children}</div>
        {shown.footer && <footer>{shown.footer}</footer>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Motion
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** "open" while shown, "closing" for `ms` after it is hidden (so it can animate out), then "closed". Instant with reduced motion. */
export function usePresence(open: boolean, ms = 180): "open" | "closing" | "closed" {
  const [state, setState] = useState<"open" | "closing" | "closed">(open ? "open" : "closed");
  useEffect(() => {
    if (open) { setState("open"); return; }
    if (still()) { setState("closed"); return; }
    setState((s) => (s === "closed" ? s : "closing"));
    const t = setTimeout(() => setState("closed"), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  if (open) return "open";
  return state === "open" ? (still() ? "closed" : "closing") : state;
}

/** Shows or hides a block by growing or shrinking its height with a fade, instead of popping in and pushing the page. */
export function Reveal({ show, children, className }: { show: boolean; children: ReactNode; className?: string }) {
  const state = usePresence(show, 200);
  const last = useRef(children);
  if (show) last.current = children;
  // what is there when the screen opens is simply there; only later changes grow or fold
  const first = useRef(show);
  if (!show) first.current = false;
  if (state === "closed") return null;
  return (
    <div className={cx("lk-reveal", first.current && "lk-reveal-still", className)} data-state={state} {...(state === "closing" ? { inert: "", "aria-hidden": true } : {})}>
      <div>{show ? children : last.current}</div>
    </div>
  );
}

/** A box whose height follows its content smoothly (steps of a form, an answer that grows), so nothing below jumps. */
export function AutoHeight({ children, className }: { children: ReactNode; className?: string }) {
  const outer = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i || typeof ResizeObserver === "undefined") return;
    let h = i.offsetHeight, t: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      const next = i.offsetHeight;
      if (next === h) return;
      const from = o.style.height ? o.getBoundingClientRect().height : h;
      h = next;
      if (still()) return;
      // runs after layout and before paint: pin the old height, then let it slide to the new one
      o.style.transition = "none"; o.style.overflow = "hidden"; o.style.height = `${from}px`;
      void o.offsetHeight;
      o.style.transition = ""; o.style.height = `${next}px`;
      clearTimeout(t);
      t = setTimeout(() => { o.style.height = ""; o.style.overflow = ""; }, 260);
    });
    ro.observe(i);
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);
  return <div ref={outer} className={cx("lk-autoh", className)}><div ref={inner}>{children}</div></div>;
}

/** Text that changes every second (a countdown). Only this small piece redraws on each tick. */
export function Live({ children }: { children: (now: number) => ReactNode }) {
  const now = useNow();
  return <>{children(now)}</>;
}

/** The hold ring, keeping time by itself: it counts down to `eta` without redrawing the screen around it. */
export function LiveRing({ eta, total, size, caption }: { eta: number; total: number; size?: number; caption?: string }) {
  const now = useNow();
  return <HoldRing remaining={eta - now} total={total} size={size} caption={caption} at={eta} />;
}

// ------------------------------------------------------------------- Toast
/** A toast. `spin` shows a spinner (waiting on the wallet or the chain); `sticky` keeps it until it is updated or closed. */
export interface ToastOpts { tone: Tone; title?: ReactNode; text?: ReactNode; href?: string; hrefLabel?: string; spin?: boolean; sticky?: boolean }
interface ToastItem extends ToastOpts { id: number; n: number; leaving?: boolean }
export interface ToastApi { show: (o: ToastOpts) => number; update: (id: number, o: ToastOpts) => void; drop: (id: number) => void }
const ToastCtx = createContext<(tone: Tone, text: ReactNode, href?: string) => void>(() => {});
const ToastApiCtx = createContext<ToastApi>({ show: () => 0, update: () => {}, drop: () => {} });
export const useToast = () => useContext(ToastCtx);
/** Toasts that change in place, for a transaction: confirm in wallet, submitted, confirmed or failed. */
export const useToasts = () => useContext(ToastApiCtx);
/** One toast at a time per message: the same words again become "×2" instead of a second card. At most three show. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  // a closed toast first slides away and folds up (so the others glide down), then it is removed
  const drop = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    const gone = () => { timers.current.delete(id); setItems((x) => x.filter((i) => i.id !== id)); };
    if (still()) return gone();
    setItems((x) => x.map((i) => (i.id === id ? { ...i, leaving: true } : i)));
    timers.current.set(id, setTimeout(gone, 200));
  }, []);
  const arm = useCallback((id: number, sticky?: boolean) => {
    clearTimeout(timers.current.get(id)); timers.current.delete(id);
    if (!sticky) timers.current.set(id, setTimeout(() => drop(id), 7000));
  }, [drop]);
  const show = useCallback((o: ToastOpts) => {
    const id = Date.now() + Math.random();
    setItems((x) => {
      const same = !o.title && !o.spin && typeof o.text === "string" ? x.find((i) => !i.title && i.tone === o.tone && i.text === o.text) : undefined;
      if (same) { arm(same.id, o.sticky); return x.map((i) => (i === same ? { ...i, n: i.n + 1, href: o.href ?? i.href } : i)); }
      arm(id, o.sticky);
      const live = x.filter((i) => !i.leaving);
      return [...x.filter((i) => i.leaving), ...live.slice(-2), { ...o, id, n: 1 }];
    });
    return id;
  }, [arm]);
  const update = useCallback((id: number, o: ToastOpts) => {
    arm(id, o.sticky);
    setItems((x) => (x.some((i) => i.id === id) ? x.map((i) => (i.id === id ? { ...o, id, n: 1 } : i)) : [...x.slice(-2), { ...o, id, n: 1 }]));
  }, [arm]);
  const push = useCallback((tone: Tone, text: ReactNode, href?: string) => { show({ tone, text, href }); }, [show]);
  const api = useMemo(() => ({ show, update, drop }), [show, update, drop]);
  return (
    <ToastApiCtx.Provider value={api}>
      <ToastCtx.Provider value={push}>
        {children}
        <div className="lk-toasts" role="status" aria-live="polite">
          {items.map((t) => (
            <div key={t.id} className="lk-toast-slot" data-state={t.leaving ? "closing" : "open"} {...(t.leaving ? { "aria-hidden": true } : {})}>
              <div className={cx("lk-toast", `lk-toast-${t.tone}`, !!t.title && "lk-toast-2")}>
                {/* the same toast changes in place (confirm in wallet, submitted, confirmed): only the inside fades to the new words */}
                <span className="lk-toast-in" key={`${t.tone}:${String(t.title ?? "")}:${t.spin ? 1 : 0}`}>
                  {t.spin ? <span className="lk-spin lk-toast-spin" aria-hidden /> : <Icon name={bannerIcon[t.tone]} size={18} />}
                  <span className="lk-toast-tx">
                    {t.title && <b className="lk-toast-t">{t.title}</b>}
                    {t.text && <span>{t.text}{t.n > 1 && <b className="lk-toast-n"> ×{t.n}</b>}</span>}
                    {t.href && t.title && <a href={t.href} target="_blank" rel="noreferrer">{t.hrefLabel ?? "View on OKLink"} <Icon name="external" size={12} /></a>}
                  </span>
                  {t.href && !t.title && <a href={t.href} target="_blank" rel="noreferrer">View</a>}
                </span>
                <button aria-label="Dismiss" onClick={() => drop(t.id)}><Icon name="x" size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      </ToastCtx.Provider>
    </ToastApiCtx.Provider>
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

// ---------------------------------------------------------------- Identicon
/** A small picture made from an address (the "blockies" style wallets use). Same address, same picture. */
export function Identicon({ address, size = 20, className }: { address: string; size?: number; className?: string }) {
  const b = useMemo(() => blockie(address), [address]);
  return (
    <svg className={cx("lk-idc", className)} width={size} height={size} viewBox={`0 0 ${b.size} ${b.size}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <rect width={b.size} height={b.size} fill={b.bg} />
      {b.cells.map((c, i) => c ? <rect key={i} x={i % b.size} y={Math.floor(i / b.size)} width="1" height="1" fill={c === 1 ? b.color : b.spot} /> : null)}
    </svg>
  );
}

/** An address in short form with its picture, and a link to the block explorer. For lists and cards. */
export function AddressTag({ address, explorer, title }: { address: string; explorer?: string; title?: string }) {
  const text = <><Identicon address={address} size={16} /><span className="lk-mono">{address.slice(0, 6)}…{address.slice(-4)}</span></>;
  return explorer
    ? <a className="lk-atag" href={`${explorer}/address/${address}`} target="_blank" rel="noreferrer" title={title ?? `${address} on the block explorer`}>{text}<Icon name="external" size={12} /></a>
    : <span className="lk-atag" title={title ?? address}>{text}</span>;
}

// ------------------------------------------------------------ Network badge
/** Which network something lives on, at a glance: real money (mainnet), test money, or the local test node. */
export function NetworkBadge({ chainId, short }: { chainId: number; short?: boolean }) {
  const kind = chainId === 196 ? "main" : chainId === 1952 ? "test" : chainId === 31337 ? "local" : "other";
  const name = kind === "main" ? "mainnet" : kind === "test" ? "testnet" : kind === "local" ? "local node" : `chain ${chainId}`;
  return (
    <span className={cx("lk-netb", `lk-netb-${kind}`, short && "lk-netb-short")} title={`${kind === "local" ? "Local test node" : `X Layer ${name}`} (chain ${chainId})`}>
      <ChainMark size={14} test={kind !== "main"} />
      <span className="lk-netb-t">{kind !== "local" && <span className="lk-netb-x">X Layer </span>}<span>{name}</span></span>
      <i className="lk-netb-dot" aria-hidden="true" />
    </span>
  );
}

// ---------------------------------------------------------- Details table
/** Explorer-style facts: a label on the left, the value on the right, one row each. */
export function DetailsTable({ rows, label }: { rows: { k: ReactNode; v: ReactNode; key?: string }[]; label?: string }) {
  return (
    <dl className="lk-dt" aria-label={label}>
      {rows.map((r, i) => <div className="lk-dt-r" key={r.key ?? i}><dt>{r.k}</dt><dd>{r.v}</dd></div>)}
    </dl>
  );
}

/** A full address in monospace with its picture, copy and a block explorer link. Shortened in the middle on phones. */
export function AddressLine({ address, explorer, tag, you }: { address: string; explorer?: string; tag?: ReactNode; you?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = () => { navigator.clipboard?.writeText(address).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }).catch(() => {}); };
  return (
    <span className="lk-aline">
      <Identicon address={address} size={18} />
      <code title={address}><span className="lk-aline-full">{address}</span><span className="lk-aline-short" aria-hidden="true">{address.slice(0, 10)}…{address.slice(-8)}</span></code>
      <button type="button" className="lk-chip-b" onClick={copy} aria-label="Copy the address"><Icon name={done ? "check" : "copy"} size={14} /></button>
      {explorer && <a className="lk-chip-b" href={`${explorer}/address/${address}`} target="_blank" rel="noreferrer" aria-label="Open on OKLink"><Icon name="external" size={14} /></a>}
      {you && <Badge tone="guard">You</Badge>}
      {tag}
    </span>
  );
}

/** A name tag like the explorer's ("NFT: Latchkey Policy"). */
export const NameTag = ({ children }: { children: ReactNode }) => <span className="lk-ntag">{children}</span>;

// ------------------------------------------------------------- Token avatar
/** The colour of a token's picture, made from its ticker. Same ticker, same colour. */
export function tokenHue(symbol: string): number {
  let h = 0;
  for (const ch of symbol.toUpperCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
/** The letters on a token's picture: the start of the ticker. */
/** Up to 3 letters when the whole ticker fits (OKB), otherwise the first 2 (USDT -> US), so a short ticker is never cut. */
export const tokenLetters = (symbol: string, max?: number) => {
  const t = symbol.replace(/[^\p{L}\p{N}]/gu, "") || "?";
  return t.slice(0, max ?? (t.length <= 3 ? 3 : 2)).toUpperCase();
};
/** A plain round picture for a token: the ticker's first letters on a colour made from the ticker.
 *  Not a brand logo, on purpose: anyone can name a token "USDT", so the picture must not suggest it is the real one. */
export function TokenAvatar({ symbol = "?", size = 20, className }: { symbol?: string; size?: number; className?: string }) {
  const letters = tokenLetters(symbol);
  return (
    <span className={cx("lk-tok", className)} aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * (letters.length > 2 ? 0.3 : 0.4)), ["--tok-h" as string]: tokenHue(symbol) }}>
      {letters}
    </span>
  );
}

// --------------------------------------------------------------------- Fiat
/** The OKB price in dollars (null when unknown) and whether this is a test network, for the whole app. */
export const FiatCtx = createContext<{ price: number | null; test: boolean }>({ price: null, test: true });
/** "≈ $12.30" next to an OKB amount on mainnet. On a test network it shows nothing, or a plain "no value" note when asked. */
export function Fiat({ amount, symbol = "OKB", decimals = 18, testNote }: { amount: bigint; symbol?: string; decimals?: number; testNote?: boolean }) {
  const { price, test } = useContext(FiatCtx);
  if (symbol !== "OKB") return null;
  if (test) return testNote ? <span className="lk-fiat lk-fiat-test">Test coins have no value</span> : null;
  if (!price) return null;
  const n = Number(amount) / 10 ** decimals;
  return <span className="lk-fiat" title="Approximate value in US dollars, from CoinGecko">{usd(n, price)}</span>;
}
