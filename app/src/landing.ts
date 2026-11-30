// Landing page behaviour: theme toggle, the hero hold animation, copy buttons.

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

// Hero: a bolt slides shut and a hold counts down from 23:59:59. Every cycle the bolt
// opens for a moment and the hold starts again.
const bolt = document.getElementById("hero-bolt");
const clock = document.getElementById("hero-clock");
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const START = 24 * 3600 - 1;
const CYCLE = 14;
const pad = (n: number) => String(n).padStart(2, "0");
const show = (s: number) => { if (clock) clock.textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
if (bolt && clock && !still) {
  let left = START;
  let tick = 0;
  show(left);
  bolt.classList.add("is-open");
  window.setTimeout(() => bolt.classList.remove("is-open"), 450);
  window.setInterval(() => {
    tick += 1;
    if (tick % CYCLE === 0) {
      bolt.classList.add("is-open");
      window.setTimeout(() => { left = START; show(left); bolt.classList.remove("is-open"); }, 900);
      return;
    }
    left -= 1;
    show(left);
  }, 1000);
}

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
