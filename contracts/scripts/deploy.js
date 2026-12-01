// Deploys a demo Latchkey vault. Run: node --env-file=.env.local node_modules/.bin/hardhat run scripts/deploy.js --network xlayerTestnet
// The deployer is the owner. A throwaway guardian key is made once and kept in .env.local (git-ignored).
const fs = require("fs");
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const [owner] = await ethers.getSigners();
  if (!owner) throw new Error("Set DEPLOYER_KEY in the environment.");
  const net = await ethers.provider.getNetwork();

  let guardianKey = process.env.GUARDIAN_KEY;
  if (!guardianKey) {
    guardianKey = ethers.Wallet.createRandom().privateKey;
    fs.appendFileSync(".env.local", `GUARDIAN_KEY=${guardianKey}\n`);
  }
  const guardian = new ethers.Wallet(guardianKey);

  const delay = Number(process.env.DELAY_SECONDS || 120); // 2 minutes, for the demo
  const cap = ethers.parseEther(process.env.DAILY_CAP || "0.02");
  const deposit = ethers.parseEther(process.env.DEPOSIT || "0.05");
  const NATIVE = ethers.ZeroAddress;

  const balance = await ethers.provider.getBalance(owner.address);
  console.log(`chain ${net.chainId}, owner ${owner.address}, balance ${ethers.formatEther(balance)} OKB`);

  const Vault = await ethers.getContractFactory("Latchkey");
  const vault = await Vault.deploy(owner.address, guardian.address, delay, 7 * 24 * 3600, [NATIVE], [cap], [], NATIVE, 0, process.env.AGENT === "1");
  const receipt = await vault.deploymentTransaction().wait();
  const address = await vault.getAddress();
  console.log("vault", address, "block", receipt.blockNumber);

  await (await owner.sendTransaction({ to: address, value: deposit })).wait();
  console.log("deposited", ethers.formatEther(deposit), "OKB");

  const info = {
    chainId: Number(net.chainId),
    vault: address,
    fromBlock: receipt.blockNumber,
    deployTx: receipt.hash,
    owner: owner.address,
    guardian: guardian.address,
    delaySeconds: delay,
    dailyCapOKB: ethers.formatEther(cap),
    note: "Demo vault with throwaway keys and test money. Unaudited.",
  };
  fs.writeFileSync(`deployments/${hre.network.name}.json`, JSON.stringify(info, null, 2) + "\n");
  console.log("saved deployments/" + hre.network.name + ".json");
}
main().catch((e) => { console.error(e); process.exit(1); });
