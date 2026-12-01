// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Test stand-in for a TapeOut processor that really evaluates NAND-only netlists as TAP-02 describes:
/// signal 0 is 0, signal 1 is 1, inputs follow (bit i of the input bytes, least significant first),
/// each NAND record (0x00 a:u24 b:u24) adds one signal, and the outputs are the last nOut signals.
/// Lets the tests run the exact netlist we tape out on X Layer mainnet.
contract NetlistProcessor {
    struct C { bytes netlist; uint32 nIn; uint32 nOut; uint32 gates; }
    mapping(uint256 => C) private _c;
    uint256 public nextId = 1;

    function tapeout(bytes calldata nl, uint32 nIn, uint32 nOut) external returns (uint256 id) {
        require(nl.length % 7 == 0 && nOut >= 1 && nl.length / 7 >= nOut, "bad netlist");
        for (uint256 p; p < nl.length; p += 7) {
            require(nl[p] == 0x00, "bad opcode");
            uint256 limit = 2 + nIn + p / 7;
            require(_u24(nl, p + 1) < limit && _u24(nl, p + 4) < limit, "NAND: future signal");
        }
        id = nextId++;
        _c[id] = C(nl, nIn, nOut, uint32(nl.length / 7));
    }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        C storage c = _c[id];
        require(c.nOut != 0, "no circuit");
        return (c.nIn, c.nOut, 0, c.gates);
    }

    function netlist(uint256 id) external view returns (bytes memory) { return _c[id].netlist; }

    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory out) {
        C storage c = _c[id];
        require(c.nOut != 0, "no circuit");
        bytes memory nl = c.netlist;
        uint256 n = 2 + c.nIn + c.gates;
        uint8[] memory s = new uint8[](n);
        s[1] = 1;
        for (uint256 i; i < c.nIn; i++) {
            uint256 byteIx = i / 8;
            s[2 + i] = byteIx < inputs.length ? (uint8(inputs[byteIx]) >> (i % 8)) & 1 : 0;
        }
        uint256 k = 2 + c.nIn;
        for (uint256 p; p < nl.length; p += 7) {
            s[k++] = 1 - (s[_u24m(nl, p + 1)] & s[_u24m(nl, p + 4)]);
        }
        out = new bytes((c.nOut + 7) / 8);
        for (uint256 j; j < c.nOut; j++) {
            if (s[n - c.nOut + j] == 1) out[j / 8] = bytes1(uint8(out[j / 8]) | uint8(1 << (j % 8)));
        }
    }

    function _u24(bytes calldata b, uint256 p) private pure returns (uint256) {
        return (uint256(uint8(b[p])) << 16) | (uint256(uint8(b[p + 1])) << 8) | uint256(uint8(b[p + 2]));
    }

    function _u24m(bytes memory b, uint256 p) private pure returns (uint256) {
        return (uint256(uint8(b[p])) << 16) | (uint256(uint8(b[p + 1])) << 8) | uint256(uint8(b[p + 2]));
    }
}
