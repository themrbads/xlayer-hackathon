// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Test stand-in for a TapeOut processor with 2-input, 1-output circuits.
/// A circuit is a four-entry truth table: bit i of `table` is the output for input byte i.
contract MockProcessor {
    struct C { uint8 table; uint32 nIn; uint32 nOut; uint32 nState; bytes netlist; bool broken; }
    mapping(uint256 => C) public circuits;

    function set(uint256 id, uint8 table, uint32 nIn, uint32 nOut, uint32 nState, bytes calldata netlist) external {
        circuits[id] = C(table, nIn, nOut, nState, netlist, false);
    }
    function setNetlist(uint256 id, bytes calldata netlist) external { circuits[id].netlist = netlist; }
    function setBroken(uint256 id, bool b) external { circuits[id].broken = b; }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        C storage c = circuits[id];
        require(c.nIn != 0, "no circuit");
        return (c.nIn, c.nOut, c.nState, 3);
    }
    function netlist(uint256 id) external view returns (bytes memory) { return circuits[id].netlist; }
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory) {
        C storage c = circuits[id];
        require(!c.broken, "broken");
        uint8 i = uint8(inputs[0]) & 3;
        return abi.encodePacked(uint8((c.table >> i) & 1));
    }
}
