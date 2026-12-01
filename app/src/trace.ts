// "Try a send" on the landing page. A plain-JS simulation of the vault's decision, so a visitor can see
// each rule light up in turn. It follows the contract (saved address AND inside the cap goes straight
// through, anything else waits, the guardian can cancel) but it is not the live vault.
const CAP = 500; // USDT, the demo vault's daily cap
const STEP_MS = 420;

const form = document.querySelector<HTMLFormElement>("#tr-form");
if (form) {
  const rec = form.querySelector<HTMLSelectElement>("#tr-rec")!;
  const amt = form.querySelector<HTMLInputElement>("#tr-amt")!;
  const rows = [...document.querySelectorAll<HTMLElement>("#tr-list li")];
  const res = document.querySelector<HTMLElement>("#tr-res")!;
  const animate = document.documentElement.classList.contains("anim");
  let timer = 0;

  const usdt = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDT`;
  const idle = (text = "Pick who to pay and how much, then press Send.") => {
    window.clearTimeout(timer);
    rows.forEach((r) => { r.className = ""; r.querySelector(".d")!.textContent = ""; r.querySelector(".v")!.textContent = ""; });
    res.className = "res";
    res.innerHTML = `<span class="idle">${text}</span>`;
  };
  const mark = (i: number, ok: boolean, text: string) => {
    rows[i].className = `on ${ok ? "pass" : "fail"}`;
    rows[i].querySelector(".d")!.textContent = ok ? "✓" : "!";
    rows[i].querySelector(".v")!.textContent = text;
  };

  const run = () => {
    const who = rec.value;
    const a = parseFloat(amt.value);
    if (!(a > 0)) { idle("Enter an amount above 0, then press Send."); return; }
    idle();
    const saved = who === "mum";
    const inCap = a <= CAP;
    const fast = saved && inCap;
    const steps: Array<() => void> = [
      () => mark(0, saved, saved ? "saved" : who === "fake" ? "not saved, looks like Mum" : "not saved"),
      () => mark(1, inCap, `${usdt(a)} of ${CAP}`),
      () => mark(2, fast, fast ? "no wait" : "goes to the waiting line"),
      () => { if (!fast) mark(3, true, "Telegram sent"); },
      () => {
        if (fast) {
          res.className = "res ok";
          res.innerHTML = `<b>Sent. It arrived right away.</b><span>${usdt(a)} to Mum, inside the daily cap.</span>`;
          return;
        }
        res.className = "res hold";
        res.innerHTML = who === "fake"
          ? `<b>Held until the guardian releases it.</b><span>The vault sees the address starts and ends like Mum's but is not hers. The 2 minutes ending is not enough: only the guardian can let it run.</span><button class="cx" type="button">Cancel it as the guardian</button>`
          : `<b>Held for 2 minutes.</b><span>The guardian can cancel until the timer ends.</span><button class="cx" type="button">Cancel it as the guardian</button>`;
        res.querySelector(".cx")!.addEventListener("click", () => {
          res.className = "res ok";
          res.innerHTML = `<b>Cancelled. Money stayed in the vault.</b><span>${usdt(a)} never left.</span>`;
        });
      },
    ];
    let i = 0;
    const next = () => {
      steps[i++]();
      if (i < steps.length) timer = window.setTimeout(next, animate ? STEP_MS : 0);
    };
    next();
  };

  form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
  form.addEventListener("input", () => idle());
  idle();
}
