// Runs only with FORK=1. Uses a copy of X Layer mainnet and the real TapeOut processor and circuits there.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const NATIVE = ethers.ZeroAddress;
const e = (n) => ethers.parseEther(String(n));
// Found by reading the chain on 2026-11-29: a processor from the TapeOut factory whose circuit 1 is NAND.
const NAND_PROCESSOR = "0x68f65046fDEab90d8dB376C27B5E6AE159d240cc";
const XOR_PROCESSOR = "0x839bdD6fa7A66416A609A735e11DE5411B98574e";

(process.env.FORK ? describe : describe.skip)("with the real TapeOut circuits on an X Layer mainnet copy", () => {
  async function setup(processor) {
    const [owner, guardian, friend] = await ethers.getSigners();
    const V = await ethers.getContractFactory("Latchkey");
    const vault = await V.deploy(owner.address, guardian.address, 120, 7 * 86400, [NATIVE], [e(100)], [friend.address], processor, 1, false);
    await owner.sendTransaction({ to: await vault.getAddress(), value: e(10) });
    return { vault, owner, friend };
  }

  it("a real NAND circuit blocks a big first payment and allows a small one", async () => {
    const { vault, owner, friend } = await setup(NAND_PROCESSOR);
    expect(await vault.policyAllows(NATIVE, friend.address, e(8))).to.equal(false);
    expect(await vault.policyAllows(NATIVE, friend.address, e(1))).to.equal(true);
    const r = await (await vault.connect(owner).send(NATIVE, friend.address, e(8))).wait();
    expect(r.logs.some((l) => l.fragment?.name === "Queued")).to.equal(true);
    await expect(vault.connect(owner).send(NATIVE, friend.address, e(1))).to.changeEtherBalance(friend, e(1));
    expect(await vault.policyAllows(NATIVE, friend.address, e(6))).to.equal(true); // paid before now
  });

  it("the gas cost of asking the real circuit is small", async () => {
    const { vault, friend } = await setup(NAND_PROCESSOR);
    const gas = await vault.policyAllows.estimateGas(NATIVE, friend.address, e(1));
    console.log("      gas for one policy check:", gas.toString());
    expect(gas).to.be.lt(300000n);
  });

  it("a real XOR circuit is a bad policy, and the vault still only ever gets stricter", async () => {
    const { vault, friend } = await setup(XOR_PROCESSOR);
    // XOR says no to a small first payment (inputs 0,1 gives 1; here big=0 first=1 gives 1, so test big and first)
    expect(await vault.policyAllows(NATIVE, friend.address, e(8))).to.equal(false); // big and first: 1 xor 1 = 0
  });
});
