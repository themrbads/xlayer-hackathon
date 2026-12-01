import { describe, expect, it } from "vitest";
import { toFunctionSelector } from "viem";
import { createWalletStore, orderWallets, type Detected } from "./wallet";
import { blockie } from "./ui/identicon";
import { friendly, reason } from "./errors";

const w = (rdns: string, uuid = rdns): Detected => ({ info: { uuid, name: rdns, icon: "", rdns }, provider: { request: async () => null } });

describe("wallet list (EIP-6963)", () => {
  it("puts OKX Wallet first, then known wallets, then the rest in arrival order", () => {
    const out = orderWallets([w("xyz.other"), w("io.rabby"), w("io.metamask"), w("com.okex.wallet"), w("abc.another")]);
    expect(out.map((d) => d.info.rdns)).toEqual(["com.okex.wallet", "io.metamask", "io.rabby", "xyz.other", "abc.another"]);
  });
  it("keeps one entry per wallet when it announces twice, and tells subscribers", () => {
    const s = createWalletStore();
    let calls = 0;
    s.subscribe(() => calls++);
    s.add(w("io.metamask", "a"));
    s.add(w("io.metamask", "a"));
    s.add(w("io.metamask", "b")); // same wallet, new uuid after a reload of the extension
    s.add(w("com.okex.wallet", "c"));
    expect(s.get().map((d) => d.info.uuid)).toEqual(["c", "a"]);
    expect(calls).toBe(2);
  });
  it("ignores announcements without a provider", () => {
    const s = createWalletStore();
    s.add({ info: { uuid: "x", name: "x", icon: "", rdns: "x" } } as any);
    expect(s.get()).toEqual([]);
  });
});

describe("identicon", () => {
  const a = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
  it("is the same picture for the same address, in any letter case", () => {
    expect(blockie(a)).toEqual(blockie(a));
    expect(blockie(a.toLowerCase())).toEqual(blockie(a));
  });
  it("differs for a look-alike address", () => {
    const twin = a.slice(0, 7) + "0".repeat(29) + a.slice(-6);
    expect(blockie(twin)).not.toEqual(blockie(a));
  });
  it("is mirrored left to right with 64 cells", () => {
    const b = blockie(a);
    expect(b.cells).toHaveLength(64);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) expect(b.cells[y * 8 + x]).toBe(b.cells[y * 8 + 7 - x]);
  });
});

describe("error words", () => {
  it("names a cancel in the wallet, without alarm", () => {
    const e = { code: 4001, message: "User rejected the request." };
    expect(reason(e)).toBe("rejected");
    expect(friendly(e)).toMatch(/cancelled it in your wallet/);
  });
  it("finds a rejection deep in the cause chain", () => {
    expect(reason({ shortMessage: "failed", cause: { cause: { code: 4001 } } })).toBe("rejected");
  });
  it("explains a missing fee", () => {
    expect(friendly({ shortMessage: "The total cost (gas * gas fee + value) of executing this transaction exceeds the balance of the account.", details: "insufficient funds for gas * price + value" })).toMatch(/enough OKB/);
  });
  it("explains the wrong network", () => {
    expect(friendly({ name: "ChainMismatchError", shortMessage: "The current chain of the wallet (id: 1) does not match the target chain for the transaction (id: 1952 – X Layer testnet)." })).toMatch(/different network/);
  });
  it("turns vault errors into plain words", () => {
    const cases: [string, RegExp][] = [["Held", /guardian can release/], ["NotGuardian", /Only the guardian/], ["TooMany", /list is full/], ["IsFrozen", /frozen/], ["UnlimitedApproval", /Unlimited/]];
    for (const [name, words] of cases) {
      expect(friendly({ shortMessage: "reverted", cause: { data: { errorName: name } } })).toMatch(words);
      expect(friendly({ message: `Execution reverted with reason: custom error ${name}()` })).toMatch(words);
    }
  });
  it("decodes a raw revert selector", () => {
    const data = toFunctionSelector("TooMany()");
    expect(friendly({ message: "execution reverted", data })).toMatch(/list is full/);
    expect(friendly({ message: `execution reverted: ${data}` })).toMatch(/list is full/);
  });
  it("says that a wallet request is already open", () => {
    expect(friendly({ code: -32002, message: "Request already pending" })).toMatch(/already has a request open/);
  });
});
