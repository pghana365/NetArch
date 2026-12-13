# Pilot troubleshooting

Work from the [deployment](PILOT-DEPLOYMENT.md) source root with the same private paths. Record symptoms and time. Exclude secrets and site details from support messages.

| Symptom | Action |
|---|---|
| vite, tsx or concurrently missing | Check `node -v`, `npm -v` and `npm ls --depth=0`. In a clean source copy run `npm ci --include=dev`. Production-only dependency installs omit launch tools. |
| npm cannot write _cacache or reports ENOENT / EACCES | Confirm a writable private cache with `npm config get cache`. Set `export npm_config_cache="$PILOT_ROOT/npm-cache"` after confirming the root. Retry installation. Offline mode requires a previously populated cache. Keep integrity checks enabled. |
| node:sqlite missing or unsupported engine | Use the tested Node 24 runtime. Check `node -e "require('node:sqlite')"`. |
| python3 missing, missing fcntl or file_digest | Use Python 3.11+ on Linux. Repeat the import check in the deployment guide. The combined launcher stops sibling processes when a child exits. |
| Address in use, blank page or UI disconnected | Check the printed bind address and `curl -fsS "http://$HOST:$PORT/api/health"`. Use a free loopback port and restart npm start. Verify dist/index.html exists. Development proxy targets port 4000. |
| Unexpected project, absent uploads or empty catalog | Stop edits. Confirm absolute paths, owner and original pilot ID. The pilot profile disables demo seeding. An empty catalog needs documented products. Never import Audit Lab to fill gaps. |
| Save failed or request interrupted | Keep the browser open. Check server logs, health, disk space and directory access. Reconnect to the same instance. Retry a pending collection save through Documentation export and wait for All changes saved. Check each changed collection before resuming. Recheck separately submitted forms before resubmitting. |
| Upload rejected | HTTP 413 can mean the per-file limit, 120-megapixel raster limit or 25 MiB JSON body limit. HTTP 400 can mean unreadable image dimensions or missing PDF preview. HTTP 415 indicates unsupported content. Preserve the original and document any authorized derivative. Recheck calibration after resizing. |
| PDF or JSON export stalls | Stop parallel downloads. Check free space, memory, source files and server logs. Reports may embed multiple revisions. Check the downloaded file opens and matches the saved revision. Do not rely on partial output. |
| Backup worker reports missing database | A first-start race may resolve on retry. Confirm paths and a subsequent verified snapshot. Repeated failure, an unsafe path or permission error blocks collection. Check `df -h "$DATA_DIR" "$BACKUP_DIR"` and directory ownership. |
| Interrupted backup, invalid manifest or restore error | Preserve staging files. Ignore hidden capture and restore directories when choosing a snapshot. Verify the prior known-good ID, restore a preview and compare contents using [operations](PILOT-OPERATIONS.md). Take a new verified snapshot once storage is healthy. Escalate if no copy verifies. |

Do not reset SQLite, delete sidecars, replace uploads, relax permissions or point the application at production to troubleshoot a pilot.
