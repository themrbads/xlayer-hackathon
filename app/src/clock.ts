// The chain's clock, ticking between reads. Only the parts of the screen that show seconds (a ring, a
// countdown) subscribe to the tick, so a countdown moving does not redraw the whole app every second.
//
// Phones pause or slow down page timers (an app switch, an in-app browser, a page brought back from the
// back/forward cache), and do not always start them again on their own. So the tick never trusts its timer:
// the time shown always comes from Date.now(), and coming back to the page (visible, pageshow, focus, a
// touch) starts a fresh timer and redraws at once. A paused countdown catches up the moment anything wakes it.
import { useSyncExternalStore } from "react";

let base = { chain: Math.floor(Date.now() / 1000), at: Date.now(), set: false };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let lastTick = 0;
const tell = () => subs.forEach((f) => f());

/** Chain time now, in seconds: the last block's time plus the time passed in this browser since it was read. */
export const chainNow = () => base.chain + Math.floor((Date.now() - base.at) / 1000);

/** Whether a new read should replace the clock. A small step back is ignored (a quiet chain makes no new blocks,
 *  but its time still runs), so a countdown never jumps backwards; a step forward or a big difference (the first
 *  read, another network) is taken as it is. Never ignoring a step forward means the clock cannot get stuck. */
export function takes(guess: number, est: number, set: boolean, reset = false) {
  return reset || !set || est >= guess || guess - est >= 120;
}

/** Sets the clock from a read. */
export function setChainTime(chain: number, at = Date.now(), reset = false) {
  const est = chain + Math.floor((Date.now() - at) / 1000);
  if (takes(chainNow(), est, base.set, reset)) {
    base = { chain, at, set: true };
    arm(); // redraw now and line the tick up with the new second
  } else wake(); // a read came back: if the timer died meanwhile, start it again
}

// The next tick lands just after the shown second changes, so the number flips on time.
function schedule() {
  timer = setTimeout(tick, 1000 - ((Date.now() - base.at) % 1000) + 20);
}
function tick() {
  lastTick = Date.now();
  tell();
  schedule();
}

/** Throws away the current timer and starts a fresh one, redrawing at once. Does nothing with nobody listening. */
function arm() {
  clearTimeout(timer);
  timer = undefined;
  if (subs.size) tick();
}

/** Starts the tick again if it has stopped (no tick for over 1.5 seconds), or always when `force` is set. */
export function wake(force = false) {
  if (!subs.size) return;
  if (force || !timer || Date.now() - lastTick > 1500) arm();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const back = () => { if (document.visibilityState !== "hidden") wake(true); };
  document.addEventListener("visibilitychange", back);
  document.addEventListener("resume", back); // a frozen page (Page Lifecycle) starts again
  window.addEventListener("pageshow", back); // brought back from the back/forward cache
  window.addEventListener("focus", back);
  // a touch or scroll is cheap to check: it only restarts the timer if it is stale
  const poke = () => wake();
  for (const e of ["pointerdown", "touchstart", "scroll", "keydown"]) window.addEventListener(e, poke, { passive: true, capture: true });
}

/** Listens to the tick (what useNow and useClock use). Returns the way to stop listening. */
export function subscribe(f: () => void) {
  subs.add(f);
  if (!timer) { lastTick = Date.now(); schedule(); }
  return () => { subs.delete(f); if (!subs.size) { clearTimeout(timer); timer = undefined; } };
}

/** Chain time that changes every second. Use it only in small components that show seconds. */
export const useNow = () => useSyncExternalStore(subscribe, chainNow, chainNow);

/** Redraws only when `pick(now)` changes, for logic that flips at a known moment (a wait ending, an address getting ready). */
export function useClock<T extends string | number | boolean>(pick: (now: number) => T): T {
  const get = () => pick(chainNow());
  return useSyncExternalStore(subscribe, get, get);
}
