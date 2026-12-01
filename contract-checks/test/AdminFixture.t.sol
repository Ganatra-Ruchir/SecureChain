// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {AdminFixture} from "../src/AdminFixture.sol";

contract AdminHandler {
    AdminFixture public immutable fixture;
    bool public expectedPaused;
    uint256 public expectedRevisions;
    uint256 public authorizedAttempts;
    uint256 public unauthorizedAttempts;

    constructor() {
        fixture = new AdminFixture(address(this));
    }

    function authorizedChange(bool next) external {
        authorizedAttempts += 1;
        if (next != expectedPaused) {
            expectedPaused = next;
            expectedRevisions += 1;
        }
        fixture.setPaused(next);
    }

    function unauthorizedChange(bool next) external {
        unauthorizedAttempts += 1;
        UntrustedCaller stranger = new UntrustedCaller();
        require(!stranger.tryChange(fixture, next), "unauthorized mutation succeeded");
    }
}

contract UntrustedCaller {
    function tryChange(AdminFixture fixture, bool next) external returns (bool) {
        try fixture.setPaused(next) {
            return true;
        } catch (bytes memory reason) {
            require(reason.length == 4 && bytes4(reason) == AdminFixture.Unauthorized.selector, "unexpected rejection");
            return false;
        }
    }
}

contract AdminFixtureTest {
    AdminHandler private handler;

    function setUp() public {
        handler = new AdminHandler();
    }

    // Foundry discovers this target list; only the synthetic handler is fuzzed.
    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(handler);
    }

    function invariant_ownerAndStateAgreeWithModel() public view {
        AdminFixture fixture = handler.fixture();
        require(fixture.owner() == address(handler), "owner changed");
        require(fixture.paused() == handler.expectedPaused(), "pause mismatch");
        require(fixture.revisions() == handler.expectedRevisions(), "revision mismatch");
        require(fixture.revisions() <= handler.authorizedAttempts(), "revision bound");
    }

    function testFuzz_unauthorizedCannotChangeState(bool beforeValue, bool requestedValue) public {
        handler.authorizedChange(beforeValue);
        uint256 beforeRevision = handler.fixture().revisions();
        handler.unauthorizedChange(requestedValue);
        require(handler.fixture().paused() == beforeValue, "state changed");
        require(handler.fixture().revisions() == beforeRevision, "revision changed");
        require(handler.unauthorizedAttempts() == 1, "missing negative test");
    }

    function test_idempotentAuthorizedChange() public {
        handler.authorizedChange(true);
        handler.authorizedChange(true);
        require(handler.fixture().revisions() == 1, "duplicate revision");
    }
}
