# SecureChain defensive automation

Run `node --test automation/policy.test.mjs` with Node.js 22 or newer. The evaluator accepts caller-supplied normalized events and a contract allowlist. Finality is an input assertion, not independently verified. Findings are review prompts, not confirmed attacks. Deduplication is batch-local; persistent checkpoints and chain reorganization handling are not implemented.

## Upstream roadmap
Use the stable OpenZeppelin Monitor series (v1.3.x at review time), not unreleased main-branch features: https://docs.openzeppelin.com/monitor . Verify the exact stable release and configuration schema before integrating. Next implement an authenticated read-only adapter, independently verify finality, durable event identities, bounded retries and recovery, and test with a local chain. Notifications remain disabled until authorized and configured. No signing, private keys, transaction execution, or arbitrary scripts. No live integration or compliance claim is made.
