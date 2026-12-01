// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @notice Synthetic local testing fixture; never deploy as a production contract.
contract AdminFixture {
    address public immutable owner;
    bool public paused;
    uint256 public revisions;
    error Unauthorized();
    event PauseChanged(bool paused, uint256 revision);

    constructor(address admin) {
        require(admin != address(0), "zero admin");
        owner = admin;
    }

    function setPaused(bool next) external {
        if (msg.sender != owner) revert Unauthorized();
        if (next == paused) return;
        paused = next;
        revisions += 1;
        emit PauseChanged(next, revisions);
    }
}
