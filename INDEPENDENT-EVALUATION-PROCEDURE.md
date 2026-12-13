# Independent engineering evaluation

**Pending site authorization and field evidence.** Use the [selection form](BUILDING-SELECTION-CHECKLIST.md) and [field record](FIELD-DATA-COLLECTION.md). A visit, generated report or successful restore alone cannot establish engineering accuracy.

## 1. Freeze scope and separate the work

1. The engineer signs [acceptance rules](PILOT-ACCEPTANCE.md) before disclosure. Identify comparison objects, units, scenarios, applicable standards, sampling, uncertainty treatment, tolerances, warning conditions, exclusions and retest rules. Record rule revision ____ Engineer ____ Date ____.
2. The coordinator gives both parties the same approved drawing revision, baseline, requirements, constraints and load cases. Identify shared inputs explicitly. Keep independent spans, held-out survey points and checker calculations separate from planning inputs.
3. The checker uses a private field sheet and independent calculations before seeing any NetArch prediction, screenshots, recommendations or proposal. Keep results in an access-restricted archive. A folder name alone provides no isolation. Record checker ____ No prior exposure confirmed ____ Evidence manifest and hash ____ Freeze time and zone ____ Custodian ____.
4. If exposure occurs, record which results were visible. Mark affected comparisons Unverified pending an independent repeat. Do not replace the original record.

## 2. Preserve NetArch results

Follow [pre-site isolation instructions](PILOT-PRE-SITE.md) on approved storage. In this workspace the pilot database is under `/workspace/NetArch-field-pilot/data`, uploads under `data/uploads` within that pilot root and snapshots under `/workspace/NetArch-field-pilot/backups`. Check DATA_DIR and BACKUP_DIR in every shell. Stop if production paths or Audit Lab appear.

Save and reopen the surveyed state. Archive raw sources and the existing-state reports. Verify a snapshot before generating the proposal. Generate once, pause editing and save the pilot JSON immediately, followed by PDF, all eight CSVs and recommendation screens. Record software version, project ID, proposal revision, time, export checksums and snapshot ID. Preserve the proposal before entering independent checks or measured overrides.

For both states and final closeout, run `npm run backup` with the pilot paths, set `id` to the exact printed snapshot ID, then run `npm run backup:verify -- "$id"` and `npm run restore -- "$id"` for a separate preview. Follow [recovery instructions](BACKUPS.md) using the printed preview directory and an unused port distinct from the active pilot. Compare project identity, counts, calibration, revisions and upload hashes. Log discrepancies and stop release on mismatch. Archive the verified snapshot outside retention with the separately protected external records and exports. Never promote the preview during evaluation.

Snapshot ID ____ Preview path ____ Verification record ____ Reviewer / date ____  
Proposal manifest ____ Freeze time and zone ____ Custodian ____  
Both records sealed ____ Release authorized by ____ Date/time ____

## 3. Compare after release

Use the existing private review copy of [PILOT-COMPARISONS.csv](PILOT-COMPARISONS.csv). Keep the blank master in Git free of site data. Append one observation per object and condition with a unique observation ID and the original criteria ID. Reconcile scope and units before calculating differences.

| ID | NetArch evidence | Independent comparison |
|---|---|---|
| 01 | Plan calibration and span calculations | Compare separate horizontal and vertical spans between identical landmarks. Exclude the calibration baseline from accuracy scoring. |
| 02 | Design inventory and purchase BOM | Count physical units by room, type and status. Separate required, installed, reused and purchased units. |
| 03 | Port allocation and cable schedule | Independently enumerate endpoints, uplinks and approved spares per switch and media. Check both ends and duplicate use. |
| 04 | PoE report by switch | Sum independently documented loads by port and operating case. Compare standards and usable budget on the same power basis. Keep observed consumption separate from rated maxima. |
| 05 | Logical network report | Derive required addresses per VLAN including concurrent clients, reservations and gateways. Check overlaps, usable capacity and tagging against administrator records. |
| 06 | Frozen cable estimates by run | Trace matching endpoints and compare like components in metres. Separate drops, risers, loops and allowances. Flag inaccessible segments. |
| 07 | Rack elevations and ratings | Independently map occupied and free U, mounting fit, clearances, weight, supply and cooling. Compare each quantity separately. |
| 08 | Coverage estimates and AP proposals | Compare held-out RSSI at matched coordinates, band, network and conditions. Separate measured and inferred areas. Proposed coverage needs comparable post-installation evidence. |
| 09 | Selected equipment and compatibility findings | Check exact SKU and revision against official port, uplink, PoE, mounting and interoperability documentation. Record categorical mismatches. |
| 10 | Cost report and BOM | Independently extend dated quote lines using equivalent quantities, currency and inclusions. Reconcile taxes, labour and omissions. Leave missing prices unknown. |

## 4. Disposition and retest

Record both results, source references, measurement method, instrument, time zone, uncertainty and rule revision. Signed difference equals NetArch minus independent. Record its absolute value separately. Use signed percentage only for meaningful ratio quantities with a nonzero independent denominator. Divide the signed difference by the independent result and multiply by 100. For dBm readings report differences in dB. For categorical comparisons describe the mismatch. Record reasons for excluded percentages.

The engineer assigns Pass only with supporting evidence meeting the signed criterion, Warning for a defined concern, Fail for a demonstrated breach and Unverified when evidence or approval is insufficient. Keep confirmed breaches visible. Record reviewer, date, rationale, action owner and due date. Classify causes as inputs, assumptions, physical conditions, software or unresolved. Preserve corrections as new observations linked by prior ID. Record retest evidence and disposition.

Complete the [discrepancy report](PILOT-DISCREPANCY-REPORT.md) and obtain the engineer's signed scope, limitations and decision. Leave unsupported categories open.
