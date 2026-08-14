import { ethers, network } from "hardhat";

async function main() {
  if (network.name !== "baseSepolia" && network.name !== "baseMainnet") {
    throw new Error("Use --network baseSepolia or --network baseMainnet");
  }

  const TokenFactory = await ethers.getContractFactory("TokenFactory");
  const factory = await TokenFactory.deploy();
  await factory.waitForDeployment();

  const address = await factory.getAddress();
  const deploymentTx = factory.deploymentTransaction();

  console.log(`Network: ${network.name}`);
  console.log(`TokenFactory: ${address}`);
  console.log(`Transaction: ${deploymentTx?.hash ?? "unknown"}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
