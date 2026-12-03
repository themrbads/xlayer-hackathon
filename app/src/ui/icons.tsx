// Small stroke icons on a 24 grid. One set, one weight, so the interface stays consistent.
import type { SVGProps } from "react";

const paths = {
  lock: "M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z",
  unlock: "M7 11V8a5 5 0 0 1 9.5-2.2M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z",
  key: "M14.5 9.5a4 4 0 1 1-1-2.6L20 9.5v3h-2.5V15h-2.5v-2.5L10 14M8 9.5h.01",
  shield: "M12 3 5 6v5.5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6l-7-3Z",
  clock: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  check: "m5 12.5 4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6 6 18",
  warn: "M12 4 3 20h18L12 4ZM12 10v4.5M12 17.5h.01",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01",
  copy: "M9 9h10v11H9V9ZM15 9V5H5v11h4",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  snow: "M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 6.5l2.5-2M9.5 19.5 12 17.5l2.5 2",
  phone: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM11 18h2",
  plus: "M12 5v14M5 12h14",
  arrow: "M5 12h14M13 6l6 6-6 6",
  send: "M4 12 20 4l-4 16-4-6.5L4 12ZM12 13.5 20 4",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20a7.5 7.5 0 0 1 15 0",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  refresh: "M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5",
  chevron: "m9 6 6 6-6 6",
  book: "M5 5a2 2 0 0 1 2-2h12v16H7a2 2 0 0 0-2 2V5ZM5 19a2 2 0 0 1 2-2h12",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z",
  home: "M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1v-8Z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  qr: "M4 4h6v6H4V4ZM14 4h6v6h-6V4ZM4 14h6v6H4v-6ZM14 14h2v2h-2v-2ZM18 14h2M14 18h2v2M18 18v2h2",
  logout: "M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3M10 8l-4 4 4 4M6 12h10",
  swap: "M7 4 4 7l3 3M4 7h13M17 20l3-3-3-3M20 17H7",
  bot: "M12 3.5V7M8 7h8a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3ZM9.5 12.5h.01M14.5 12.5h.01M10 16h4M2.5 12v3M21.5 12v3",
  wallet: "M4 7a2 2 0 0 1 2-2h11v4M4 7v10a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1H6a2 2 0 0 1-2-2ZM16 14.5h.01",
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      <path d={paths[name]} />
    </svg>
  );
}

/** The brand mark: a plate with a bolt that has slid shut. Same drawing as the favicon. */
export function Mark({ size = 28, held = true }: { size?: number; held?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Latchkey" className="lk-mark">
      <rect width="64" height="64" rx="16" fill="var(--mark-plate)" />
      <rect x="12" y="24" width="40" height="16" rx="8" fill="var(--mark-track)" />
      <rect className="lk-mark-bolt" x={held ? 26 : 12} y="26" width={held ? 26 : 22} height="12" rx="6" fill="var(--latch)" />
      <circle cx="19" cy="32" r="3" fill="var(--mark-dot)" />
    </svg>
  );
}

/** A plain network mark for X Layer: a cross of two bars. Drawn here, not a copy of any brand logo.
 *  The test network gets a dashed outline so it never looks like the real one. */
export function ChainMark({ size = 18, test = false }: { size?: number; test?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="lk-chainmark">
      <rect x="1" y="1" width="22" height="22" rx="7" fill={test ? "none" : "var(--ink)"} stroke={test ? "var(--ink-3)" : "none"} strokeWidth="1.5" strokeDasharray={test ? "3 2.4" : undefined} />
      <path d="M8 8l8 8" stroke={test ? "var(--ink-2)" : "var(--on-ink)"} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M16 8l-8 8" stroke={test ? "var(--ink-3)" : "var(--on-ink)"} strokeOpacity={test ? 1 : 0.55} strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}
