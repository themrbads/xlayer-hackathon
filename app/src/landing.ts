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
