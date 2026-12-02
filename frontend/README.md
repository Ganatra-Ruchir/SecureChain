# Evidence console

Serve this directory locally (do not serve the repository or private checkpoint directory):

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory frontend
```

Open http://127.0.0.1:8000/. Import a checkpoint produced by automation/monitor.mjs. The console validates its schema and checksum, then allows filtering, pagination, local review transitions, review export and policy export with one to three distinct event topics. No server or wallet integration is exposed. Notes are session-only until exported. Version 2 review archives retain ordered decisions and a checksum; import the exact checkpoint first, then restore the archive. Existing decisions cannot be silently replaced. Archives are operator-managed local files, not signed or authenticated audit records. Checksum is not authentication; the browser does not independently verify providers. There is no live status, real AI, or confirmed-incident classifier. Chromium smoke coverage is present; broader accessibility testing remains outstanding.

The ML analysis panel fits an isolation forest on imported checkpoint history. It abstains when there is insufficient historical variation. Synthetic sample mode disables model training and review export. See ../ml/README.md for limits and dataset research.

CI packages the tested console assets, generated browser-toolchain SBOM and generated dependency lockfile. A separate job verifies the transferred bundle SHA-256 and contained file manifest. This is transfer-integrity verification, not signed provenance or a complete inventory of legacy components.

Compatible newer checkpoint imports retain session review decisions only when the scope and full previous evidence prefix match, and appended events are strictly above the prior checkpoint height. Regressive or incompatible imports cannot silently discard decisions: export and reload to switch workspaces. Export a new archive after advancing. This checks evidence continuity, not consensus or ancestry of empty blocks.

Import a local `monitor-*.local-health.json` history in the security command centre. The shared CLI/browser validator checks schema, ordering and checksum. The console compares the last recorded advance separately against the selected checkpoint and case-ledger checkpoint; a mismatch does not establish corruption. A missing scan result may follow an actual advance. Clear or replace the history explicitly; invalid files clear previous display values. This is offline, session-only historical context, not live provider health or authenticated evidence. No external requests are made.

Release CI uses a checked-in npm lock and clean installation, checks the installed browser-toolchain CycloneDX inventory against locked package versions and SHA-512 values, and gates high/critical npm advisories. A separate job reconstructs the tracked-source tar from the same Git commit and compares it byte-for-byte. The evidence bundle itself includes generated SBOM metadata and is not claimed reproducible. The archive excludes private/untracked state; these controls are not signed provenance, binary reproducibility, or a full compiler/browser/OS dependency audit.

Targeted Chromium checks cover skip-link navigation, form-control labels, duplicate IDs, focus return, reduced-motion preference and 320px reflow. They do not constitute a WCAG conformance audit or assistive-technology testing.

The mechanical command centre uses local SVG rings, contract ranking and observed-block charts, case counts, and recorded monitoring outcomes. Counts derive from imported or explicitly synthetic records; no live health or coverage percentage is fabricated. Door and wheel transitions are bounded, non-blocking and respect reduced motion; the header motion control disables decorative effects. No chart dependency or network request is required.
