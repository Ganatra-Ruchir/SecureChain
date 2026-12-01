# Evidence console

Serve this directory locally (do not serve the repository or private checkpoint directory):

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory frontend
```

Open http://127.0.0.1:8000/. Import a checkpoint produced by automation/monitor.mjs. The console validates its schema and checksum, then allows filtering, pagination, local review transitions, review export and single-event policy export. No server or wallet integration is exposed. Notes are session-only until exported. Version 2 review archives retain ordered decisions and a checksum; import the exact checkpoint first, then restore the archive. Existing decisions cannot be silently replaced. Archives are operator-managed local files, not signed or authenticated audit records. Checksum is not authentication; the browser does not independently verify providers. There is no live status, real AI, or confirmed-incident classifier. Browser-level and accessibility testing remain outstanding.

The ML analysis panel fits an isolation forest on imported checkpoint history. It abstains when there is insufficient historical variation. Synthetic sample mode disables model training and review export. See ../ml/README.md for limits and dataset research.
