const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

const DAY = 24 * 3600;
const DELAY = 120; // 2 minutes, like the demo
const NATIVE = ethers.ZeroAddress;
const MAX = ethers.MaxUint256;
const e = (n) => ethers.parseEther(String(n));

async function deploy() {
  const [owner, guardian, friend, app, attacker, stranger] = await ethers.getSigners();
  const Token = await ethers.getContractFactory("MockToken");
  const usdc = await Token.deploy(false);
  const usdt = await Token.deploy(true);
  const Vault = await ethers.getContractFactory("Latchkey");
  const vault = await Vault.deploy(
    owner.address, guardian.address, DELAY, 7 * DAY,
    [NATIVE, await usdc.getAddress(), await usdt.getAddress()],
    [e(1), e(1000), e(1000)],
    [friend.address],
    NATIVE, 0, false
  );
  await owner.sendTransaction({ to: await vault.getAddress(), value: e(10) });
  await usdc.mint(await vault.getAddress(), e(5000));
  await usdt.mint(await vault.getAddress(), e(5000));
  return { vault, usdc, usdt, owner, guardian, friend, app, attacker, stranger };
}

async function queuedId(tx) {
  const r = await (await tx).wait();
  const ev = r.logs.map((l) => { try { return l.fragment ? l : null; } catch { return null; } }).filter(Boolean)
    .find((l) => l.fragment.name === "Queued");
  return ev.args.id;
}

