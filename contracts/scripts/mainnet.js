// Puts Latchkey on X Layer mainnet with its own TapeOut policy circuits (decision D11 in the wiki).
//
// Steps, each skipped if already done (progress is saved in deployments/<network>.json):
//   1. create our TapeOut processor ("CPU")        0.1 BEM
//   2. mint NAND transistors on it, in one call    0.01 BEM (our mint price is 0)
//   3. tape out the Standard and Strict circuits   0.0013 OKB each
//   4. deploy a Latchkey vault that uses Standard  gas only
//
// Rehearse on a copy of mainnet first (no real money moves; a BEM holder is borrowed on the copy only):
//   FORK=1 REHEARSE=1 npx hardhat run scripts/mainnet.js
// Then for real (the deploy key comes from the environment, never from a file in the repo):
//   CONFIRM_MAINNET=yes OWNER=0x... GUARDIAN=0x... node --env-file=.env.mainnet.local node_modules/hardhat/internal/cli/bootstrap.js run scripts/mainnet.js --network xlayer
//   (run it from contracts/; with pnpm, node_modules/.bin/hardhat is a shell script that node cannot run)
// OWNER is the wallet you use in the app (for example your OKX Wallet extension). GUARDIAN is the phone wallet.
// The deploy key only pays for the deploy and keeps the processor and circuit NFTs; it gets no power over the vault.
const fs = require("fs");
const hre = require("hardhat");
const { ethers } = hre;
const { PRESETS, compile, evaluate, intended } = require("../circuits/policy");

const FACTORY = "0x1f09DAeFA827f02CBb40967cc91b259763760761";
const BEM = "0x60e62Efa9405d6873C5deaBD4E6CC91c25363952";
const NANDS_TO_MINT = 2000; // our two circuits use 40; the rest leaves room for custom rules later
const CIRCUITS = ["standard", "strict"];

const factoryAbi = [
  "function createCPU(string,string,string,uint256,uint256)",
  "function cpuCount() view returns (uint256)",
  "function cpus(uint256) view returns (address)",
  "function isCPU(address) view returns (bool)",
  "function deployFee() view returns (uint256)",
  "function protocolFee() view returns (uint256)",
];
const cpuAbi = [
  "function transistors() view returns (address)",
  "function TAPEOUT_FEE() view returns (uint256)",
  "function nextId() view returns (uint256)",
  "function tapeout(bytes,uint32,uint32) payable returns (uint256)",
  "function circuitInfo(uint256) view returns (uint32,uint32,uint32,uint32)",
  "function netlist(uint256) view returns (bytes)",
  "function eval(uint256,bytes) view returns (bytes)",
  "function ownerOf(uint256) view returns (address)",
];
const erc20 = ["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"];
const erc1155 = ["function mint(uint256,uint256)", "function balanceOf(address,uint256) view returns (uint256)"];

const say = (...a) => console.log(...a);
const okb = (w) => `${ethers.formatEther(w)} OKB`;
const bem = (u) => `${Number(u) / 1e8} BEM`;

async function signerFor() {
  if (process.env.REHEARSE) {
    // a fresh throwaway key on the mainnet copy, given OKB and borrowed BEM
    const w = ethers.Wallet.createRandom().connect(ethers.provider);
    await ethers.provider.send("hardhat_setBalance", [w.address, "0x" + ethers.parseEther("1").toString(16)]);
    const holder = "0x2ccf8aa17f5df9fb5d51c9de12135a913ff29f7a";
    await ethers.provider.send("hardhat_impersonateAccount", [holder]);
    await ethers.provider.send("hardhat_setBalance", [holder, "0x" + ethers.parseEther("1").toString(16)]);
    const h = await ethers.getSigner(holder);
    await (await new ethers.Contract(BEM, erc20, h).transfer(w.address, 20_000_000n)).wait(); // 0.2 BEM
    return w;
  }
  const [s] = await ethers.getSigners();
  if (!s) throw new Error("Set DEPLOYER_KEY in the environment.");
  return s;
}

