# One-floor pilot acceptance record

**Initial disposition — Unverified.** This form evaluates NetArch for a defined planning use on one surveyed floor. No actual field results or approvals are supplied. A signed pilot review does not authorize installation, purchasing or production operation.

Site __________ Floor __________ Project ID __________ Visit date and zone __________

Technician __________ Independent checker __________ Supervising engineer __________

Software revision __________ Criteria revision __________ Evidence folder ID __________

## Prerequisites and scope

- Obtain site authorization, safe access, permission to retain plans and radio identifiers, and named custodians for sensitive records. Agree which rooms, assets, networks and cost items are in scope. Document exclusions, off-floor services and inaccessible areas.
- Use one editor and a fresh private pilot instance. Keep Audit Lab separate. From the built repository, the operator can use the following in a dedicated shell with a private persistent home directory and a free local port. Save the printed path for future sessions. Run this initialization once per pilot.

```sh
umask 077
pilot=$(mktemp -d "$HOME/netarch-pilot.XXXXXXXX") || exit 1
export DATA_DIR="$pilot/data" BACKUP_DIR="$pilot/backups" HOST=127.0.0.1 PORT=4100
printf 'Pilot root %s\n' "$pilot"
npm start
```

- Confirm the new instance has no pre-existing projects. For backup commands in another shell set DATA_DIR and BACKUP_DIR to the same absolute pilot paths first. Use [BACKUPS.md](BACKUPS.md) to rehearse a preview restore on another port with a separate preview data path. A catalog is shared by projects within a data directory.
- Copy [the intake record](PILOT-ONE-FLOOR.md), [checklist](PILOT-CHECKLIST.md), [comparison CSV](PILOT-COMPARISONS.csv) and this form into the private evidence folder. Review [catalog readiness](PILOT-CATALOG-AUDIT.md) and [limitations](KNOWN-LIMITATIONS.md).
- Have the supervising engineer approve the criteria below **before comparing results**. Identify instruments, calibration status, independent checker, sampling locations, operating conditions and uncertainty method. If the measurements needed for a decision cannot be obtained, hold that decision.

## Proposed acceptance criteria for engineer approval

These are questions for the engineer. No thresholds are preselected. Complete each applicable row with the governing brief, standard or approved engineering rationale, sample scope, permitted deviation or categorical rule, warning conditions and any mandatory stop condition. Record excluded criteria with a reason. Application defaults and evidence-age reminders do not define acceptance.

| ID | Decision to approve | Rule, scope, uncertainty and source | Initials / date |
|---|---|---|---|
| 01 | What dimensional error is acceptable for each axis and intended use? | | |
| 02 | Which inventories must reconcile and what discrepancies require a recount? | | |
| 03 | Which simultaneous port roles, spare capacity and uplink constraints must be met? | | |
| 04 | Which load case, power boundary, redundancy and headroom apply? | | |
| 05 | What VLAN separation, address reservations and growth demand apply? | | |
| 06 | Which runs, endpoints, allowances, media limits and estimation tolerance apply? | | |
| 07 | Which mounting, clearance, mass and electrical or thermal limits apply? | | |
| 08 | Which SSIDs, bands, locations, sampling conditions, service goals and coverage gaps are acceptable? | | |
| 09 | Which revision-specific compatibility claims require manufacturer support or a bench test? | | |
| 10 | Which quote dates, scope, currency, exclusions and cost variance are acceptable? | | |

Criteria approved by __________ Signature __________ Date __________ Revision __________

## Evidence collection and independent comparison

1. Follow the intake record. Save the existing-state survey, then archive a separate proposal. Record timestamps, plan revision, accepted requirements, settings, hardware IDs and snapshot IDs. Preserve downloads before overrides or regeneration. Map each generated ID back to a stable physical label.
2. The checker records field results or independently prepared calculations before seeing the matching NetArch result. Retain original drawings, meter outputs, radio exports, inventory, specification pages, quotes and calculation sheets. Record instrument, mode, units, location, time zone, operator and uncertainty following [ENGINEERING-EVIDENCE.md](ENGINEERING-EVIDENCE.md).
3. Use one CSV row per object, metric and load case. Duplicate rows as needed. Record both sources and revisions. For numeric values use **NetArch minus independent result** in common units. Use dB for differences between dBm readings, percentage points for coverage percentages and currency amounts for cost. For categorical comparisons name the exact mismatch. Leave differences blank for missing or incomparable values. Never substitute zero or compare a manual override against itself.

