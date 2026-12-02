// The chain's clock, ticking between reads. Only the parts of the screen that show seconds (a ring, a
// countdown) subscribe to the tick, so a countdown moving does not redraw the whole app every second.
import { useSyncExternalStore } from "react";

let base = { chain: Math.floor(Date.now() / 1000), at: Date.now(), set: false };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const tell = () => subs.forEach((f) => f());

/** Chain time now, in seconds: the last block's time plus the time passed in this browser since it was read. */
export const chainNow = () => base.chain + Math.floor((Date.now() - base.at) / 1000);

/** Sets the clock from a read. A small step back is ignored (a quiet chain makes no new blocks, but its time still runs),
 *  so a countdown never jumps backwards; a big difference (the first read, another network) is taken as it is. */
export function setChainTime(chain: number, at = Date.now(), reset = false) {
  const guess = chainNow();
  const est = chain + Math.floor((Date.now() - at) / 1000);
  if (!reset && base.set && est < guess && guess - est < 120) return;
  base = { chain, at, set: true };
  tell();
}

function subscribe(f: () => void) {
  subs.add(f);
  if (!timer) timer = setInterval(tell, 1000);
  return () => { subs.delete(f); if (!subs.size && timer) { clearInterval(timer); timer = undefined; } };
}

/** Chain time that changes every second. Use it only in small components that show seconds. */
export const useNow = () => useSyncExternalStore(subscribe, chainNow, chainNow);

/** Redraws only when `pick(now)` changes, for logic that flips at a known moment (a wait ending, an address getting ready). */
export function useClock<T extends string | number | boolean>(pick: (now: number) => T): T {
  const get = () => pick(chainNow());
  return useSyncExternalStore(subscribe, get, get);
}
