// Hero opening. One idea: the bolt of light becomes the latch.
// A bar of light sweeps in, the latch drawing builds in its wake, the bolt slides shut, and the
// click starts a 24 hour hold. Everything is drawn by render(t), so any moment can be shown
// (?seek=3.2) and the page can be replayed. With reduced motion it opens on the finished picture.
const stage = document.getElementById("stage");
const svg = document.getElementById("art") as SVGSVGElement | null;
if (stage && svg) boot(stage, svg);

function boot(stage: HTMLElement, svg: SVGSVGElement) {
  const $ = (id: string) => svg.getElementById(id) as SVGElement;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
  const eo3 = (x: number) => 1 - Math.pow(1 - x, 3);
  const ei3 = (x: number) => x * x * x;
  const eio = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

  const OPEN = 382, SHUT = 582, CY = 260;       // bolt centre while open and while shut
  const IMPACT = 4.35, END = 5.9;
  const draws: [string, number, number][] = [
    ["d-plate", 0.9, 2.4], ["d-slot", 1.3, 2.6], ["d-pocket", 1.7, 2.7],
    ["d-c1", 1.5, 2.8], ["d-c2", 1.7, 2.9], ["d-c3", 2.0, 3.1], ["d-c4", 2.2, 3.2],
  ];
  const axes: [string, number, number][] = [["a-h", 1.0, 2.2], ["a-v1", 1.2, 2.4], ["a-v2", 1.6, 2.8], ["a-v3", 1.8, 3.0]];
  const axisEnd = new Map(axes.map(([id]) => [id, { x2: +$(id).getAttribute("x2")!, y2: +$(id).getAttribute("y2")!, x1: +$(id).getAttribute("x1")!, y1: +$(id).getAttribute("y1")! }]));
  const cues: [string, number][] = [["s-k", 4.45], ["s-h1", 4.5], ["s-h2", 4.75], ["s-l", 5.1], ["s-c", 5.3], ["s-f", 5.5], ["free", 6.1]];

  const els = {
    pos: $("bolt-pos"), scale: $("bolt-scale"), smear: $("smear-blur"), ring: $("ring"), bp: $("bp"), reg: svg.querySelector(".reg") as SVGElement,
    plate: $("plate-fill"), slot: $("slot-fill"), pocket: $("pocket-fill"), sheen: $("sheen-bar"),
    hold: $("dim-hold"), keys: $("dim-keys"), labels: ["t-hold", "t-k1", "t-k2"].map($), all: $("labels"),
  };
  const curtain = document.getElementById("curtain")!;
  const clocks = [document.getElementById("hero-clock")!, document.getElementById("hold-chip-clock")!];
  const animated = document.documentElement.classList.contains("anim");
  const seek = Number(new URLSearchParams(location.search).get("seek"));
  const pad = (n: number) => String(n).padStart(2, "0");
  const showClock = (s: number) => { const t = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; clocks.forEach((c) => (c.textContent = t)); };

  let pocketX = 0;
  const measure = () => {
    const a = svg.getBoundingClientRect(), s = stage.getBoundingClientRect();
    pocketX = a.left - s.left + 684 * (a.width / 960);
    stage.style.setProperty("--pocket-x", `${pocketX}px`);
  };

  function render(t: number) {
    // the light: sweeps in along a curve, shrinks from a long smear to the bolt
    const u = eo3(span(t, 0.2, 2.7));
    const bx = (1 - u) * (1 - u) * -260 + 2 * (1 - u) * u * 150 + u * u * OPEN;
    const by = (1 - u) * (1 - u) * 700 + 2 * (1 - u) * u * 330 + u * u * CY;
    // slide shut: a small pull back, then it speeds up and stops against the pocket
    const s = span(t, 3.6, 4.35);
    let off = s < 0.2 ? -14 * eio(s / 0.2) : lerp(-14, SHUT - OPEN, ei3((s - 0.2) / 0.8));
    if (t > IMPACT) off = SHUT - OPEN - 5 * Math.exp(-(t - IMPACT) * 14) * Math.sin((t - IMPACT) * 40);
    const ang = lerp(-38, 0, u);
    const sx = lerp(2.8, 1, u), sy = lerp(0.2, 1, u);
    els.pos.setAttribute("transform", `translate(${(bx + off).toFixed(1)} ${by.toFixed(1)}) rotate(${ang.toFixed(2)})`);
    els.scale.setAttribute("transform", `scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-150 -44)`);
    const blur = lerp(26, 0, span(t, 0.2, 2.6));
    els.smear.setAttribute("stdDeviation", `${blur.toFixed(1)} ${(blur / 5).toFixed(1)}`);
    els.scale.setAttribute("filter", blur > 0.4 ? "url(#smear)" : "none");
    els.pos.setAttribute("opacity", String(clamp(t / 0.35)));

    // the drawing, built behind the light
    for (const [id, a, b] of draws) $(id).style.strokeDashoffset = String(1 - eio(span(t, a, b)));
    for (const [id, a, b] of axes) {
      const e = axisEnd.get(id)!, p = eio(span(t, a, b)), el = $(id);
      el.setAttribute("x2", String(lerp(e.x1, e.x2, p))); el.setAttribute("y2", String(lerp(e.y1, e.y2, p)));
    }
    els.reg.style.opacity = String(eio(span(t, 0.6, 1.4)));
    els.hold.style.opacity = String(eio(span(t, 2.4, 3.2)));
    els.keys.style.opacity = String(eio(span(t, 2.7, 3.4)));
    els.labels.forEach((l, i) => (l.style.opacity = String(eio(span(t, 2.9 + i * 0.2, 3.6 + i * 0.2)))));

    // the click: plate fills in, construction lines step back, light flashes through the pocket
    const fill = eio(span(t, IMPACT, IMPACT + 0.5));
    els.plate.style.opacity = String(fill);
    els.slot.style.opacity = String(eio(span(t, IMPACT + 0.1, IMPACT + 0.6)));
    els.pocket.style.opacity = String(eio(span(t, IMPACT + 0.1, IMPACT + 0.6)));
    els.bp.style.opacity = String(lerp(1, 0.3, eio(span(t, IMPACT + 0.05, IMPACT + 0.95))));
    els.all.style.opacity = String(lerp(1, 0.62, eio(span(t, IMPACT + 0.05, IMPACT + 0.95))));
    const q = span(t, IMPACT, IMPACT + 0.9);
    els.ring.setAttribute("r", String(lerp(40, 320, eo3(q))));
    els.ring.style.opacity = q > 0 && q < 1 ? String(0.7 * (1 - q)) : "0";
    curtain.style.opacity = t >= IMPACT ? String(Math.exp(-(t - IMPACT) * 5.5)) : "0";
    stage.style.setProperty("--haze", String(lerp(0, 0.95, span(t, 0.4, 2.6)) * (t < IMPACT ? 1 : lerp(1, 0.35, span(t, IMPACT, IMPACT + 1)))));
    stage.style.setProperty("--cam", String(t * 0.35));

    // after the opening, a slow sheen crosses the plate now and then
    const idle = t - END;
    const ph = idle > 0 ? idle % 9 : 99;
    els.sheen.style.opacity = ph < 1.7 ? String(0.55 * Math.sin((ph / 1.7) * Math.PI)) : "0";
    els.sheen.setAttribute("x", String(lerp(-260, 860, eio(clamp(ph / 1.7)))));

    for (const [cls, at] of cues) stage.classList.toggle(cls, t >= at);
    curtain.style.left = `${pocketX}px`;
  }

  // the countdown starts at the click and runs in real time
  let clockFrom = 0;
  const tickClock = (t: number, wall: number) => {
    if (t < IMPACT) { showClock(86399); clockFrom = 0; return; }
    if (!clockFrom) clockFrom = wall - Math.max(0, t - IMPACT) * 1000;
    showClock(Math.max(0, 86399 - Math.floor((wall - clockFrom) / 1000)));
  };

  measure();
  addEventListener("resize", () => { measure(); render(current); });
  let current = seek > 0 ? seek : animated ? 0 : END;
  let t0 = performance.now(), raf = 0, visible = true;

  const frame = (now: number) => {
    current = (now - t0) / 1000;
    render(current); tickClock(current, now);
    raf = requestAnimationFrame(frame);
  };
  const run = () => { cancelAnimationFrame(raf); if (visible && !document.hidden) raf = requestAnimationFrame(frame); };

  if (seek > 0) { render(seek); showClock(86399); stage.classList.add("seeked"); }
  else if (!animated) { render(END); showClock(86399); }
  else {
    render(0);
    run();
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { t0 = performance.now() - current * 1000; run(); } else cancelAnimationFrame(raf); }).observe(stage);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { t0 = performance.now() - current * 1000; } run(); });
    document.getElementById("replay")?.addEventListener("click", () => { clockFrom = 0; t0 = performance.now(); run(); });
  }

  // the header turns dark while the night (hero and problem section) is under it
  const top = document.querySelector(".top");
  new IntersectionObserver(([e]) => top?.classList.toggle("on-stage", e.isIntersecting), { rootMargin: "-62px 0px 0px 0px" }).observe(document.getElementById("night") ?? stage);
  top?.classList.add("on-stage");
}
