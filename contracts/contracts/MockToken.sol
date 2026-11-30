// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Test token. With `usdtStyle` set it returns nothing from transfer and approve, and refuses to
/// change a non-zero allowance to another non-zero value, like USDT on Ethereum.
contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool public immutable usdtStyle;

    constructor(bool usdtStyle_) { usdtStyle = usdtStyle_; }

    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        _ret(true);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        if (usdtStyle) require(amount == 0 || allowance[msg.sender][spender] == 0, "zero first");
        allowance[msg.sender][spender] = amount;
        _ret(true);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    // USDT-style tokens return no data. Ending the call here makes that so.
    function _ret(bool v) private view {
        if (usdtStyle) { assembly { return(0, 0) } }
        v;
    }
}
