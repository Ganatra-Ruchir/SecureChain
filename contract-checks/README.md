# Offline contract security checks

This directory contains a synthetic authorization fixture for local EVM testing, not a production contract. No signing, broadcast, forks, live RPC, funds or private keys are used. Only run checks on trusted, authorized local sources and compiled artifacts.

Toolchain: Foundry v1.10.1 and Solidity 0.8.39, pinned in CI and configuration. Run from this directory:

```sh
forge build
forge lint
forge test --offline -vv
node audit.mjs out/AdminFixture.sol/AdminFixture.json fixture-policy.json fixture-audit.json
```

The tests check immutable owner, authorization rejection, exact modeled state and revision counts, and idempotency. The configured invariant campaign runs 128 sequences up to depth 32; fuzz tests run 256 cases. This is finite local testing, not formal proof or a third-party audit. The fixture deliberately contains no monetary operations, proxy or upgrade implementation.

The compiled ABI gate compares exact declared functions, errors, constructor, events, mutability and output types against an explicit operator-approved allowlist. Unexpected or missing declarations cause failure. The SHA-256 identifies the compiled runtime template, not the deployed bytecode, and not a signature. It cannot prove the ABI is complete, verify source equivalence or validate a live proxy. The report is deterministic, not AI. For other authorized contracts, create a separate allowlist and contract-specific invariants; do not interpret the fixture results as their security score. Never commit private audit inputs.

References: https://github.com/foundry-rs/foundry/releases/tag/v1.10.1 and https://www.soliditylang.org/blog/2026/11/19/solidity-0.8.39-release-announcement/.
