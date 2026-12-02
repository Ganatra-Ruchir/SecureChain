# Operations V2: local security case workspace

Use Node.js 22 or newer and a trusted, private local directory. The ledger is independent of the session-only evidence review archive. Ingest only authorized monitoring checkpoints. The workspace is not an incident classifier or authenticated team service.

```sh
mkdir -m 700 -p operations/local
node operations/local.mjs init operations/local/cases.local-workspace.json operations/local/initial.local-command.json
node operations/local.mjs inspect operations/local/cases.local-workspace.json
node operations/local.mjs anchor operations/local/cases.local-workspace.json
# Independently retain the verified anchor JSON before applying a change.
node operations/local.mjs apply operations/local/cases.local-workspace.json operations/local/change.local-command.json /trusted-offline/latest-anchor.json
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

## Retained integrity anchors and non-destructive recovery

Create an anchor from a validated nonempty ledger, then retain it in a separate trusted location (for example, offline media controlled by the operator). Keep the latest known-good anchor; an older anchor cannot detect removal of subsequent records.

```sh
node operations/local.mjs anchor operations/local/cases.local-workspace.json
node operations/local.mjs verify operations/local/cases.local-workspace.json /trusted-offline/latest-anchor.json
node operations/local.mjs recover operations/local/recovered.local-workspace.json operations/local/backup.local-workspace.json /trusted-offline/latest-anchor.json
```

The first command prints anchor JSON. Store it independently; do not overwrite the latest trusted anchor from an unverified ledger. Verify replays the complete ledger and checks the anchored revision, scope and record hash. Valid descendants are accepted, shorter histories and divergent anchored prefixes are rejected. This is neither authenticated time nor independent chain finality. It cannot detect rewriting after the retained revision or coordinated tampering with the anchor. The CLI requires an exact current-head anchor for every `apply`, checked under the writer lock before any mutation. `init` is explicit and exclusive; `inspect` and `apply` never treat a missing workspace as empty. After each successful write, independently retain the new head before another write. If the previous anchor matches only a prefix (including after a crash between commit and anchor retention), `verify` reports the revision difference; review the intervening operations before independently retaining a newer anchor. Do not advance the anchor merely to silence a warning. `inspect` is structural verification only; the browser remains session-only and does not enforce independently retained anchors. This is a breaking change to the local `apply` CLI and JavaScript API; callers must supply the anchor path.

Recovery requires a validated backup and retained anchor, writes a **new** destination using an exclusive lock and atomic POSIX hard-link publication, and refuses to overwrite an existing destination. Keep the damaged original for investigation. Use a trusted private directory and a filesystem that supports hard links and directory fsync. A crash may leave a lock or temporary file; inspect these manually after confirming no writer is active. If directory sync fails after publication, treat the result as uncertain and verify the destination before retrying. This workflow does not claim automatic crash recovery, external timestamping or authenticated multi-user operations.

## Cross-contract evidence triage and local operational context

The browser workspace and CLI `inspect` share a derived correlation report. A group requires observed logs from at least two distinct contracts in the same chain and transaction. Same-block proximity or event type alone never creates a group. Groups with evidence not yet linked to any case appear first, then newest block first; this is a work queue, not a threat severity estimate. Each group shows the exact evidence IDs, contract addresses, event kinds and case linkage. Select a group to create a case or attach its missing evidence to a selected non-resolved case. Case ownership, priority and resolution remain operator decisions. Multiple cases may legitimately reference the same evidence.

The report shows at most 100 groups and 100 logs per group, with full group counts and explicit completeness flags. The browser disables group actions for truncated groups. No network requests are introduced. The scope digest and imported event checksums are not independent proof of authorization, chain ancestry, or provider identity. Only import authorized checkpoints. Neither grouping nor case linkage proves a threat, causation, wallet ownership or attacker identity. This is deterministic correlation, not AI.

The health section reports the ledger's local checkpoint-ingest timestamp, height and integrity; live provider status is explicitly unknown. The timestamp is not a chain observation timestamp and cannot certify data freshness. Actual monitoring telemetry and live validation remain separate work.

## Private, verifiable case reports

```sh
node operations/local.mjs report operations/local/cases.local-workspace.json /trusted-offline/latest-anchor.json operations/local/investigation.local-report.json
node operations/local.mjs verify-report operations/local/cases.local-workspace.json /trusted-offline/latest-anchor.json operations/local/investigation.local-report.json
```

Reports require a current-head anchor and cannot overwrite existing paths. Verification regenerates the report from the anchored ledger and compares the exact serialized object, not merely its unkeyed hash. Reports identify evidence by chain, transaction, block and log index and record operator-assigned case state. Free text, actor and owner labels, raw data and topics are omitted. Case IDs, contract addresses, transaction hashes and checkpoint identifiers remain linkable and may themselves contain sensitive information; keep these reports private. No anonymization, independent finality, authenticated provenance or confirmed incident claim is made. Retain the matching historical ledger and anchor to reproduce a report after subsequent workspace changes.

Local inputs must be regular files, not terminal symlinks, directories or named pipes. Reads use POSIX nonblocking/no-follow flags and reject observed size or timestamp changes. These checks do not secure a directory writable by an adversary; parent-directory aliases, hard links and malicious filesystem manipulation remain outside the trust boundary.

## Case investigation lens

Select a case, choose a nearby block window, and use **Find related evidence**. The lens replays the local ledger and returns an ordered timeline of linked observations, plus up to 50 review leads ranked by exact transaction match and then proximity on the same chain and contract. The window is measured in blocks, not time. Inspect the reason and evidence identifier before attaching a lead. Any case change or window change invalidates the previous selection; resolved cases cannot attach evidence. Related cases are counted by shared evidence or candidate links. The lens never queries a network, infers identity or ownership, assigns threat likelihood, or claims causation. Results remain bounded by the imported checkpoint; missing observations do not establish safety. The feature is deterministic, not AI.

## Contract change intelligence

Register an expectation after importing a checkpoint and before importing the observation. The expectation requires an exact chain ID, contract address, supported event type, transaction hash and inclusive future block range. The range may contain at most 256 blocks and end at most 4,096 blocks beyond the current checkpoint. At most 200 expectations are retained. Each exact tuple is unique and can describe only one matching log. Multiple matching logs are marked ambiguous; cancellation, expiration and unmatched observations remain reviewable. Historical observations cannot be reclassified by adding a later expectation. The review queue is bounded to 100 observations, with unlinked observations first, and can initiate an operator-confirmed case.

CLI operation types: `register_change` with payload `{id,chainId,contract,kind,txHash,fromHeight,toHeight}`; `cancel_change` with payload `{id}` for pending expectations only. Standard anchored ledger write rules apply. Export the browser ledger to retain changes and use the existing local verification workflow. These expectations are local declarations, not independently authenticated approvals or proof of when the actual transaction was submitted. A match is not evidence of safety. No automatic remediation, chain write, or external network request is performed.

### Security command centre

The workspace summary and browser show unlinked review observations (including those outside the 100-row display), ambiguous unlinked observations, active unassigned cases and active operator-assigned high/critical cases. Unlinked ambiguous observations are ordered before other unlinked observations; this is deterministic workload triage, not AI, severity estimation or evidence of an attack. Select an existing active case and an unlinked review observation to attach it explicitly. The console distinguishes the selected import from the ledger checkpoint and shows scope/checksum prefixes; live provider health is always unknown offline. A matching checksum is not authenticated chain provenance.

### Versioned operational reports

New anchored case reports use version 2 and include aggregate command-centre workload, expectation counts, local ingest time and explicitly unknown offline provider health. No expectation identifiers, transaction details from unlinked observations, raw logs or operator free text are added. Existing case and checkpoint identifiers remain private and linkable. Verification still regenerates the exact report from the current-head anchored ledger; editing and recomputing an unkeyed report checksum is insufficient. Historical version 1 reports remain verifiable in their original format. Unknown versions fail closed. Retain the matching ledger and anchor; this is not independent chain authentication or live monitoring telemetry.

The recovery/stress suite also exercises the actual CLI commit followed by a missing anchor update, verifies that a stale anchor blocks writes, and restores to a separate file. Recovery of a valid descendant does not authenticate its unanchored suffix; independently review and retain the new head before resuming writes. The test uses synthetic local fixtures, not production recovery evidence.
