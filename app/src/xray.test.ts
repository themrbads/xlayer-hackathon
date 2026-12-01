import { describe, expect, it } from "vitest";
import { recentTransfers, verdict } from "./xray";

const A = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" as const;
const wallet = { contract: false, nonce: 4, balance: 1n };

describe("address X-ray", () => {
  it("puts the worst news first", () => {
    expect(verdict(wallet, { saved: "active", paidBefore: true, twin: A, twinName: "Rent" }, []).tone).toBe("danger");
    expect(verdict(wallet, { saved: null, paidBefore: false }, [{ token: A, to: A, value: 0n, block: 1n }]).tone).toBe("danger");
    expect(verdict(wallet, { saved: "active", paidBefore: false }, []).tone).toBe("safe");
    expect(verdict({ ...wallet, nonce: 0 }, { saved: null, paidBefore: false }, []).text).toMatch(/never sent/);
    expect(verdict({ ...wallet, contract: true }, { saved: null, paidBefore: false }, []).text).toMatch(/contract/);
  });

  it("reads the latest 2,000 blocks in 100-block pieces and stops when asked", async () => {
    const asked: [bigint, bigint][] = [];
    const client: any = {
      getBlockNumber: async () => 5000n,
      getLogs: async ({ fromBlock, toBlock }: any) => { asked.push([fromBlock, toBlock]); return fromBlock === 4901n ? [{ address: A, args: { to: A, value: 0n }, blockNumber: 4950n }] : []; },
    };
    const r = await recentTransfers(client, A, [A], new AbortController().signal);
    expect(asked.length).toBe(20);
    expect(asked.every(([a, b]) => b - a === 99n)).toBe(true);
    expect(r.from).toBe(3001n);
    expect(r.found).toHaveLength(1);

    const stop = new AbortController(); stop.abort();
    await expect(recentTransfers(client, A, [A], stop.signal)).rejects.toThrow();
  });

  it("handles a young chain", async () => {
    const asked: [bigint, bigint][] = [];
    const client: any = { getBlockNumber: async () => 150n, getLogs: async ({ fromBlock, toBlock }: any) => { asked.push([fromBlock, toBlock]); return []; } };
    await recentTransfers(client, A, [A], new AbortController().signal);
    expect(asked).toEqual([[51n, 150n], [0n, 50n]]);
  });
});
