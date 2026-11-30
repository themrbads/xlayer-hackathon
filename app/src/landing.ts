// Landing page behaviour: theme toggle, copy buttons. The hero opening lives in hero.ts.
import "./hero";
import "./trace";
import "./replay";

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
