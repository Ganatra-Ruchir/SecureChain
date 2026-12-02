# SecureChain

**Read-only blockchain monitoring and security investigations.**

SecureChain helps developers and security analysts follow administrative changes in EVM smart contracts, inspect the evidence behind an observation, and manage an investigation from start to finish. It runs locally, without a wallet, private keys or a cloud account.

[![Automation tests](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/automation.yml/badge.svg?branch=main)](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/automation.yml)
[![Browser checks](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/browser.yml/badge.svg?branch=main)](https://github.com/Ganatra-Ruchir/SecureChain/actions/workflows/browser.yml)

[Quick start](#quick-start) · [Features](#what-you-can-do) · [Architecture](#how-it-works) · [Research](#machine-learning-research) · [Security](#security-and-limitations)

![SecureChain evidence console showing its built-in synthetic sample workspace](docs/images/console-overview.jpg)

*Actual local application screenshot. The sample data is fictional, not live blockchain activity.*

> **Project status:** Working development-stage security tool. It is not an audited product, a production monitoring service or an automatic vulnerability detector.

## Why SecureChain?

A contract pause, ownership transfer or upgrade can be a normal administrative action or something that needs investigation. A raw event log alone does not tell you which.

SecureChain brings the following tasks together: collect observations from an approved scope, compare two providers, keep a local record, find related evidence, and document the review. The operator makes the final security decision.

| Problem | How SecureChain helps |
| --- | --- |
| Reviewing isolated event logs | Groups related observations and provides a case timeline. |
| Relying on one data provider | Compares finalized block hashes and normalized logs from two configured providers. |
| Losing investigation history | Saves evidence and cases in a local ledger; supports backup recovery against a retained integrity anchor. |
| Repeating the same investigation | Lets users attach existing evidence, find related cases and export a reproducible private report. |
| Too much historical data | Fits a local anomaly model and highlights unusual observation patterns when sufficient data is available. |

## Quick start

### 1. Explore the console in your browser

Requirements: Git and Python 3. No JavaScript package installation is needed to use the console.

```bash
git clone https://github.com/Ganatra-Ruchir/SecureChain.git
cd SecureChain
python3 -m http.server 8000 --bind 127.0.0.1 --directory frontend
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) and select **Explore sample workspace** to try the evidence interface. The sample is fictional and cannot be exported as real review evidence.

Serve only the `frontend` directory, not the repository root or private data directories.

### 2. Run the tests

Use Node.js 22 or later from the repository root.

```bash
node --test automation/*.test.mjs
```

For the Chromium integration tests:

```bash
cd browser
npm install --ignore-scripts
npx --no-install playwright install chromium
node smoke.mjs
```

### 3. Monitor your approved contracts

Use two operator-approved HTTPS RPC endpoints from genuinely independent providers, and an explicit chain, contract and event policy.

```bash
node automation/monitor.mjs monitor.local.json
```

Prepare the local configuration using the [monitoring guide](automation/README.md). The configuration includes the checkpoint file path, starting height, provider endpoints, cycle count, interval and policy. The supported events are ownership changes, contract pauses and upgrades. Validate the event topics against the contract ABI.

The monitor processes at most one finalized block per cycle. It waits when both providers have not reached the next block and stops on a disagreement or invalid checkpoint. No credentials or example live endpoints are bundled.

Import the resulting checkpoint JSON into the console to start a real review. Keep configuration and evidence files private.

## What you can do

| Capability | What it provides |
| --- | --- |
| Finalized event monitoring | Scope-bound, read-only EVM data collection with two-provider agreement and bounded retries. |
| Evidence console | Search, filter, sort, paginate and review imported events. |
| Historical assurance | Recheck an explicitly selected interval of up to 100 historical blocks, including empty blocks, against both providers. |
| Case management | Create cases, assign an owner, attach evidence, add notes, resolve and reopen. |
| Cross-contract triage | Group observed logs from different contracts in the same transaction. |
| Investigation Lens | Find exact transaction matches and nearby events from the same contract, with an ordered case timeline. |
| Integrity and recovery | Verify ledger history against an independently retained anchor, reject stale writes and restore to a new file. |
| Private case reports | Produce a report bound to the anchored ledger, without raw log data or operator free text. |
| Anomaly analysis | Train an isolation forest locally on imported history; abstain when there is too little usable data. |
| Contract checks | Compare compiled ABI declarations against an allowlist and run local synthetic invariant tests. |

### Investigation Lens

![Actual investigation lens displaying a synthetic case timeline and related evidence](docs/images/investigation-lens.jpg)

*Actual application capture with fictional contract addresses, events and case labels.*

Select a case, choose a block window and click **Find related evidence**. The lens shows why each lead is related, then lets you attach an observation explicitly. A relationship is a lead to review, not proof of an attack.

## How it works

```mermaid
flowchart TD
    P["Approved chain, contracts and event topics"]
    A["RPC provider A"]
    B["RPC provider B"]
    V{"Finalized blocks and logs agree?"}
    STOP["Wait or stop for review"]
    C["Atomic local checkpoint"]
    H["Bounded historical recheck"]
    E["Browser evidence console"]
    M["Local anomaly analysis"]
    I["Cases and investigation lens"]
    L["Local case ledger"]
    R["Retained integrity anchor"]
    O["Private report or recovery"]
    P --> A
    P --> B
    A --> V
    B --> V
    V -->|Yes| C
    V -->|Not ready or disagree| STOP
    C --> H
    C --> E
    E --> M
    E --> I
    I -->|Explicit export| L
    R -->|Verify| L
    L --> O
```

The monitoring process and browser console are separate. The console works with imported local files and does not connect to a wallet or submit blockchain transactions. Browser edits remain in the session until exported. The command-line workspace provides durable local writes.

### A case from observation to resolution

```mermaid
stateDiagram-v2
    [*] --> Open: Link imported evidence
    Open --> Investigating: Assign owner and record reason
    Investigating --> Investigating: Add notes and evidence
    Investigating --> Resolved: Record resolution reason
    Resolved --> Investigating: Reopen with reason
```

For example, if two contracts emit administrative events in one transaction, create a case from the related group. Use the Investigation Lens to check nearby observations, compare them with the approved change record and document the outcome. SecureChain does not decide whether the change was malicious.

## Machine learning research

SecureChain keeps deterministic security observations separate from statistical models. A model score is a research signal, not an attack probability.

| Method | Current capability |
| --- | --- |
| Isolation forest | Fits 64 trees to historical 16-block windows using chronological training and calibration; scores unusual patterns or abstains. |
| Supervised numeric baseline | Trains three logistic heads for research labels, with family-disjoint chronological splits, frozen evaluation and quality gates. |
| Optional local language model | Orders evidence-grounded review suggestions using a separately installed model; explicitly labelled deterministic fallback is available. |
| Neural network benchmark | A separate retrospective Ethereum account-label experiment, not a deployed threat detector. |

### Recorded benchmark results

![Grouped bar chart comparing logistic baseline and neural network mean held-out metrics from the recorded experiment](docs/images/research-benchmark.svg)

The experiment used 4,681 historical account records (4,626 after cleaning), with 3,005 training, 803 validation and 818 held-out test records. Both models used the same held-out records and were evaluated across three random seeds.

| Mean held-out metric | Logistic baseline | Neural network |
| --- | ---: | ---: |
| Accuracy | 74.3% | 89.4% |
| Precision | 68.5% | 84.0% |
| Recall | 67.0% | 90.3% |
| F1 | 67.1% | 87.0% |
| Average precision | 73.0% | 94.0% |
| ROC AUC | 80.5% | 95.7% |
| Brier score (lower is better) | 0.176 | 0.076 |

These numbers describe **historical account-label classification only**. The dataset has noisy labels, is not an independent temporal evaluation, and has no explicit repository license. Related entities may still cross partitions. No source data or trained weights are redistributed. The results do not measure smart-contract vulnerability detection or live fraud detection.

[Full experiment](ml/real-benchmark.md) · [Raw recorded metrics](ml/real-benchmark-results.json) · [Dataset and evaluation protocol](ml/dataset-schema.md) · [ML guide](ml/README.md)

## Testing and evidence

The most recent verified integrated baseline for this documentation is [PR #13](https://github.com/Ganatra-Ruchir/SecureChain/pull/13), merged into main at [8bbd0ed](https://github.com/Ganatra-Ruchir/SecureChain/commit/8bbd0ed52b101a8f2712732619f2d84e3ed36bfa).

| Verification | Evidence on that baseline |
| --- | --- |
| Node regression suite | [92 passed, 0 failed](https://github.com/Ganatra-Ruchir/SecureChain/actions/runs/46792474021) |
| Chromium | [Mobile and desktop integration, evidence import, case workflows, export/restore and no external network](https://github.com/Ganatra-Ruchir/SecureChain/actions/runs/46792474052) |
| Contract fixture | [Local ABI checks, three fixture tests, 128 invariant sequences × depth 32, 256 fuzz cases](https://github.com/Ganatra-Ruchir/SecureChain/actions/runs/46792474056) |
| Release evidence | Browser assets and generated CycloneDX test-toolchain SBOM are packaged; a separate CI job checks the transferred SHA-256 manifest. |

The contract fixture is synthetic, not a production smart contract. Test counts refer to the cited revision; live badges and [Actions](https://github.com/Ganatra-Ruchir/SecureChain/actions) show subsequent runs. Passing these checks does not replace an independent audit.

## Repository guide

| Path | Purpose |
| --- | --- |
| [`frontend/`](frontend/) | Local HTML/CSS/JavaScript evidence and investigation console. |
| [`automation/`](automation/) | Monitoring, RPC agreement, checkpoint assurance and regression tests. |
| [`operations/`](operations/) | Shared case domain, anchored local storage, recovery and reports. |
| [`ml/`](ml/) | Research models, evaluation tools, local assistant and recorded benchmark. |
| [`contract-checks/`](contract-checks/) | ABI gate and local Solidity fixture checks. |
| [`browser/`](browser/) | Chromium integration tests and documentation screenshot capture. |

The active monitor, local operations CLI and console use Node.js and browser APIs without third-party runtime packages. Playwright and Foundry are development/test tools. Older Docker and frontend package scaffolding is legacy material, not a supported integrated stack.

## Security and limitations

| Protection | Boundary |
| --- | --- |
| RPC method allowlist, deadlines and bounded responses | Operator must configure trustworthy providers and network access. Agreement is not consensus proof. |
| Checkpoint and ledger hashes | Detect corruption; deliberate rollback requires an independently retained trusted anchor. |
| Atomic local writes and exclusive locks | Require a trusted local POSIX directory and filesystem. Stale locks need manual review. |
| Anchored private reports | Reproducible against a trusted ledger and anchor, but not anonymous, signed or independently authenticated. |
| Offline browser console | No external API calls are needed. Session changes require export; browser does not enforce external anchors. |

Use the tool only for explicitly authorized monitoring and analysis. Never publish private evidence, operator notes or configuration. There is no wallet integration, signing, transaction execution or automatic remediation.

**Not yet demonstrated:** authorized live-chain validation, independent real-world detection evaluation, external security audit, production uptime and large-scale recovery, authenticated multi-user operation, full supply-chain inventory and signed release provenance. No production-readiness or confirmed-incident accuracy claim is made.

If you discover a security issue, use GitHub's private vulnerability reporting if enabled, or contact the repository maintainer privately. Do not post private evidence in a public issue.

## Roadmap

- Contract behaviour baselines and prospective change intelligence.
- Historical incident replay with independently sourced evaluation data.
- Monitoring health and coverage reporting, extended stress and recovery tests.
- Independent model validation, wider accessibility checks and release assurance.

These are development goals, not promises of current functionality.

## Further reading

[Monitoring](automation/README.md) · [Console](frontend/README.md) · [Case operations](operations/README.md) · [Contract checks](contract-checks/README.md) · [Local AI assistant](ml/local-assistant.md)

## License

MIT.
