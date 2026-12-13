# Pilot operator runbook

## Start and save

Use the exact paths recorded during [deployment](PILOT-DEPLOYMENT.md). Repeat the export block in every terminal, including the backup shell. Start from the source root with `npm start`. Verify the site identity, permissions, expected project list, worker log and free disk space. Use one editor. Keep the independent checker outside the planning session.

Save forms explicitly where offered. Collection edits queue after about 700 ms. Wait for **All changes saved**, then reopen and verify the record. A pending-save browser warning is best effort. On **Save failed**, keep the tab open and follow [troubleshooting](PILOT-TROUBLESHOOTING.md). Backups capture committed data only.

## Capture and verify

Pause edits. Archive the existing state, original proposal and each correction separately according to the [independent procedure](INDEPENDENT-EVALUATION-PROCEDURE.md). Export JSON immediately after generation before reload. Keep PDF, all eight CSVs and original files under revision-specific names. JSON and PDF may include original plans. Only a complete backup includes the whole upload tree.

In the second terminal confirm the printed pilot paths before running the backup.

```sh
printf '%s\n' "$DATA_DIR" "$BACKUP_DIR"
test -f "$DATA_DIR/netarch.db" && test -d "$DATA_DIR/uploads" && npm run backup
```

Copy the exact snapshot directory basename from the successful command. Never select a snapshot solely by modification time.

```sh
read -r -p 'Verified snapshot basename: ' id
npm run backup:verify -- "$id"
```

Check source path, project names, project and upload counts, integrity and checksums. Protect a complete copy including manifest on approved encrypted off-machine storage outside retention. Separately preserve independent observations, reports and permit records. The watcher snapshots on startup and by default 86,400 seconds after completion. It retries failed captures after at most 30 seconds. Default retention is 14 verified snapshots per source, with protection for the newest populated snapshot. A capture can trigger pruning. Keep regulated originals outside the automatic pool.

## Isolated recovery and shutdown

After successful verification, prepare a new sibling preview. Leave the active paths unchanged.

```sh
npm run restore -- "$id"
```

Inspect the printed absolute preview path. Check it belongs to this pilot, then enter it below. Use an unused loopback port. This launches the built client and API against the preview only. Opening a preview can write SQLite metadata. Keep the verified snapshot immutable.

```sh
read -r -p 'Absolute preview directory: ' preview
case "$preview" in
  "$DATA_DIR".preview-*) test -f "$preview/netarch.db" && DATA_DIR="$preview" HOST=127.0.0.1 PORT=4101 ./node_modules/.bin/tsx server/index.ts ;;
  *) echo 'Stop. Unexpected preview path.' ;;
esac
```

Open http://127.0.0.1:4101 and verify records, calibration history, plans, surveys and export contents against the frozen state. Record snapshot ID, preview path, checks, reviewer and date. Stop the preview with Ctrl+C. Do not promote a preview or use --confirm during routine verification. See [backup recovery](BACKUPS.md) for separately approved recovery.

To shut down, finish saves and the final verified snapshot. Close the browser and press Ctrl+C in the foreground npm start terminal. Wait for both processes to exit. Confirm the local endpoint is no longer reachable with `curl -fsS "http://$HOST:$PORT/api/health"`. Restart with the same exports and `npm start`. Never remove WAL or SHM files as a restart step.
