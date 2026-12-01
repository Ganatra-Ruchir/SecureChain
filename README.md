# SecureChain

Defensive, read-only EVM contract event monitoring and evidence review. This is a development-stage open-source project, not an audited enterprise security product.

## Working components

- Offline normalized-event policy evaluation and journal deduplication.
- Explicit chain and contract scope, two-provider finalized block and log agreement.
- Atomic checkpoint and evidence persistence, exclusive writer lock, fail-closed recovery.
- Operator-configured HTTPS JSON-RPC transport with read-only method allowlist, bounded responses, no redirects, and request deadlines.
- Bounded serial monitoring cycles; deterministic evidence summaries (not AI).
- Node.js regression suite and GitHub Actions CI.

## Start

Requires Node.js 22+; automation has no third-party runtime dependencies.

```sh
node --test automation/*.test.mjs
node automation/monitor.mjs monitor.local.json
```

Create monitor.local.json locally with checkpoint (trusted writable path), startHeight (integer), primary and witness (independent operator-approved public HTTPS RPC endpoints without credentials), cycles (1–100), intervalMs (1000–3600000), and policy containing chainId, contracts (authorized addresses), events (topic and kind). Supported kinds: ownership_changed, contract_paused, contract_upgraded. Validate event signatures against the authorized contract ABI. Do not commit configuration or evidence.

The monitor scans one finalized block per cycle and stops on errors, including unavailable finality. Provider agreement is not consensus proof. Distinct hostnames are not proof of independent operators. Operator controls endpoint selection and network egress; never expose this transport as a public URL proxy.

See [automation notes](automation/README.md) for recovery and provenance limits.

## Architecture

Trusted operator configuration → read-only RPC pair → block/log agreement → atomic checkpoint → evidence review.

No signing, private keys, transaction submission, automatic remediation, or paid infrastructure required by the code. No claim of independent security certification, throughput, uptime, ML accuracy or live-chain validation is made. The old Docker Compose and frontend package manifest are legacy scaffolding, not a runnable integrated stack.

## Remaining work

Live-chain validation, dashboard and incident workflow, policy UI, static/invariant contract checks, dependency SBOM and artifact verification, browser testing, evidence-grounded AI integration. A passing regression suite is not a security audit.

## License

MIT.
