# Operations V2: local security case workspace

Use Node.js 22 or newer and a trusted, private local directory. The ledger is independent of the session-only evidence review archive. Ingest only authorized monitoring checkpoints. The workspace is not an incident classifier or authenticated team service.

```sh
mkdir -m 700 -p operations/local
node operations/local.mjs inspect operations/local/cases.local-workspace.json
node operations/local.mjs apply operations/local/cases.local-workspace.json operations/local/change.local-command.json
```

The command JSON has exactly four properties: expectedHead (null for a new ledger, otherwise the head returned by inspect), actor (local operator label), type, and payload. Supported operations:

| type | payload |
| --- | --- |
| ingest | Exact monitor checkpoint object, not a filename |
| create | id, title, severity (low/medium/high/critical), evidence (array of evidence IDs) |
| assign | id, owner |
| link | id, evidence (array of additional evidence IDs) |
| transition | id, to (investigating/resolved), reason |
| note | id, note |

Evidence IDs have the format chainId:txHash:logIndex. Cases must link actual imported evidence. Assign an owner before beginning investigation; resolve only from investigating with a reason; resolved cases may be reopened. Severity and status are operator assessments, not a confirmed incident or authenticated identity.

The ledger has a hash-chained sequence, explicit expected head for concurrent edits, strict checkpoint prefix extension, a single-writer lock and atomic POSIX file replacement with fsync. Limits: 32 MiB local file, 2,000 operations, 1,000 cases, 100 evidence links per case. A lock left after a crash requires manual inspection; never clear a live writer's lock. File mode 0600 does not replace a trusted directory, OS access controls or backups. Hashes do not prevent intentional rewriting or rollback, and evidence prefixes do not independently prove chain ancestry.

The browser case panel shares the same domain implementation. Import a real checkpoint, ingest it, select an evidence row, create a case, and assign/transition/note/link. Export the entire case ledger to retain session changes; import it in a fresh session or use it as the local CLI workspace file. Importing a case ledger does not automatically load the separate evidence review panel. Do not confuse exported case ledgers with event-review archives. Browser operations do not automatically write disk state or synchronize across tabs.

Tests: node --test automation/operations.test.mjs; browser smoke covers creation, assignment, resolution, export and restore. No public server, database deployment, authentication, credentials, signing, transactions, or automatic remediation is provided.
