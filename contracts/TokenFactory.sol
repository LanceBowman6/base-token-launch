// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PlatformToken} from "./PlatformToken.sol";

contract TokenFactory {
    event TokenCreated(
        address indexed creator,
        address indexed token,
        string name,
        string symbol,
        uint256 totalSupply
    );

    function createToken(
        string memory name,
        string memory symbol,
        uint256 totalSupply
    ) external returns (address) {
        require(bytes(name).length > 0, "Token name cannot be empty");
        require(bytes(symbol).length > 0, "Token symbol cannot be empty");
        require(totalSupply > 0, "Total supply must be greater than 0");

        PlatformToken token = new PlatformToken(name, symbol, totalSupply, msg.sender);

        emit TokenCreated(msg.sender, address(token), name, symbol, totalSupply);

        return address(token);
    }
}
