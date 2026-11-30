require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

// Deploy key comes from the environment, never from a file in the repo.
const accounts = process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [];

module.exports = {
  solidity: { version: "0.8.24", settings: { evmVersion: "paris", optimizer: { enabled: true, runs: 200 } } },
  networks: {
    // FORK=1 runs the tests against a copy of X Layer mainnet, to try the real TapeOut circuits.
    hardhat: process.env.FORK ? { forking: { url: "https://rpc.xlayer.tech" }, chainId: 196 } : {},
    xlayer: { url: "https://rpc.xlayer.tech", chainId: 196, accounts },
    xlayerTestnet: { url: "https://testrpc.xlayer.tech/terigon", chainId: 1952, accounts },
  },
};
