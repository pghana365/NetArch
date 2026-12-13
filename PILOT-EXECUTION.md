# One-floor execution protocol

**State — preparation only.** The first building trial still requires site permission, independently collected evidence and engineering review. Copy this package into a restricted location outside Git. Assign a technician, an independent checker and a supervising engineer. Keep credentials out of every record.

## Workflow audit

The application handles plans, site inventory, demand, analysis and export. Isolation uses a separate server data directory. Creating another project in a shared instance still shares its catalog and backups. Independent checks, approval, revision control and restricted evidence storage require an external process. No automatic project history or signed audit log exists.

| Step | Technician action | Evidence or stop condition |
|---|---|---|
| 1 | Use the isolated startup procedure in [PILOT-ACCEPTANCE.md](PILOT-ACCEPTANCE.md). Confirm the instance starts empty. Create a new project and identify the surveyed level. | Record project ID, version, private data and backup paths. Stop if Audit Lab appears. Approve scope and rules before comparison. |
| 2 | In Floor plans upload a legible PNG, JPEG or single-page PDF. | Archive the original file and revision. Check crop, scale marks, orientation and page one. |
| 3 | Use Set scale / check with two endpoints and the baseline in metres. Record method, source ID and date. | Check a separate span on both axes. Withhold dependent metrics if scale is unreliable. |
| 4 | Draw rooms, equipment space, restrictions and accessible boundaries. | Log exclusions and wall penetrations needing field review. |
| 5 | Place observed assets. Mark existing or reuse, identify ports and record nameplate references. | Use stable site IDs in notes. Distinguish off-floor dependencies from installed local equipment. |
| 6 | Confirm users, concurrent clients, endpoints, bandwidth, guest policy, growth and constraints with the owner. | Accept reviewed requirements only. Keep a dated assumptions list. |
| 7 | Follow [WIFI-SURVEYS.md](WIFI-SURVEYS.md). Import the planning walk with coordinates and RSSI. Check landmarks, rejected records, band and time zone. | Keep independent check locations and a repeat walk outside the design inputs until the proposal is archived. |
| 8 | Trace trays, conduits, cross-floor handoffs and cable ends. Split groups with different routes. | Hold independent lengths in the field log. Leave override fields blank for runs being evaluated. |
| 9 | Record rack anchor, dimensions, faces, U positions and documented load limits. | Cross-check [hardware records](PILOT-HARDWARE-VERIFICATION.md). Preserve the survey revision now. |
| 10 | Generate a proposal. Review quantities, access ports, uplinks, PoE, networks, cable routes, APs and rack fit. | Capture the initial proposal immediately, before changing any values. Preserve each later alternative separately. |
| 11 | Export the pilot record, PDF and all eight CSVs from Documentation. | Check project ID, revision and object counts. Open the files and check one run, AP and selected product against the screen. |
| 12 | Verify a snapshot and reopen an isolated preview. | Compare project, attachments and evidence. Retain the original package alongside subsequent revisions. |

Use [the intake record](PILOT-ONE-FLOOR.md) and [site checklist](PILOT-CHECKLIST.md) during the walk. Record instrument, units, conditions, date, reviewer and original source following [ENGINEERING-EVIDENCE.md](ENGINEERING-EVIDENCE.md).

## Preserve independent evidence

Create distinct folders for the surveyed state, initial proposal, independent observations, each corrected design and each retest. Never save a correction into the initial proposal folder.

1. **Surveyed state.** Save setup changes and wait for All changes saved. Reopen to verify the inventory. Archive the raw plan, survey files, field log, JSON, reports and verified snapshot. If a run already contains an override, mark the original estimate unavailable unless an earlier export establishes it.
2. **Initial proposal.** With one editor, immediately after generation choose **Documentation → Save pilot record (JSON)** before reloading or editing. The download waits for pending collection saves. It contains the saved project, selected product records, cable schedule, costs, Wi-Fi proposals, validation, evidence and any last generation notes still in memory. Verify the timestamp, project and contents. A null lastGeneration means the notes are unavailable. The notes can predate later edits. Archive the product comparison screen, criteria and rejected alternatives separately because interactive rankings are transient. Export PDF and CSVs while the design is unchanged.
3. **Protect the revision.** Pause editing. Use the pilot paths in [BACKUPS.md](BACKUPS.md) to create and verify a snapshot, then restore a preview without confirmation on another port. Copy the complete verified snapshot outside automatic retention. Protect this and the export package with access controls and versioned or write-protected storage. Save a checksum manifest separately. Pilot JSON embeds current and archived original plans as data URLs keyed by stored filename in originals. The PDF includes the same originals as attachments, including all pages of uploaded PDFs. Evidence CSV identifies them by filename and records canvas coordinates, baseline, checks and boundary revisions. Keep these exports private. Other uploads and rendered PDF previews require the backup. Use the backup for restore. History begins with edits saved under this version and is lost on project or floor deletion. It can contain sensitive site details and wireless identifiers.
4. **Independent observations.** Have the checker record results without seeing predictions. Release the baseline for comparison only after the check records are dated and preserved. Use the same site asset IDs, not generated names alone.
5. **Corrections.** Enter overrides after comparison. Save a new package and link each retest to its original observation. Regeneration can replace records and identifiers. If identity or scope changed, remap explicitly or leave the comparison Unverified.

| Item | Frozen prediction | Independent evidence |
|---|---|---|
| Cable | Per-run estimate and component allowances in the original schedule | Matched terminations, meter reading, inclusion of cords, drops and slack, measurement uncertainty |
| AP placement and Wi-Fi | Device and recommendation coordinates with plan revision, settings and coverage basis | Installed AP position and separately collected readings at matching locations, SSID and band. Compare spatial offsets separately from signal. |
| Hardware | Selected product ID, exact proposed revision, quantities, requirements and captured recommendation screen | Installed label, revision, inventory and manufacturer evidence |
| Cost | Dated quantities, unit rates and exclusions | Independently priced equivalent scope and dated quotes |

## Cable safeguard and remaining limits

The connection editor retains the displayed per-cable estimate on the first override. Later changes and clearing the input preserve that value for the same connection. The editor, cable schedule and evidence report distinguish the retained estimate from the current technician entry. The signed difference is estimate minus entry in metres. A correction is not automatically a measurement.

This safeguard starts at the first edit, which can be later than generation. It cannot recover deleted connections, earlier overrides, unknown estimates or original route geometry. An older client or a direct API write may provide no initial estimate. Never substitute today's recalculation for an absent prediction. A changed route, port assignment or cable count needs an identity and scope check before comparison. The archived proposal remains the reference.

Complete [the discrepancy report](PILOT-DISCREPANCY-REPORT.md) and use the signed criteria and closeout in [PILOT-ACCEPTANCE.md](PILOT-ACCEPTANCE.md).