| ID | NetArch result to retain | Required independent work |
|---|---|---|
| 01 | Plan revision, scale and room dimensions in metres | Measure a baseline for calibration. Check separate spans in both directions with an appropriate field instrument, excluding the calibration span. Compare each dimension and flag distortion. |
| 02 | Existing, reuse and proposed quantities by room and type | Walk rooms and reconcile physical labels with an independent inventory. Sum grouped quantities. Compare proposed quantities to a separate demand calculation, not the installed count. |
| 03 | Per-switch ports, assignments, speeds and spare ports | Count connected and planned interfaces by media and role. Reserve uplinks and approved expansion separately. Check simultaneous port availability, shared ports and duplicates against the patch map and manufacturer specifications. |
| 04 | Per-device watts, switch budget, known load and remaining watts | Sum independently documented per-unit demand times quantity per switch. Compare on the same supply side and load case. Log actual switch readings with operating state separately from maximum ratings. Verify standards and usable supply configuration. |
| 05 | VLAN IDs, CIDRs, gateways and assigned hosts | Recalculate usable addresses under the prefix policy, deduct gateway, exclusions and reservations once, and compare with demand including wireless clients and growth. Check overlaps and VLAN membership. Validate isolation separately with authorized configuration evidence. |
| 06 | Pre-override length, status and components per cable ID | Independently trace and measure between the same terminations. Reconcile horizontal path, vertical portions, drops, service loops, slack and patch cords. Distinguish a tester's installed length from purchase allowance. Leave unseen sections unresolved. |
| 07 | Used and free U, positions, fit, load and clearance | Read occupied U at both faces and independently count the union of occupied intervals. Check contiguous gaps, usable rail depth, cable clearance, nameplate limits, verified mass, feed and cooling separately. |
| 08 | Raw imported points, analysis settings, estimates and no-data regions | Check coordinate and RSSI transcription against raw exports. For an independent accuracy check, reserve separate locations before interpolation. Capture matching SSID, band, receiver conditions and time. Compare only identifiable matching estimates and readings. If no numeric prediction is exposed, compare classifications only. Report unmatched and unsurveyed areas separately. |
| 09 | Model, SKU, selected specifications and validation findings | Check actual labels against official documents by revision. Verify both link ends, transceivers, controller support, licensing, PoE and mounting. Record one decision per claim. Demo profiles cannot establish compatibility. |
| 10 | Equipment and cable lines, rates, currency, unknowns and known subtotal | Independently extend quantities by dated unit quotes in the same currency. Match reuse, customer-supplied items, installation, tax and freight scope. Compare matched lines and subtotals. Keep incomplete totals unverified. |

## Disposition and retest

- **Pass** — comparable evidence meets the signed rule.
- **Warning** — evidence meets a defined warning condition requiring review.
- **Fail** — evidence shows an approved criterion was breached. Preserve the discrepancy even if other inputs are missing.
- **Unverified** — evidence, scope, comparability or the approved criterion is missing. State the reason and next action.

The independent checker assigns these dispositions separately from application validation badges. Do not average away failures or unverified items. Preserve the original row and append a linked retest after any correction.

## Limitations and closeout

One scale cannot correct distorted drawings. Room geometry and grouped endpoints simplify the site. Paths are heuristic, and cabling and rack calculations do not certify installation. The Wi-Fi report can pool networks and use the latest eligible import rather than the current display filter. The catalog audit found only demonstration profiles. Commercial fit, actual RF performance, operating policy and costs remain unresolved without independent evidence. Field references are editable. Keep original records outside the application.

Export the PDF and all eight CSVs after saving. Verify both baseline and final snapshots with `npm run backup:verify -- "$id"` using the corresponding snapshot ID. Use `npm run restore -- "$id"` for isolated previews only. Reopen the preview and compare floor, upload, inventory, connection, survey and evidence records. Protect the full package and record any omissions.

Baseline export and snapshot ID __________ Final export and snapshot ID __________

Independent comparison file and revision __________ Restore reviewer and date __________

Pass ____ Warning ____ Fail ____ Unverified ____ Exclusions and reasons ____________________

Open findings, affected decisions, owners and review dates __________________________________

Engineer disposition for this scope only — [ ] Hold  [ ] Repeat survey  [ ] Suitable for specified preliminary use

Permitted use and restrictions _______________________________________________________

Technician signature / date __________ Independent checker signature / date __________

Supervising engineer signature / date __________ Next review __________
