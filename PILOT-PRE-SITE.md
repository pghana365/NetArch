# First building pilot — final pre-site checklist

Start with [site acquisition](PILOT-SITE-ACQUISITION.md) and record the [entry decision](PILOT-ENTRY-CRITERIA.md) before fieldwork.

See [building selection and written permission](BUILDING-SELECTION-CHECKLIST.md), [field sheets](FIELD-DATA-COLLECTION.md) and [independent comparison sequence](INDEPENDENT-EVALUATION-PROCEDURE.md). Keep completed copies outside Git.

**Hold for genuine site evidence.** No survey, proposal, independent results or engineer acceptance recorded. Audit Lab and regression fixtures are excluded.

Site and floor __________ Visit and zone __________ Authorization ID __________
Technician __________ Independent checker __________ Supervising engineer __________

## Before entering site data

- [ ] Confirm access, safe work, authorized areas, privacy and retention arrangements. Use one editor. Keep credentials and completed records out of Git.
- [ ] Obtain signed scope and decision rules in [PILOT-ACCEPTANCE.md](PILOT-ACCEPTANCE.md). Agree instruments, uncertainty, sample locations, operating conditions, exclusions and retest rules. No default threshold constitutes approval.
- [ ] Confirm private persistent storage and a separate protected off-machine archive. The prepared workspace paths below are for this environment only. Check availability of the local port. Keep the same exported paths for all pilot commands.

```sh
cd /workspace/NetArch
umask 077
export DATA_DIR=/workspace/NetArch-field-pilot/data
export BACKUP_DIR=/workspace/NetArch-field-pilot/backups
export HOST=127.0.0.1 PORT=4100
printf 'Data %s\nUploads %s/uploads\nBackups %s\n' "$DATA_DIR" "$DATA_DIR" "$BACKUP_DIR"
npm start
```

- [ ] On first launch confirm the project list is empty. Stop if Audit Lab appears. For backup commands use a second shell in the repository and repeat the path exports above. Avoid default production paths. Start a new project only when site identity is confirmed.

## Required intake and independent evidence

- [ ] For plan-based work, obtain the original plan, drawing revision and floor identity. Check orientation and distortion. Measure a calibration baseline and independent spans on both axes. Log landmarks, rooms, restricted polygons, inaccessible spaces and off-floor handoffs.
- [ ] Confirm users, concurrent clients, endpoints, services and requirements with the owner. Identify existing equipment by site label, manufacturer, model, revision, port and location. Obtain official documents, applicable ratings and dated quotes where available.
- [ ] Trace pathways and terminations. Record rack dimensions, U positions, clearance, loading and power evidence. Keep independent lengths outside the editor until estimates are frozen.
- [ ] Retain genuine raw Wi-Fi files, coordinate frame, receiver settings, capture timestamps, dBm, network and band. Reserve independent locations outside the planning dataset. Record unknowns, responsible person and revisit date. Never substitute zero for missing evidence.
- [ ] The checker records independent readings, method, uncertainty and evidence IDs before seeing predictions. Give the checker a separate restricted folder. The local folders alone do not enforce blindness.

## Preserve before comparing

- [ ] Save and reopen the existing survey. Check inventory, attachments and evidence references. Export the existing-state JSON, PDF and eight CSVs into a separate revision. Create a snapshot with `npm run backup`. Verify its exact ID using `npm run backup:verify -- "$id"` and open an isolated preview using [BACKUPS.md](BACKUPS.md). Stop on mismatch.
- [ ] Only then generate a proposal. Immediately choose **Documentation → Save pilot record (JSON)** before edits or refresh. Archive the original PDF, all CSVs, recommendation screens and a separately verified snapshot. Preserve raw uploads separately. Record version, IDs and checksums. Protect originals from replacement and automatic retention.
- [ ] Release predictions only after the independent observations are preserved. Complete all ten rows in a private copy of [PILOT-COMPARISONS.csv](PILOT-COMPARISONS.csv). Classify each discrepancy by input, assumption, calculation, site conditions or unresolved cause. Link corrections and retests without changing original rows.
- [ ] Complete [PILOT-DISCREPANCY-REPORT.md](PILOT-DISCREPANCY-REPORT.md) with actual evidence. Verify the final save, exports, backup and preview against originals. Obtain the engineer's dated disposition and restrictions.

Open prerequisites and owners ____________________   Next review __________
