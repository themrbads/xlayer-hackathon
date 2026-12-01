// Version 2: lists and the trail (fast loading), the look-alike hold, agent mode, and the 8-input policy
// circuit run as a real TAP-02 netlist.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture, mine } = require("@nomicfoundation/hardhat-network-helpers");
const { PRESETS, compile, evaluate, intended } = require("../circuits/policy");

const DAY = 24 * 3600;
const DELAY = 120;
const NATIVE = ethers.ZeroAddress;
const e = (n) => ethers.parseEther(String(n));

// An address that copies the first 4 and last 4 hex characters of `addr` with a different middle.
function lookalike(addr) {
  const h = addr.toLowerCase().slice(2);
  const middle = h.slice(4, 36).split("").map((c) => (c === "a" ? "b" : "a")).join("");
  return ethers.getAddress("0x" + h.slice(0, 4) + middle + h.slice(36));
}

async function deploy() {
  const [owner, guardian, friend, app, attacker, stranger] = await ethers.getSigners();
  const Token = await ethers.getContractFactory("MockToken");
  const usdc = await Token.deploy(false);
  const Vault = await ethers.getContractFactory("Latchkey");
  const vault = await Vault.deploy(owner.address, guardian.address, DELAY, 7 * DAY,
    [NATIVE, await usdc.getAddress()], [e(1), e(1000)], [friend.address], NATIVE, 0, false);
  await owner.sendTransaction({ to: await vault.getAddress(), value: e(10) });
  await usdc.mint(await vault.getAddress(), e(5000));
  return { vault, usdc, owner, guardian, friend, app, attacker, stranger };
}

async function queued(tx) {
  const r = await (await tx).wait();
  const vaultIface = (await ethers.getContractFactory("Latchkey")).interface;
  for (const l of r.logs) { try { const p = vaultIface.parseLog(l); if (p?.name === "Queued") return p.args.id; } catch {} }
  return null;
}