describe("Latchkey", () => {
  describe("V1 setup", () => {
    it("records both keys, delay and starting rules", async () => {
      const { vault, owner, guardian, friend, usdc } = await loadFixture(deploy);
      expect(await vault.owner()).to.equal(owner.address);
      expect(await vault.guardian()).to.equal(guardian.address);
      expect(await vault.delay()).to.equal(DELAY);
      expect(await vault.dailyCap(await usdc.getAddress())).to.equal(e(1000));
      expect(await vault.isActiveRecipient(friend.address)).to.equal(true);
    });
    it("refuses the same key twice, a zero key and a bad delay", async () => {
      const [a, b] = await ethers.getSigners();
      const V = await ethers.getContractFactory("Latchkey");
      await expect(V.deploy(a.address, a.address, DELAY, DAY, [], [], [], NATIVE, 0, false)).to.be.revertedWithCustomError(V, "BadParams");
      await expect(V.deploy(a.address, ethers.ZeroAddress, DELAY, DAY, [], [], [], NATIVE, 0, false)).to.be.revertedWithCustomError(V, "BadParams");
      await expect(V.deploy(a.address, b.address, 5, DAY, [], [], [], NATIVE, 0, false)).to.be.revertedWithCustomError(V, "BadParams");
    });
    it("takes deposits of the native coin", async () => {
      const { vault } = await loadFixture(deploy);
      expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(e(10));
    });
  });

  describe("V2 recipients with a wait", () => {
    it("a new recipient cannot be used until the delay ends", async () => {
      const { vault, owner, app } = await loadFixture(deploy);
      await vault.connect(owner).addRecipient(app.address);
      expect(await vault.isActiveRecipient(app.address)).to.equal(false);
      const id = await queuedId(vault.connect(owner).send(NATIVE, app.address, e(0.1)));
      expect(id).to.equal(1n); // queued, not sent
      await time.increase(DELAY);
      expect(await vault.isActiveRecipient(app.address)).to.equal(true);
      await expect(vault.connect(owner).send(NATIVE, app.address, e(0.1)))
        .to.changeEtherBalance(app, e(0.1));
    });
    it("either key can cancel a pending recipient, only the owner can add", async () => {
      const { vault, owner, guardian, app, stranger } = await loadFixture(deploy);
      await vault.connect(owner).addRecipient(app.address);
      await vault.connect(guardian).removeRecipient(app.address);
      expect(await vault.recipientActiveAt(app.address)).to.equal(0);
      await expect(vault.connect(guardian).addRecipient(app.address)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(stranger).removeRecipient(app.address)).to.be.revertedWithCustomError(vault, "NotKey");
    });
    it("refuses a duplicate", async () => {
      const { vault, owner, friend } = await loadFixture(deploy);
      await expect(vault.connect(owner).addRecipient(friend.address)).to.be.revertedWithCustomError(vault, "AlreadySaved");
    });
  });

  describe("V3 instant send within the cap", () => {
    it("sends native coin and tokens to a saved address in one transaction", async () => {
      const { vault, usdc, usdt, owner, friend } = await loadFixture(deploy);
      await expect(vault.connect(owner).send(NATIVE, friend.address, e(0.4))).to.changeEtherBalance(friend, e(0.4));
      await vault.connect(owner).send(await usdc.getAddress(), friend.address, e(100));
      await vault.connect(owner).send(await usdt.getAddress(), friend.address, e(100));
      expect(await usdc.balanceOf(friend.address)).to.equal(e(100));
      expect(await usdt.balanceOf(friend.address)).to.equal(e(100));
    });
    it("the daily total adds up and resets on the next UTC day", async () => {
      const { vault, owner, friend } = await loadFixture(deploy);
      await vault.connect(owner).send(NATIVE, friend.address, e(0.6));
      expect(await vault.remainingToday(NATIVE)).to.equal(e(0.4));
      // 0.5 is over what is left, so it queues
      const id = await queuedId(vault.connect(owner).send(NATIVE, friend.address, e(0.5)));
      expect(id).to.be.gt(0n);
      const next = (Math.floor((await time.latest()) / DAY) + 1) * DAY;
      await time.increaseTo(next);
      expect(await vault.remainingToday(NATIVE)).to.equal(e(1));
    });
    it("only the owner can send", async () => {
      const { vault, guardian, friend } = await loadFixture(deploy);
      await expect(vault.connect(guardian).send(NATIVE, friend.address, 1)).to.be.revertedWithCustomError(vault, "NotOwner");
    });
  });

  describe("V4 delay queue", () => {
    it("an unknown address and an over-cap send both wait and cannot run early", async () => {
      const { vault, owner, friend, stranger } = await loadFixture(deploy);
      const a = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(0.1)));
      const b = await queuedId(vault.connect(owner).send(NATIVE, friend.address, e(5)));
      await expect(vault.execute(a)).to.be.revertedWithCustomError(vault, "TooEarly");
      await time.increase(DELAY);
      await expect(vault.execute(a)).to.changeEtherBalance(stranger, e(0.1));
      await expect(vault.execute(b)).to.changeEtherBalance(friend, e(5));
      await expect(vault.execute(a)).to.be.revertedWithCustomError(vault, "NotPending");
    });
    it("either key can cancel, and a cancelled action never runs", async () => {
      const { vault, owner, guardian, stranger } = await loadFixture(deploy);
      const a = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(1)));
      const b = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(1)));
      await vault.connect(guardian).cancel(a);
      await vault.connect(owner).cancel(b);
      await time.increase(DELAY);
      await expect(vault.execute(a)).to.be.revertedWithCustomError(vault, "NotPending");
      await expect(vault.execute(b)).to.be.revertedWithCustomError(vault, "NotPending");
    });
    it("a stranger cannot cancel", async () => {
      const { vault, owner, stranger } = await loadFixture(deploy);
      const a = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(1)));
      await expect(vault.connect(stranger).cancel(a)).to.be.revertedWithCustomError(vault, "NotKey");
    });
    it("an action that waits too long expires", async () => {
      const { vault, owner, stranger } = await loadFixture(deploy);
      const a = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(1)));
      await time.increase(DELAY + 7 * DAY + 1);
      await expect(vault.execute(a)).to.be.revertedWithCustomError(vault, "Expired");
    });
    it("a queued send does not count against the daily cap", async () => {
      const { vault, owner, friend, stranger } = await loadFixture(deploy);
      const a = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(2)));
      await time.increase(DELAY);
      await vault.execute(a);
      expect(await vault.remainingToday(NATIVE)).to.equal(e(1));
      await expect(vault.connect(owner).send(NATIVE, friend.address, e(1))).to.changeEtherBalance(friend, e(1));
    });
  });

  describe("V5 capped, expiring approvals", () => {
    it("a saved spender gets an approval up to the cap that expires", async () => {
      const { vault, usdc, owner, friend } = await loadFixture(deploy);
      const t = await usdc.getAddress();
      await vault.connect(owner).approveSpender(t, friend.address, e(500), DAY);
      expect(await usdc.allowance(await vault.getAddress(), friend.address)).to.equal(e(500));
      expect(await vault.remainingToday(t)).to.equal(e(500)); // an approval uses up the cap
      await expect(vault.expireApproval(t, friend.address)).to.be.revertedWithCustomError(vault, "NotExpired");
      await time.increase(DAY + 1);
      await vault.expireApproval(t, friend.address); // anyone
      expect(await usdc.allowance(await vault.getAddress(), friend.address)).to.equal(0);
    });
    it("refuses an unlimited approval, on the fast path and in the queue", async () => {
      const { vault, usdc, owner, friend, app } = await loadFixture(deploy);
      const t = await usdc.getAddress();
      await expect(vault.connect(owner).approveSpender(t, friend.address, MAX, DAY)).to.be.revertedWithCustomError(vault, "UnlimitedApproval");
      await expect(vault.connect(owner).approveSpender(t, app.address, MAX, DAY)).to.be.revertedWithCustomError(vault, "UnlimitedApproval");
    });
    it("an unsaved spender or an over-cap amount goes to the queue", async () => {
      const { vault, usdc, owner, friend, app } = await loadFixture(deploy);
      const t = await usdc.getAddress();
      const a = await queuedId(vault.connect(owner).approveSpender(t, app.address, e(10), DAY));
      const b = await queuedId(vault.connect(owner).approveSpender(t, friend.address, e(5000), DAY));
      expect(await usdc.allowance(await vault.getAddress(), app.address)).to.equal(0);
      await time.increase(DELAY);
      await vault.execute(a);
      await vault.execute(b);
      expect(await usdc.allowance(await vault.getAddress(), app.address)).to.equal(e(10));
      expect(await vault.approvalExpiry(t, app.address)).to.be.gt(0);
    });
    it("works with a USDT-style token and replaces an old approval", async () => {
      const { vault, usdt, owner, friend } = await loadFixture(deploy);
      const t = await usdt.getAddress();
      await vault.connect(owner).approveSpender(t, friend.address, e(100), DAY);
      await vault.connect(owner).approveSpender(t, friend.address, e(200), DAY);
      expect(await usdt.allowance(await vault.getAddress(), friend.address)).to.equal(e(200));
    });
    it("either key can revoke at once", async () => {
      const { vault, usdc, owner, guardian, friend } = await loadFixture(deploy);
      const t = await usdc.getAddress();
      await vault.connect(owner).approveSpender(t, friend.address, e(100), DAY);
      await vault.connect(guardian).revokeApproval(t, friend.address);
      expect(await usdc.allowance(await vault.getAddress(), friend.address)).to.equal(0);
    });
    it("no approvals for the native coin, no zero amounts, no durations over the limit", async () => {
      const { vault, usdc, owner, friend } = await loadFixture(deploy);
      await expect(vault.connect(owner).approveSpender(NATIVE, friend.address, 1, DAY)).to.be.revertedWithCustomError(vault, "BadParams");
      await expect(vault.connect(owner).approveSpender(await usdc.getAddress(), friend.address, 0, DAY)).to.be.revertedWithCustomError(vault, "BadParams");
      await expect(vault.connect(owner).approveSpender(await usdc.getAddress(), friend.address, 1, 91 * DAY)).to.be.revertedWithCustomError(vault, "BadParams");
    });
  });

  describe("V6 freeze", () => {
    it("either key freezes and nothing moves; both keys unfreeze", async () => {
      const { vault, owner, guardian, friend, stranger } = await loadFixture(deploy);
      const a = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(1)));
      await vault.connect(guardian).freeze();
      await expect(vault.connect(owner).send(NATIVE, friend.address, 1)).to.be.revertedWithCustomError(vault, "IsFrozen");
      await expect(vault.connect(owner).addRecipient(stranger.address)).to.be.revertedWithCustomError(vault, "IsFrozen");
      await time.increase(DELAY);
      await expect(vault.execute(a)).to.be.revertedWithCustomError(vault, "IsFrozen");
      await vault.connect(owner).cancel(a); // cancelling still works
      await vault.connect(owner).requestUnfreeze();
      expect(await vault.frozen()).to.equal(true);
      await vault.connect(guardian).requestUnfreeze();
      expect(await vault.frozen()).to.equal(false);
    });
    it("a fresh freeze clears half-done unfreeze requests", async () => {
      const { vault, owner, guardian } = await loadFixture(deploy);
      await vault.connect(owner).freeze();
      await vault.connect(owner).requestUnfreeze();
      await vault.connect(guardian).requestUnfreeze();
      await vault.connect(guardian).freeze();
      await vault.connect(owner).requestUnfreeze();
      expect(await vault.frozen()).to.equal(true);
    });
    it("a stranger cannot freeze", async () => {
      const { vault, stranger } = await loadFixture(deploy);
      await expect(vault.connect(stranger).freeze()).to.be.revertedWithCustomError(vault, "NotKey");
    });
  });

  describe("settings", () => {
    it("settings cannot be changed by calling them directly", async () => {
      const { vault, owner } = await loadFixture(deploy);
      await expect(vault.connect(owner).setDailyCap(NATIVE, e(100))).to.be.revertedWithCustomError(vault, "NotSelf");
      await expect(vault.connect(owner).setGuardian(owner.address)).to.be.revertedWithCustomError(vault, "NotSelf");
    });
    it("raising a cap waits in the queue and then applies", async () => {
      const { vault, owner } = await loadFixture(deploy);
      const data = vault.interface.encodeFunctionData("setDailyCap", [NATIVE, e(50)]);
      const id = await queuedId(vault.connect(owner).queueConfig(data));
      expect(await vault.dailyCap(NATIVE)).to.equal(e(1));
      await time.increase(DELAY);
      await vault.execute(id);
      expect(await vault.dailyCap(NATIVE)).to.equal(e(50));
    });
    it("either key can lower a cap at once, nobody can raise it that way", async () => {
      const { vault, guardian } = await loadFixture(deploy);
      await vault.connect(guardian).lowerDailyCap(NATIVE, e(0.2));
      expect(await vault.dailyCap(NATIVE)).to.equal(e(0.2));
      await expect(vault.connect(guardian).lowerDailyCap(NATIVE, e(5))).to.be.revertedWithCustomError(vault, "BadParams");
    });
    it("a failed setting reverts the whole run and can be retried or cancelled", async () => {
      const { vault, owner } = await loadFixture(deploy);
      const data = vault.interface.encodeFunctionData("setDelay", [1]); // below the minimum
      const id = await queuedId(vault.connect(owner).queueConfig(data));
      await time.increase(DELAY);
      await expect(vault.execute(id)).to.be.revertedWithCustomError(vault, "BadParams");
      expect((await vault.getAction(id)).done).to.equal(false);
    });
  });

  describe("attacks from the Reddit threads", () => {
    it("look-alike address: the send waits, the guardian cancels, nothing is lost", async () => {
      const { vault, owner, guardian, friend } = await loadFixture(deploy);
      // an address that shares the first and last characters with the saved one
      const real = friend.address;
      const fake = (real.slice(0, 8) + "0".repeat(28) + real.slice(-6)).toLowerCase();
      const before = await ethers.provider.getBalance(await vault.getAddress());
      const id = await queuedId(vault.connect(owner).send(NATIVE, fake, e(0.5)));
      expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(before);
      await vault.connect(guardian).cancel(id);
      await time.increase(DELAY * 10);
      await expect(vault.execute(id)).to.be.revertedWithCustomError(vault, "NotPending");
      expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(before);
    });

    it("drainer approval: an unlimited request is refused and a capped one expires", async () => {
      const { vault, usdc, owner, friend } = await loadFixture(deploy);
      const t = await usdc.getAddress();
      await expect(vault.connect(owner).approveSpender(t, friend.address, MAX, 365 * DAY)).to.be.reverted;
      await vault.connect(owner).approveSpender(t, friend.address, e(200), DAY);
      await time.increase(DAY + 1);
      await vault.expireApproval(t, friend.address);
      expect(await usdc.allowance(await vault.getAddress(), friend.address)).to.equal(0);
    });

    it("stolen owner key: the thief's address and withdrawal wait, the guardian freezes, funds stay", async () => {
      const { vault, usdc, owner, guardian, attacker } = await loadFixture(deploy);
      const t = await usdc.getAddress();
      const vaultAddr = await vault.getAddress();
      await vault.connect(owner).addRecipient(attacker.address);          // thief uses the owner key
      const id = await queuedId(vault.connect(owner).send(t, attacker.address, e(5000)));
      const evil = vault.interface.encodeFunctionData("setGuardian", [attacker.address]);
      const id2 = await queuedId(vault.connect(owner).queueConfig(evil));
      expect(await usdc.balanceOf(vaultAddr)).to.equal(e(5000));
      await vault.connect(guardian).freeze();                             // the alert reached the guardian
      await time.increase(DELAY * 100);
      await expect(vault.execute(id)).to.be.revertedWithCustomError(vault, "IsFrozen");
      await expect(vault.execute(id2)).to.be.revertedWithCustomError(vault, "IsFrozen");
      await vault.connect(guardian).cancel(id);
      await vault.connect(guardian).cancel(id2);
      await vault.connect(guardian).removeRecipient(attacker.address);
      expect(await usdc.balanceOf(vaultAddr)).to.equal(e(5000));
      expect(await vault.guardian()).to.equal(guardian.address);
    });

    it("stolen owner key: a thief cannot raise the cap and drain fast", async () => {
      const { vault, owner, friend } = await loadFixture(deploy);
      await expect(vault.connect(owner).setDailyCap(NATIVE, e(1000))).to.be.revertedWithCustomError(vault, "NotSelf");
      await vault.connect(owner).send(NATIVE, friend.address, e(1));
      const id = await queuedId(vault.connect(owner).send(NATIVE, friend.address, e(1)));
      expect(id).to.be.gt(0n); // second send of the day waits
    });

    it("stolen guardian key alone cannot move funds", async () => {
      const { vault, guardian, attacker } = await loadFixture(deploy);
      await expect(vault.connect(guardian).send(NATIVE, attacker.address, 1)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(guardian).addRecipient(attacker.address)).to.be.revertedWithCustomError(vault, "NotOwner");
      await expect(vault.connect(guardian).queueConfig("0x12345678")).to.be.revertedWithCustomError(vault, "NotOwner");
    });

    it("an off-chain signature cannot authorise anything: the vault has no ERC-1271", async () => {
      const { vault, owner } = await loadFixture(deploy);
      const sel = "0x1626ba7e"; // isValidSignature(bytes32,bytes)
      await expect(owner.call({ to: await vault.getAddress(), data: sel + "00".repeat(96) })).to.be.reverted;
    });

    it("random calls and unknown functions do nothing", async () => {
      const { vault, owner } = await loadFixture(deploy);
      await expect(owner.sendTransaction({ to: await vault.getAddress(), data: "0xdeadbeef" })).to.be.reverted;
    });
  });

  describe("policy circuit (TapeOut)", () => {
    const NAND = 0b0111; // output is 1 unless both inputs are 1
    async function withPolicy(table = NAND, info = [2, 1, 0]) {
      const base = await loadFixture(deploy);
      const proc = await (await ethers.getContractFactory("MockProcessor")).deploy();
      await proc.set(1, table, ...info, "0x1234");
      const Vault = await ethers.getContractFactory("Latchkey");
      const vault = await Vault.deploy(base.owner.address, base.guardian.address, DELAY, 7 * DAY, [NATIVE], [e(100)], [base.friend.address],
        await proc.getAddress(), 1, false);
      await base.owner.sendTransaction({ to: await vault.getAddress(), value: e(10) });
      return { ...base, vault, proc };
    }
    it("a big first payment to a new address waits even though the address is saved and under the cap", async () => {
      const { vault, owner, friend } = await withPolicy();
      const id = await queuedId(vault.connect(owner).send(NATIVE, friend.address, e(8))); // more than half of 10, first payment
      expect(id).to.be.gt(0n);
    });
    it("a small first payment goes through, and a big one goes through once the address has been paid before", async () => {
      const { vault, owner, friend } = await withPolicy();
      await expect(vault.connect(owner).send(NATIVE, friend.address, e(1))).to.changeEtherBalance(friend, e(1));
      expect(await vault.paidBefore(friend.address)).to.equal(true);
      await expect(vault.connect(owner).send(NATIVE, friend.address, e(6))).to.changeEtherBalance(friend, e(6));
    });
    it("a circuit can only add limits: an always-yes circuit does not open the fast lane", async () => {
      const { vault, owner, stranger } = await withPolicy(0b1111);
      const id = await queuedId(vault.connect(owner).send(NATIVE, stranger.address, e(0.1)));
      expect(id).to.be.gt(0n); // not saved, still waits
    });
    it("fails closed: a broken circuit, or one whose netlist changed, sends everything to the queue", async () => {
      const { vault, owner, friend, proc } = await withPolicy(0b1111);
      await expect(vault.connect(owner).send(NATIVE, friend.address, e(0.1))).to.changeEtherBalance(friend, e(0.1));
      await proc.setNetlist(1, "0x9999");
      expect(await vault.policyAllows(NATIVE, friend.address, 1)).to.equal(false);
      await proc.setNetlist(1, "0x1234");
      await proc.setBroken(1, true);
      expect(await vault.policyAllows(NATIVE, friend.address, 1)).to.equal(false);
      const id = await queuedId(vault.connect(owner).send(NATIVE, friend.address, e(0.1)));
      expect(id).to.be.gt(0n);
    });
    it("refuses a circuit with the wrong shape or a processor with no code", async () => {
      const [a, b, c] = await ethers.getSigners();
      const proc = await (await ethers.getContractFactory("MockProcessor")).deploy();
      await proc.set(1, NAND, 2, 2, 0, "0x01"); // two outputs
      await proc.set(2, NAND, 2, 1, 1, "0x01"); // has memory
      const V = await ethers.getContractFactory("Latchkey");
      await expect(V.deploy(a.address, b.address, DELAY, DAY, [], [], [], await proc.getAddress(), 1, false)).to.be.revertedWithCustomError(V, "BadParams");
      await expect(V.deploy(a.address, b.address, DELAY, DAY, [], [], [], await proc.getAddress(), 2, false)).to.be.revertedWithCustomError(V, "BadParams");
      await expect(V.deploy(a.address, b.address, DELAY, DAY, [], [], [], c.address, 1, false)).to.be.revertedWithCustomError(V, "BadParams");
    });
    it("the policy can only be changed through the queue", async () => {
      const { vault, owner, proc } = await withPolicy();
      await expect(vault.connect(owner).setPolicy(ethers.ZeroAddress, 0)).to.be.revertedWithCustomError(vault, "NotSelf");
      const data = vault.interface.encodeFunctionData("setPolicy", [ethers.ZeroAddress, 0]);
      const id = await queuedId(vault.connect(owner).queueConfig(data));
      await time.increase(DELAY);
      await vault.execute(id);
      expect(await vault.policyProcessor()).to.equal(ethers.ZeroAddress);
    });
    it("is also asked for approvals", async () => {
      const { vault, friend } = await withPolicy();
      const tok = await (await ethers.getContractFactory("MockToken")).deploy(false);
      await tok.mint(await vault.getAddress(), e(100));
      expect(await vault.policyAllows(await tok.getAddress(), friend.address, e(60))).to.equal(false); // big, first payment
      expect(await vault.policyAllows(await tok.getAddress(), friend.address, e(10))).to.equal(true);
    });
  });
});
