# NetArch backup and recovery

Run commands from the repository root on Linux with Python 3.11+ and the standard SQLite module. The backup process never imports the application or runs migrations. The API and backup process must receive the same DATA_DIR. Use a private, trusted filesystem that supports file locking, fsync and atomic directory renames.

## Capture and retention

- `npm run dev`, `npm run dev:server` and `npm start` run a worker alongside the API. It snapshots at startup and then every 86,400 seconds after completion. It logs failures to stderr and retries after up to 30 seconds. An initial retry is normal when the API is still creating a new database.
- `npm run backup` takes one verified snapshot. `npm run backup:watch` runs the same worker independently for a server launched another way. Run one worker per data directory.
- `DATA_DIR` defaults to `data`. `BACKUP_DIR` defaults to a sibling directory named `backups`. Set `BACKUP_KEEP` (default 14) and `BACKUP_INTERVAL_SECONDS` (default 86400) to positive integers. Keep backup and live paths disjoint and outside public directories. Ignore custom data and backup paths in version control.
- Each UTC timestamped snapshot has a unique suffix, a standalone SQLite database, a recursive uploads copy and a manifest with project IDs and names, counts, integrity status and SHA-256 hashes. SQLite's online backup API includes committed WAL records. Changes in SQLite's data version or upload hashes across capture cancel publication. Pause edits for a final cutover backup. Unsaved browser edits are outside SQLite.
- The worker verifies, flushes and renames a private staging directory before pruning. Retention counts verified snapshots per source path. The newest populated snapshot is protected even after an empty snapshot. Rollbacks, invalid snapshots, previews and restored directories are exempt. Monitor disk space and logs. Retention rechecks older snapshots and can be I/O intensive.
- This is local protection. Copy complete verified snapshot folders to separately secured off-machine storage. Files are unencrypted. Hashes detect accidental damage and cannot authenticate an untrusted backup. Do not start NetArch with DATA_DIR pointing inside a snapshot.

## Verify and preview

List IDs with `ls backups` or inspect your configured backup root. Replace the example ID below with a complete snapshot or rollback directory name.

```sh
id='snapshot-YYYYMMDDTHHMMSSffffffZ-xxxxxxxxxxxx'
npm run backup:verify -- "$id"
npm run restore -- "$id"
```

The restore command checks the manifest and source, copies to temporary storage, rechecks integrity, foreign keys, project and collection identities, upload references, sizes and hashes, then publishes a new sibling preview directory. A failure exits nonzero. No active files are replaced. Review the printed project list and launch the preview on a separate port if needed. Use the absolute directory printed by restore.

```sh
DATA_DIR='/absolute/path/to/data.preview-...' PORT=4100 ./node_modules/.bin/tsx server/index.ts
```

Check the intended project's floors, devices, connections and surveys in the isolated instance. Stop that instance before proceeding. Preview edits never change the snapshot.

## Approved recovery and rollback

Recovery operates on the **whole NetArch data directory**, including all projects and the catalog. For one older project, use the preview separately. There is no automatic merge.

1. Finish saving changes and stop the active API and any independent worker. Keep DATA_DIR pointing at the current database.
2. Run `npm run restore -- "$id" --confirm`. This repeats staging and verification and makes a verified, retention-exempt rollback snapshot of the current data before publishing a fresh restored directory. If the current database is missing or damaged, this step fails closed. Preserve the damaged source and use the separately verified preview for recovery.
3. Set DATA_DIR in the service configuration to the exact printed restored path, then start normally. For example, use `DATA_DIR='/absolute/path/to/data.restored-...' npm start`. Persist this setting across restarts. The command never switches the live server or overwrites an existing database.
4. Confirm project and attachment continuity. To roll back, stop the server and select the preserved original DATA_DIR again. Alternatively, verify and stage the printed rollback ID using the same procedure. Changes made since switching directories are separate. Back them up before switching back.

Run `npm test -- tests/backup.test.ts` for isolated recovery tests.