async function main() {
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 196n) throw new Error(`This script is for X Layer mainnet (196), not ${net.chainId}.`);
  const live = !process.env.REHEARSE;
  if (live && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Real money: set CONFIRM_MAINNET=yes to go ahead.");
  const me = await signerFor();
  const file = `deployments/${live ? "xlayer" : "xlayer-rehearsal"}.json`;
  const state = live && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const save = () => fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n");

  // the circuits, checked against their written rules before anything is spent
  const built = {};
  for (const k of CIRCUITS) {
    const c = compile(PRESETS[k]);
    for (let x = 0; x < 256; x++) if (evaluate(c.netlist, 8, 1, x)[0] !== intended(PRESETS[k], x)) throw new Error(`${k} circuit is wrong for input ${x}`);
    built[k] = c;
  }

  const factory = new ethers.Contract(FACTORY, factoryAbi, me);
  const bemToken = new ethers.Contract(BEM, erc20, me);
  if ((await ethers.provider.getCode(me.address)) !== "0x") throw new Error("The deploy address has code (EIP-7702?). TapeOut's NAND mint would revert. Use a plain address.");
  say(`deployer ${me.address}: ${okb(await ethers.provider.getBalance(me.address))}, ${bem(await bemToken.balanceOf(me.address))}`);

  // 1. processor
  if (!state.processor) {
    const fee = await factory.deployFee();
    await (await bemToken.approve(FACTORY, fee)).wait();
    const tx = await factory.createCPU("Latchkey Policy", "LATCH", "Policy circuits for Latchkey vaults: one byte of facts about a send in, one bit out (1 = fast lane allowed). Rules: github.com/themrbads/xlayer-hackathon", 1_000_000, 0);
    const r = await tx.wait();
    const n = await factory.cpuCount();
    const touched = new Set(r.logs.map((l) => l.address.toLowerCase()));
    for (let i = n - 1n; i >= n - 5n && !state.processor; i--) {
      const a = await factory.cpus(i);
      if (touched.has(a.toLowerCase()) && (await factory.isCPU(a))) state.processor = a;
    }
    if (!state.processor) throw new Error("Could not find the new processor in the receipt.");
    state.processorTx = r.hash;
    save();
    say("1. processor", state.processor);
  } else say("1. processor (already)", state.processor);
  const cpu = new ethers.Contract(state.processor, cpuAbi, me);

  // 2. transistors
  const transistors = new ethers.Contract(await cpu.transistors(), erc1155, me);
  const need = CIRCUITS.filter((k) => !state[k]).reduce((s, k) => s + built[k].gates, 0);
  if ((await transistors.balanceOf(me.address, 0)) < BigInt(need)) {
    await (await bemToken.approve(await transistors.getAddress(), await factory.protocolFee())).wait();
    await (await transistors.mint(0, NANDS_TO_MINT)).wait();
    say(`2. minted ${NANDS_TO_MINT} NAND`);
  } else say("2. NAND (already)");

  // 3. tape out
  const tapeFee = await cpu.TAPEOUT_FEE();
  for (const k of CIRCUITS) {
    if (state[k]) { say(`3. ${k} (already) circuit ${state[k].id}`); continue; }
    const c = built[k];
    const r = await (await cpu.tapeout(c.netlist, c.nIn, c.nOut, { value: tapeFee })).wait();
    // the circuit NFT is minted to us: its ERC-721 Transfer event carries the new id
    const TRANSFER = ethers.id("Transfer(address,address,uint256)");
    const mintLog = r.logs.find((l) => l.address.toLowerCase() === state.processor.toLowerCase() && l.topics[0] === TRANSFER && l.topics.length === 4
      && BigInt(l.topics[1]) === 0n && BigInt(l.topics[2]) === BigInt(me.address));
    if (!mintLog) throw new Error(`${k}: no circuit NFT minted in the receipt`);
    const id = BigInt(mintLog.topics[3]);
    const [nIn, nOut, nState, gates] = await cpu.circuitInfo(id);
    if (Number(nIn) !== 8 || Number(nOut) !== 1 || Number(nState) !== 0 || Number(gates) !== c.gates) throw new Error(`${k}: circuitInfo does not match`);
    if ((await cpu.netlist(id)).toLowerCase() !== "0x" + c.netlist.toString("hex")) throw new Error(`${k}: stored netlist differs`);
    for (let x = 0; x < 256; x++) {
      const out = Number(await cpu.eval(id, ethers.toBeHex(x, 1))) & 1;
      if (out !== intended(PRESETS[k], x)) throw new Error(`${k}: the real processor disagrees on input ${x}`);
    }
    state[k] = { id: Number(id), name: PRESETS[k].name, gates: c.gates, tx: r.hash };
    save();
    say(`3. ${k}: circuit ${id}, ${c.gates} gates, owner ${await cpu.ownerOf(id)}, all 256 inputs checked on chain`);
  }

  // 4. vault
  if (!state.vault) {
    const guardian = process.env.GUARDIAN || (live ? null : ethers.Wallet.createRandom().address);
    if (!guardian) throw new Error("Set GUARDIAN to the guardian's address (a phone wallet).");
    const owner = process.env.OWNER || (live ? null : me.address);
    if (!owner) throw new Error("Set OWNER to the wallet you will use in the app (for example your OKX Wallet extension address).");
    if (!ethers.isAddress(owner) || !ethers.isAddress(guardian)) throw new Error("OWNER and GUARDIAN must be full 0x addresses.");
    if (owner.toLowerCase() === guardian.toLowerCase()) throw new Error("OWNER and GUARDIAN must be different wallets: that is the whole point of the second key.");
    const cap = ethers.parseEther(process.env.DAILY_CAP || "0.01");
    const delay = Number(process.env.DELAY_SECONDS || 300);
    const Vault = await ethers.getContractFactory("Latchkey", me);
    const v = await Vault.deploy(owner, guardian, delay, 7 * 24 * 3600, [ethers.ZeroAddress], [cap], [], state.processor, state.standard.id, false);
    const r = await v.deploymentTransaction().wait();
    Object.assign(state, { chainId: 196, vault: await v.getAddress(), fromBlock: r.blockNumber, deployTx: r.hash, owner, deployer: me.address, guardian, delaySeconds: delay, dailyCapOKB: ethers.formatEther(cap), note: "Unaudited. Small amounts only." });
    save();
    say("4. vault", state.vault, "policy", state.processor, "#" + state.standard.id);
  } else say("4. vault (already)", state.vault);

  const vault = await ethers.getContractAt("Latchkey", state.vault, me);
  say(`   policyProcessor ${await vault.policyProcessor()}, circuit ${await vault.policyCircuit()}`);
  say(`done. Spent so far: ${okb(await ethers.provider.getBalance(me.address))} left, ${bem(await bemToken.balanceOf(me.address))} left. Saved ${file}`);
}

main().catch((e) => { console.error(e.shortMessage || e.message); process.exit(1); });
