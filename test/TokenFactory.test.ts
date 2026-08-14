import { expect } from "chai";
import { ethers } from "hardhat";

describe("TokenFactory", function () {
  async function deployFactory() {
    const [creator, otherCreator] = await ethers.getSigners();
    const TokenFactory = await ethers.getContractFactory("TokenFactory");
    const factory = await TokenFactory.deploy();
    await factory.waitForDeployment();

    return { factory, creator, otherCreator };
  }

  it("creates a standard token and mints all supply to the creator", async function () {
    const { factory, creator } = await deployFactory();
    const supply = 1_000_000n;
    const rawSupply = ethers.parseUnits(supply.toString(), 18);

    const tx = await factory.createToken("Test Token", "TEST", supply);
    const receipt = await tx.wait();
    const event = receipt?.logs
      .map((log) => {
        try {
          return factory.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((log) => log?.name === "TokenCreated");

    const tokenAddress = event?.args.token;
    expect(tokenAddress).to.properAddress;

    const token = await ethers.getContractAt("PlatformToken", tokenAddress);
    expect(await token.name()).to.equal("Test Token");
    expect(await token.symbol()).to.equal("TEST");
    expect(await token.decimals()).to.equal(18);
    expect(await token.totalSupply()).to.equal(rawSupply);
    expect(await token.balanceOf(creator.address)).to.equal(rawSupply);
    expect(await token.balanceOf(await factory.getAddress())).to.equal(0);
  });

  it("emits TokenCreated with the expected values", async function () {
    const { factory, creator } = await deployFactory();
    const supply = 1_000_000n;

    const tx = await factory.createToken("Test Token", "TEST", supply);
    const receipt = await tx.wait();
    const event = receipt?.logs
      .map((log) => {
        try {
          return factory.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((log) => log?.name === "TokenCreated");

    expect(event?.args.creator).to.equal(creator.address);
    expect(event?.args.token).to.properAddress;
    expect(event?.args.name).to.equal("Test Token");
    expect(event?.args.symbol).to.equal("TEST");
    expect(event?.args.totalSupply).to.equal(supply);
  });

  it("rejects an empty name", async function () {
    const { factory } = await deployFactory();

    await expect(factory.createToken("", "TEST", 1_000_000n)).to.be.revertedWith(
      "Token name cannot be empty"
    );
  });

  it("rejects an empty symbol", async function () {
    const { factory } = await deployFactory();

    await expect(factory.createToken("Test Token", "", 1_000_000n)).to.be.revertedWith(
      "Token symbol cannot be empty"
    );
  });

  it("rejects zero supply", async function () {
    const { factory } = await deployFactory();

    await expect(factory.createToken("Test Token", "TEST", 0)).to.be.revertedWith(
      "Total supply must be greater than 0"
    );
  });

  it("allows the same wallet to create multiple distinct tokens", async function () {
    const { factory } = await deployFactory();

    const addresses = [];
    for (const symbol of ["TEST1", "TEST2", "TEST3"]) {
      const tx = await factory.createToken(`Token ${symbol}`, symbol, 1_000n);
      const receipt = await tx.wait();
      const event = receipt?.logs
        .map((log) => {
          try {
            return factory.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((log) => log?.name === "TokenCreated");
      addresses.push(event?.args.token);
    }

    expect(new Set(addresses).size).to.equal(3);
  });

  it("mints each wallet's token supply only to that wallet", async function () {
    const { factory, creator, otherCreator } = await deployFactory();
    const supplyA = 100n;
    const supplyB = 200n;

    const txA = await factory.connect(creator).createToken("Token A", "TA", supplyA);
    const receiptA = await txA.wait();
    const eventA = receiptA?.logs
      .map((log) => {
        try {
          return factory.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((log) => log?.name === "TokenCreated");

    const txB = await factory.connect(otherCreator).createToken("Token B", "TB", supplyB);
    const receiptB = await txB.wait();
    const eventB = receiptB?.logs
      .map((log) => {
        try {
          return factory.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((log) => log?.name === "TokenCreated");

    const tokenA = await ethers.getContractAt("PlatformToken", eventA?.args.token);
    const tokenB = await ethers.getContractAt("PlatformToken", eventB?.args.token);

    expect(await tokenA.balanceOf(creator.address)).to.equal(ethers.parseUnits(supplyA.toString(), 18));
    expect(await tokenA.balanceOf(otherCreator.address)).to.equal(0);
    expect(await tokenB.balanceOf(otherCreator.address)).to.equal(ethers.parseUnits(supplyB.toString(), 18));
    expect(await tokenB.balanceOf(creator.address)).to.equal(0);
  });
});
