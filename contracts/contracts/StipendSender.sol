// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Test helper: pays with Solidity's transfer(), which forwards only 2,300 gas.
contract StipendSender {
    constructor() payable {}
    function give(address payable to) external { to.transfer(address(this).balance); }
}
