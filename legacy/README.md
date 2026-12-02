# Legacy scaffolding

These files are preserved from the earlier project architecture for reference only.

- `docker-compose.yml`: incomplete multi-service design. Its backend, ML service and container build files are not present. It also contains insecure example credential defaults and exposed development ports. **Do not run or deploy it.**
- `frontend/package.json`: former React/Vite dependency manifest. The active evidence console is static HTML, CSS and JavaScript and does not use this package.

The supported local workflow is documented in the [main README](../README.md). This directory is not an installable or runnable stack. No active source, test workflow or runtime dependency has been moved here.