describe("Latchkey v2", () => {
  describe("lists: the app reads the vault without replaying history", () => {
    it("lists saved recipients with their times, and keeps the list right after removals", async () => {
      const { vault, owner, guardian, friend, app, stranger } = await loadFixture(deploy);
      await vault.connect(owner).addRecipient(app.address);
      await vault.connect(owner).addRecipient(stranger.address);
      await vault.connect(guardian).removeRecipient(friend.address);
      const [list, at] = await vault.savedList();
      expect([...list].sort()).to.deep.equal([app.address, stranger.address].sort());
      expect(at.every((t) => t > 0n)).to.equal(true);
    });
    it("lists tokens, payees and live approvals", async () => {
      const { vault, usdc, owner, friend } = await loadFixture(deploy);
      await vault.connect(owner).send(NATIVE, friend.address, e(0.1));
      await vault.connect(owner).approveSpender(await usdc.getAddress(), friend.address, e(10), DAY);
      expect(await vault.tokenList()).to.deep.equal([NATIVE, await usdc.getAddress()]);
      expect(await vault.payeeList()).to.deep.equal([friend.address]);
      let [t, s] = await vault.approvalList();
      expect(t).to.deep.equal([await usdc.getAddress()]);
      expect(s).to.deep.equal([friend.address]);
      await vault.connect(owner).revokeApproval(await usdc.getAddress(), friend.address);
      [t] = await vault.approvalList();
      expect(t.length).to.equal(0);
    });
    it("returns queued actions newest first, in pages", async () => {
      const { vault, owner, stranger } = await loadFixture(deploy);
      for (let i = 0; i < 3; i++) await vault.connect(owner).send(NATIVE, stranger.address, e(1 + i));
      const [ids, list] = await vault.getActions(0, 2);
      expect(ids.map(Number)).to.deep.equal([3, 2]);
      expect(list[0].amount).to.equal(e(3));
      const [ids2] = await vault.getActions(1, 10);
      expect(ids2.map(Number)).to.deep.equal([1]);
      const [none] = await (await (await ethers.getContractFactory("Latchkey")).deploy(
        owner.address, stranger.address, DELAY, DAY, [], [], [], NATIVE, 0, false)).getActions(0, 5);
      expect(none.length).to.equal(0);
    });
    it("caps the saved list so every check stays cheap", async () => {
      const { vault, owner } = await loadFixture(deploy);
      for (let i = 0; i < 31; i++) await vault.connect(owner).addRecipient(ethers.Wallet.createRandom().address);
      await expect(vault.connect(owner).addRecipient(ethers.Wallet.createRandom().address)).to.be.revertedWithCustomError(vault, "TooMany");
    });
  });

  describe("trail: history can be read one block at a time, newest first", () => {
    it("each block with events points back to the previous one, all the way to the deploy block", async () => {
      const { vault, owner, guardian, stranger } = await loadFixture(deploy);
      const blocks = [];
      for (const f of [
        () => vault.connect(owner).addRecipient(stranger.address),
        () => mine(50),
        () => vault.connect(owner).send(NATIVE, stranger.address, e(2)),
        () => mine(500),
        () => vault.connect(guardian).freeze(),
      ]) { const tx = await f(); if (tx?.wait) blocks.push((await tx.wait()).blockNumber); }
      // walk back from lastEventBlock
      const seen = [];
      let b = Number(await vault.lastEventBlock());
      const deployBlock = (await vault.deploymentTransaction().wait()).blockNumber;
      while (b !== 0) {
        seen.push(b);
        const logs = await vault.queryFilter(vault.filters.Trail(), b, b);
        expect(logs.length).to.equal(1);
        b = Number(logs[0].args.previousBlock);
      }
      // the deposit in the fixture had its own block too
      expect(seen.slice(0, 3)).to.deep.equal(blocks.reverse());
      expect(seen[seen.length - 1]).to.equal(deployBlock);
    });
    it("a deposit through the 2,300-gas stipend still works", async () => {
      const { vault } = await loadFixture(deploy);
      const Sender = await ethers.getContractFactory("StipendSender");
      const s = await Sender.deploy({ value: e(1) });
      await s.give(await vault.getAddress());
      expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(e(11));
    });
  });

  describe("look-alike addresses (address poisoning)", () => {
    it("knows a look-alike of a saved address and of a past payee", async () => {
      const { vault, owner, friend, stranger } = await loadFixture(deploy);
      expect(await vault.twinOf(lookalike(friend.address))).to.equal(friend.address);
      expect(await vault.twinOf(friend.address)).to.equal(NATIVE);
      expect(await vault.twinOf(stranger.address)).to.equal(NATIVE);
      await vault.connect(owner).send(NATIVE, stranger.address, e(0.1)); // queued, not paid yet
      expect(await vault.twinOf(lookalike(stranger.address))).to.equal(NATIVE);
    });
    it("a send to a look-alike is held: the delay passing is not enough, the guardian must release it", async () => {
      const { vault, owner, guardian, friend } = await loadFixture(deploy);
      const fake = lookalike(friend.address);
      const tx = vault.connect(owner).send(NATIVE, fake, e(5));
      await expect(tx).to.emit(vault, "LookalikeHeld").withArgs(1, fake, friend.address);
      await time.increase(DELAY + 1);
      await expect(vault.execute(1)).to.be.revertedWithCustomError(vault, "Held");
      await expect(vault.connect(owner).release(1)).to.be.revertedWithCustomError(vault, "NotGuardian");
      await vault.connect(guardian).release(1);
      await vault.execute(1);
      expect(await ethers.provider.getBalance(fake)).to.equal(e(5));
    });
    it("a look-alike that got saved anyway never uses the fast lane, and saving it is flagged", async () => {
      const { vault, owner, friend } = await loadFixture(deploy);
      const fake = lookalike(friend.address);
      await expect(vault.connect(owner).addRecipient(fake)).to.emit(vault, "LookalikeSaved").withArgs(fake, friend.address);
      await time.increase(DELAY + 1);
      expect(await vault.isActiveRecipient(fake)).to.equal(true);
      const id = await queued(vault.connect(owner).send(NATIVE, fake, e(0.01)));
      expect(id).to.equal(1n);
      expect((await vault.getAction(1)).held).to.equal(true);
    });
    it("the owner can still cancel a held send", async () => {
      const { vault, owner, friend } = await loadFixture(deploy);
      await vault.connect(owner).send(NATIVE, lookalike(friend.address), e(5));
      await vault.connect(owner).cancel(1);
      await expect(vault.connect(owner).execute(1)).to.be.revertedWithCustomError(vault, "NotPending");
    });
  });

  describe("agent mode: an AI agent holds the owner key, a human holds the guardian key", () => {
    it("either key turns it on at once; turning it off waits in the queue", async () => {
      const { vault, owner, guardian } = await loadFixture(deploy);
      await expect(vault.connect(guardian).markOwnerAsAgent()).to.emit(vault, "AgentModeSet").withArgs(true, guardian.address);
      await expect(vault.connect(owner).setAgentMode(false)).to.be.revertedWithCustomError(vault, "NotSelf");
      const id = await queued(vault.connect(owner).queueConfig(vault.interface.encodeFunctionData("setAgentMode", [false])));
      await time.increase(DELAY + 1);
      await vault.execute(id);
      expect(await vault.ownerIsAgent()).to.equal(false);
    });
    it("an agent cannot give an app permission to spend without waiting, even to a saved spender", async () => {
      const { vault, usdc, owner, guardian, friend } = await loadFixture(deploy);
      await vault.connect(guardian).markOwnerAsAgent();
      const id = await queued(vault.connect(owner).approveSpender(await usdc.getAddress(), friend.address, e(10), DAY));
      expect(id).to.equal(1n);
    });
    it("a prompt-injected agent tries to drain: it waits, the human cancels from the phone, nothing leaves", async () => {
      const { vault, owner: agent, guardian: human, attacker } = await loadFixture(deploy);
      await vault.connect(human).markOwnerAsAgent();
      await vault.connect(agent).send(NATIVE, attacker.address, e(10));
      await vault.connect(agent).addRecipient(attacker.address);
      await vault.connect(human).cancel(1);
      await vault.connect(human).removeRecipient(attacker.address);
      await time.increase(DELAY + 1);
      await expect(vault.execute(1)).to.be.revertedWithCustomError(vault, "NotPending");
      expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(e(10));
    });
  });

  describe("policy inputs", () => {
    it("packs the facts about a send into one byte that anyone can read", async () => {
      const { vault, owner, guardian, friend, stranger } = await loadFixture(deploy);
      // friend: saved at deploy (fresh), never paid. 6 of 10 OKB is big; cap is 1 OKB so it is heavy.
      expect(await vault.policyInputs(NATIVE, friend.address, e(6), false)).to.equal(1 | 2 | 8 | 16);
      expect(await vault.policyInputs(NATIVE, friend.address, e(0.1), false)).to.equal(2 | 16);
      expect(await vault.policyInputs(NATIVE, lookalike(friend.address), e(0.1), true)).to.equal(2 | 4 | 16 | 32);
      await time.increase(8 * DAY);
      await vault.connect(owner).send(NATIVE, friend.address, e(0.1));
      expect(await vault.policyInputs(NATIVE, friend.address, e(0.1), false)).to.equal(0);
      await vault.connect(guardian).markOwnerAsAgent();
      await vault.connect(guardian).freeze();
      await vault.connect(owner).requestUnfreeze();
      await vault.connect(guardian).requestUnfreeze();
      expect(await vault.policyInputs(NATIVE, friend.address, e(0.1), false)).to.equal(64 | 128);
      expect(await vault.policyInputs(NATIVE, stranger.address, e(0.1), false)).to.equal(2 | 16 | 64 | 128);
    });
  });

  describe("our own policy circuit, as a real netlist", () => {
    const std = compile(PRESETS.standard);
    const strict = compile(PRESETS.strict);

    it("the compiled circuits match their written rules on all 256 inputs", () => {
      for (const [p, c] of [[PRESETS.standard, std], [PRESETS.strict, strict]]) {
        for (let x = 0; x < 256; x++) expect(evaluate(c.netlist, c.nIn, c.nOut, x)[0]).to.equal(intended(p, x));
      }
    });

    async function withCircuit(c) {
      const base = await deploy();
      const P = await ethers.getContractFactory("NetlistProcessor");
      const proc = await P.deploy();
      await proc.tapeout(c.netlist, c.nIn, c.nOut);
      const Vault = await ethers.getContractFactory("Latchkey");
      const vault = await Vault.deploy(base.owner.address, base.guardian.address, DELAY, 7 * DAY, [NATIVE], [e(4)],
        [base.friend.address], await proc.getAddress(), 1, false);
      await base.owner.sendTransaction({ to: await vault.getAddress(), value: e(10) });
      return { ...base, vault, proc };
    }

    it("the Solidity evaluator gives the same answer as the reference evaluator on all 256 inputs", async () => {
      const { proc } = await withCircuit(std);
      for (let x = 0; x < 256; x++) {
        const out = await proc.eval(1, ethers.toBeHex(x, 1));
        expect(Number(out) & 1).to.equal(evaluate(std.netlist, 8, 1, x)[0]);
      }
    });

    it("Standard: a small payment to a known friend is fast; a newly saved address with a heavy amount waits", async () => {
      const { vault, owner, friend } = await withCircuit(std);
      // friend is fresh (saved at deploy) and 3 of a 4 OKB cap is heavy: waits
      expect(await queued(vault.connect(owner).send(NATIVE, friend.address, e(3)))).to.equal(1n);
      // a small one is fine
      expect(await queued(vault.connect(owner).send(NATIVE, friend.address, e(0.5)))).to.equal(null);
      await time.increase(8 * DAY);
      expect(await queued(vault.connect(owner).send(NATIVE, friend.address, e(3)))).to.equal(null);
    });

    it("Standard: after an unfreeze the vault stays careful for a day", async () => {
      const { vault, owner, guardian, friend } = await withCircuit(std);
      await vault.connect(guardian).freeze();
      await vault.connect(owner).requestUnfreeze();
      await vault.connect(guardian).requestUnfreeze();
      expect(await vault.policyAllows(NATIVE, friend.address, e(0.1))).to.equal(false);
      await time.increase(DAY + 1);
      expect(await vault.policyAllows(NATIVE, friend.address, e(0.1))).to.equal(true);
    });

    it("Standard: an agent's first payment to a saved address waits; a repeat payment is fast", async () => {
      const { vault, owner, guardian, friend } = await withCircuit(std);
      await vault.connect(guardian).markOwnerAsAgent();
      expect(await queued(vault.connect(owner).send(NATIVE, friend.address, e(0.1)))).to.equal(1n);
      await time.increase(DELAY + 1);
      await vault.execute(1);
      expect(await queued(vault.connect(owner).send(NATIVE, friend.address, e(0.1)))).to.equal(null);
    });

    it("Strict: every first payment waits", async () => {
      const { vault, owner, friend } = await withCircuit(strict);
      await time.increase(8 * DAY);
      expect(await queued(vault.connect(owner).send(NATIVE, friend.address, e(0.1)))).to.equal(1n);
    });

    it("measures the gas of a fast send through the Standard circuit", async () => {
      const { vault, owner, friend } = await withCircuit(std);
      await time.increase(8 * DAY);
      await vault.connect(owner).send(NATIVE, friend.address, e(0.1)); // small, known for 8 days: fast
      const r = await (await vault.connect(owner).send(NATIVE, friend.address, e(0.1))).wait();
      expect(await vault.nextActionId()).to.equal(1n); // nothing was queued
      console.log(`      fast send with the Standard circuit (mock evaluator): ${r.gasUsed} gas`);
      expect(r.gasUsed).to.be.lessThan(400_000n);
    });
  });
});
