// The stolen-key replay in the Proof section. The six steps are plain HTML (so the page still reads
// without scripts); this only shows them one at a time. The money number never changes.
const root = document.querySelector<HTMLElement>("[data-replay]");

if (root) {
  const steps = [...root.querySelectorAll<HTMLElement>(".pf-log li[data-who]")];
  const st = root.querySelector<HTMLElement>("[data-st]")!;
  const btns = root.querySelector<HTMLElement>("[data-btns]")!;
  const next = root.querySelector<HTMLButtonElement>("[data-next]")!;
  const reset = root.querySelector<HTMLButtonElement>("[data-reset]")!;
  const empty = root.querySelector<HTMLElement>("[data-empty]")!;
  const prog = root.querySelector<HTMLElement>("[data-prog]")!;
  let shown = 0;

  const chip = (tone: string, text: string) => {
    const s = document.createElement("span");
    s.className = tone;
    s.textContent = text;
    return s;
  };

  const render = () => {
    steps.forEach((li, i) => { li.hidden = i >= shown; });
    empty.hidden = shown !== 0;
    const cur = shown ? steps[shown - 1] : null;
    st.replaceChildren(chip("ok", "In the vault: 5,000 USDT"));
    if (cur) st.append(chip(cur.dataset.tone ?? "hold", cur.dataset.state ?? ""));
    next.textContent = shown === 0 ? "Start the attack" : shown === steps.length ? "Play again" : "Next step";
    reset.hidden = shown === 0 || shown === steps.length;
    prog.textContent = shown ? `Step ${shown} of ${steps.length}` : "";
  };

  next.addEventListener("click", () => { shown = shown === steps.length ? 0 : shown + 1; render(); });
  reset.addEventListener("click", () => { shown = 0; render(); next.focus(); });
  btns.hidden = false;
  root.classList.add("pf-on");
  render();
}
