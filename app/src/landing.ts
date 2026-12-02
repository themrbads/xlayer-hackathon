// Landing page behaviour: copy buttons, reveal on scroll, steps, problem tabs. The hero opening lives in hero.ts.
import "./hero";
import "./trace";
import "./replay";
import "./chainstrip";

// Links shared before the landing page existed (/?v=...&n=...) opened the app: keep them working.
if (new URLSearchParams(location.search).has("v")) location.replace(`./app/${location.search}`);

const root = document.documentElement;

document.querySelectorAll<HTMLElement>("[data-copy]").forEach((btn) => {
  const label = btn.textContent;
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy ?? "");
      btn.textContent = "Copied";
    } catch {
      btn.textContent = "Select and copy";
    }
    window.setTimeout(() => { btn.textContent = label; }, 1800);
  });
});

// Motion below the hero: one quiet fade-up, on the product screens as they come into view. The hero is the
// page's only orchestrated moment; everything else sits still. Only when the page allows animation (.anim).
if (root.classList.contains("anim")) {
  const targets = document.querySelectorAll<HTMLElement>(".rv");
  if (!("IntersectionObserver" in window)) targets.forEach((t) => t.classList.add("in"));
  else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    targets.forEach((t) => io.observe(t));
  }
}

// "How it works" stepper: one step open at a time. Without script every step stays visible (see landing.css).
const steps = document.getElementById("steps");
if (steps) {
  const items = [...steps.querySelectorAll<HTMLElement>(".step")];
  const open = (i: number) => items.forEach((li, k) => {
    if (k === i) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    li.querySelector("button")?.setAttribute("aria-expanded", String(k === i));
  });
  items.forEach((li, i) => li.querySelector("button")?.addEventListener("click", () => open(i)));
  steps.classList.add("on");
  open(0);
}

// TapeOut section: fill in our processor and circuit ids from the mainnet deploy record, if the build has one.
// The glob is empty when contracts/deployments/xlayer.json does not exist, so the build works without it and
// the page keeps saying "going live on X Layer mainnet this week". The file is written step by step by
// contracts/scripts/mainnet.js, so any part may be missing.
type Deployment = { chainId?: number; processor?: string; vault?: string; fromBlock?: number;
  standard?: { id: number }; strict?: { id: number } };
const MAINNET_EXPLORER = "https://www.oklink.com/x-layer/evm";
const isAddr = (a: unknown): a is string => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);
const deployments = import.meta.glob<Deployment>("../../contracts/deployments/xlayer.json", { import: "default" });

function showMainnet(d: Deployment) {
  if (d.chainId !== 196 || !isAddr(d.processor)) return;
  const short = `${d.processor.slice(0, 6)}…${d.processor.slice(-4)}`;
  document.querySelectorAll<HTMLElement>("[data-processor]").forEach((el) => {
    const a = document.createElement("a");
    a.href = `${MAINNET_EXPLORER}/address/${d.processor}`;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = "mono";
    a.title = d.processor!;
    a.textContent = short;
    el.replaceChildren(a);
  });
  document.querySelectorAll<HTMLElement>("[data-circuit]").forEach((el) => {
    const c = d[el.dataset.circuit as "standard" | "strict"];
    if (c && Number.isInteger(c.id)) el.textContent = `#${c.id}`;
  });
  if (!isAddr(d.vault)) return; // the vault is the last step: only then is everything live
  document.querySelectorAll<HTMLElement>("[data-live]").forEach((el) => { el.hidden = false; });
  document.querySelectorAll<HTMLElement>("[data-pending]").forEach((el) => { el.hidden = true; });
  document.querySelectorAll<HTMLAnchorElement>("a[data-vault-link]").forEach((a) => {
    a.href = `./app/?v=${d.vault}${d.fromBlock ? `&b=${d.fromBlock}` : ""}&n=196`;
  });
}

Object.values(deployments)[0]?.().then(showMainnet).catch(() => { /* no record: keep the "this week" wording */ });

// Problem section: tabs pick the problem. Without script all three panes stay in view, one under the other.
const probs = document.getElementById("probs");
if (probs) {
  const panes = [...probs.querySelectorAll<HTMLElement>(".pane")];
  const list = document.createElement("div");
  list.className = "tabs";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Three ways it goes wrong");
  const tabs = panes.map((pane, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = `t-${pane.id}`;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", pane.id);
    b.textContent = pane.getAttribute("aria-label") ?? "";
    pane.setAttribute("role", "tabpanel");
    pane.setAttribute("aria-labelledby", b.id);
    b.addEventListener("click", () => pick(i));
    b.addEventListener("keydown", (e) => {
      const to = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
      if (to < 0) return;
      e.preventDefault();
      pick(to);
      tabs[to].focus();
    });
    list.append(b);
    return b;
  });
  function pick(n: number) {
    tabs.forEach((b, i) => { b.setAttribute("aria-selected", String(i === n)); b.tabIndex = i === n ? 0 : -1; });
    panes.forEach((p, i) => p.classList.toggle("on", i === n));
  }
  pick(0);
  panes.forEach((p) => p.removeAttribute("aria-label"));
  probs.prepend(list);
  probs.classList.add("js");
}
