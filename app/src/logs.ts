// The X Layer public RPCs refuse eth_getLogs over more than 100 blocks, so history is read in
// 100-block pieces, a few at a time. Later polls only ask for blocks after the last one seen.
export const LOG_RANGE = 100n;

type Fetch<T> = (from: bigint, to: bigint) => Promise<T[]>;

export async function readInPieces<T>(fetchRange: Fetch<T>, from: bigint, to: bigint, parallel = 12): Promise<T[]> {
  const ranges: [bigint, bigint][] = [];
  for (let a = from; a <= to; a += LOG_RANGE) ranges.push([a, a + LOG_RANGE - 1n < to ? a + LOG_RANGE - 1n : to]);
  const out: T[][] = new Array(ranges.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(parallel, ranges.length) }, async () => {
    while (next < ranges.length) {
      const i = next++;
      out[i] = await fetchRange(ranges[i][0], ranges[i][1]);
    }
  }));
  return out.flat();
}
