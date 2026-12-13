# Milestone 12 engineering consistency audit

Scope includes accepted requirements, product matching and overrides, placement, physical and logical connectivity, ports, PoE, IPv4, cables, racks, Wi-Fi, validation, purchasing and report generation. All runtime checks used disposable regression fixtures. No field measurements or engineering acceptance decisions were made.

## Reproduced defects and corrections

| Original behavior and impact | Correction | Regression coverage |
|---|---|---|
| Demand on a deleted floor became building-wide demand and could generate misplaced equipment. | Exclude orphan requirements and identify the missing floor in validation and generation notes. | engine |
| Fixed endpoint changes and a missing final rack could escape quantity checks. | Compare fixed demand against current unit totals, including zero racks. | engine |
| A device could reference an absent or foreign floor. | Check project ownership and floor identity. Flag unplaced physical devices. | physical |
| Dangling hops or self-links counted as connectivity. | Traverse only links between distinct existing endpoints. Report self-links and dangling references. | physical |
| Extra port assignments appeared as a shortage. Duplicate allocations exported only the final peer. | Fail excess assignments, flag conflicts in the port table and use the cable schedule for peer details. Check both sides before a PoE pass. | physical, engine |
| AP controller demand counted grouped records once. | Sum units in the controller family. Allocation across multiple controllers still requires review. | physical |
| Network and broadcast addresses qualified as ordinary gateways. | Reject reserved addresses on prefixes through /30. Keep /31 and /32 behavior. | engine |
| Endpoint membership gaps and unmapped wireless demand could coexist with a logical network pass. | Withhold the pass and report missing memberships and client allocation evidence. | engine |
| A change to the plan or calibration could retain installation confirmation at identical scale. Incomplete ports could produce a route pass. | Bind confirmation to source, calibration and alignment. Require assignment evidence in validation. Legacy confirmations require review. | physical |
| A device could occupy multiple racks beyond its quantity. | Compare placements across all racks with available units. Flag each affected layout. | physical |
| Heatmap images lacked plan identity, so a replacement drawing could inherit recommendations. | Record the image frame. Withhold mismatched or unbound image recommendations and overlays. Re-import legacy images. | api, wifi |
| Different custom SKUs or specifications merged in purchasing. | Separate distinct configurations and label effective overrides as unverified. | physical |
| Pilot JSON read a cached product model after an external catalog edit. | Read saved project and catalog together from the server. Keep prior generation notes separate. | workflow |

## Reproduction and evidence

Run `npm run typecheck`, `npm test`, `npm run build` and `python3 tests/workflow.py` from the repository. The browser test uses a temporary database, upload tree and backup destination. It requires Chromium, Playwright, Pillow and Poppler utilities.

105 tests passed. The browser workflow compared saved JSON with all eight CSVs through full rows or selected fields and aggregates. It checked PDF text, PoE totals and extracted original plan bytes. The preview restore matched the saved project and archived upload. Two existing backups verified. The before and after SHA-256 inventories matched across 26 files.

## Review boundaries

- Generation notes and generated assumptions are historical. Review and regenerate explicitly after edits. Archive before regeneration. Separate downloads reflect their individual request times. Pause edits during export.
- Address checks use assigned quantities. Resolve gateway ownership, DHCP reservations, client distribution and VLAN tagging independently. Mixed fixed and estimated demand and per-floor allocations require manual reconciliation.
- Inferred coverage, calculated cable distances, custom hardware data and incomplete costs require field or documentary evidence. A price subtotal excludes unknown amounts. A logical consistency check cannot certify installed hardware or RF performance.
- The test design returned 43 Unverified, 3 Warning and 4 Pass findings. These describe the isolated fixture only. The PDF checks sampled content and attachments. They do not establish full visual or numeric equivalence for every possible project.
