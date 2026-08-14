// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract PlatformToken is ERC20 {
    uint8 private constant TOKEN_DECIMALS = 18;

    constructor(
        string memory tokenName,
        string memory tokenSymbol,
        uint256 totalSupply,
        address creator
    ) ERC20(tokenName, tokenSymbol) {
        require(bytes(tokenName).length > 0, "Token name cannot be empty");
        require(bytes(tokenSymbol).length > 0, "Token symbol cannot be empty");
        require(totalSupply > 0, "Total supply must be greater than 0");
        require(creator != address(0), "Creator cannot be zero address");

        _mint(creator, totalSupply * 10 ** TOKEN_DECIMALS);
    }
}
