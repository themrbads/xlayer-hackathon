// Landing page behaviour: theme toggle, copy buttons. The hero opening lives in hero.ts.
import "./hero";

// Links shared before the landing page existed (/?v=...&n=...) opened the app: keep them working.
if (new URLSearchParams(location.search).has("v")) location.replace(`./app/${location.search}`);

const root = document.documentElement;
const themeBtn = document.getElementById("theme");
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (root.getAttribute("data-theme") ?? (dark.matches ? "dark" : "light")) === "dark";
const paintTheme = () => themeBtn?.setAttribute("data-mode", isDark() ? "dark" : "light");
paintTheme();
dark.addEventListener("change", paintTheme);
themeBtn?.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  root.setAttribute("data-theme", next);
  try { localStorage.setItem("lk-theme", next); } catch { /* private window: ignore */ }
  paintTheme();
});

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

// Motion below the hero. Only when the page allows animation (the inline script sets .anim).
if (root.classList.contains("anim")) {
  // headlines: each letter blurs in, in turn. The heading keeps its full text for readers and search.
  document.querySelectorAll<HTMLElement>("[data-split]").forEach((h) => {
    h.setAttribute("aria-label", (h.textContent ?? "").replace(/\s+/g, " ").trim());
    let i = 0;
    const walk = (node: Node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          (n.textContent ?? "").split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(" "); return; }
            const word = document.createElement("span");
            word.className = "w";
            word.setAttribute("aria-hidden", "true");
            for (const ch of part) {
              const c = document.createElement("span");
              c.className = "c";
              c.style.setProperty("--i", String(i++));
              c.textContent = ch;
              word.append(c);
            }
            frag.append(word);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === Node.ELEMENT_NODE) walk(n);
      });
    };
    walk(h);
  });

  const targets = document.querySelectorAll<HTMLElement>("[data-split], .rv, .fan");
  if (!("IntersectionObserver" in window)) targets.forEach((t) => t.classList.add("in"));
  else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    targets.forEach((t) => io.observe(t));
  }
}

// the little hold clock in the "everything else waits" card counts down like the real one
const mini = document.querySelector<HTMLElement>("[data-count]");
if (mini) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const from = performance.now();
  const tick = () => {
    const s = Math.max(0, 86399 - Math.floor((performance.now() - from) / 1000));
    mini.textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  };
  tick();
  window.setInterval(tick, 1000);
}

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
