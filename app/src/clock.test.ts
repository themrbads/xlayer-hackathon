import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// a fresh clock module for every test (it keeps its state at module level)
const fresh = async () => { vi.resetModules(); return import("./clock"); };

describe("takes (when a read replaces the clock)", () => {
  it("takes the first read, a reset, a step forward and a big step back", async () => {
    const { takes } = await fresh();
    expect(takes(1000, 900, false)).toBe(true); // first read
    expect(takes(1000, 990, true, true)).toBe(true); // reset
    expect(takes(1000, 1003, true)).toBe(true); // forward
    expect(takes(1000, 1000, true)).toBe(true); // same
    expect(takes(1000, 880, true)).toBe(true); // 120 s back: another network
  });
  it("ignores a small step back, so a countdown never jumps backwards", async () => {
    const { takes } = await fresh();
    expect(takes(1000, 999, true)).toBe(false);
    expect(takes(1000, 900, true)).toBe(false);
  });
});

describe("the tick", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_700_000_000_000); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("keeps running after a small step back is ignored", async () => {
    const { setChainTime, chainNow } = await fresh();
    setChainTime(5000);
    vi.advanceTimersByTime(10_000);
    expect(chainNow()).toBe(5010);
    setChainTime(5005); // a lagging node: ignored
    expect(chainNow()).toBe(5010);
    vi.advanceTimersByTime(3000);
    expect(chainNow()).toBe(5013);
  });

  it("ticks once a second while something listens", async () => {
    const clock = await fresh();
    clock.setChainTime(100);
    const seen: number[] = [];
    const unsub = clock.subscribe(() => seen.push(clock.chainNow()));
    vi.advanceTimersByTime(3100);
    expect(seen).toEqual([101, 102, 103]);
    unsub();
  });

  it("catches up at once when a paused timer is woken (a phone dropped its timers)", async () => {
    const clock = await fresh();
    clock.setChainTime(100);
    const seen: number[] = [];
    const unsub = clock.subscribe(() => seen.push(clock.chainNow()));
    vi.advanceTimersByTime(2100);
    expect(seen).toEqual([101, 102]);
    // the phone stops firing timers: the clock moves on but no timer runs
    vi.setSystemTime(Date.now() + 12_000);
    expect(seen).toEqual([101, 102]);
    clock.wake(); // coming back (visibilitychange, pageshow, focus, a touch)
    expect(seen.at(-1)).toBe(114);
    vi.advanceTimersByTime(1100);
    expect(seen.at(-1)).toBe(115); // and it keeps ticking with a fresh timer
    unsub();
  });

  it("a read coming back also restarts a dead timer", async () => {
    const clock = await fresh();
    clock.setChainTime(100);
    const seen: number[] = [];
    const unsub = clock.subscribe(() => seen.push(clock.chainNow()));
    vi.setSystemTime(Date.now() + 5000);
    clock.setChainTime(103); // behind the guess, so ignored, but it still wakes the tick
    expect(seen.at(-1)).toBe(105);
    vi.advanceTimersByTime(1100);
    expect(seen.at(-1)).toBe(106);
    unsub();
  });
});
