# Pilot hardware verification sheet

The 12 demonstration profiles below have no verified commercial identity. Names and IDs describe illustrative roles only. No replacement is selected. Use [the catalog audit](PILOT-CATALOG-AUDIT.md) for the research queue. Start with installed assets and dependencies, then check proposal candidates against actual requirements.

## Profile review

| Demo ID | Check before selecting a separate commercial record | Replacement SKU / evidence ID | Status |
|---|---|---|---|
| demo-sw-24-poe | Simultaneous access and uplink counts, per-port standard and total PoE supply | | Unverified |
| demo-sw-48-poe | Port grouping, power sharing, supply configuration and cooling | | Unverified |
| demo-sw-24 | Management, VLAN and uplink roles, power needs of endpoint devices | | Unverified |
| demo-sw-48 | Access speeds, oversubscription, shared ports and uplinks | | Unverified |
| demo-sw-8-unmanaged | Actual management limits, segmentation suitability and mounting | | Unverified |
| demo-sw-core-24x10g | Routing features, licensing, supported optics and forwarding limits | | Unverified |
| demo-rt-1 | WAN and LAN roles, routing features and throughput conditions | | Unverified |
| demo-fw-1 | Inspection throughput, sessions, VPN, subscriptions and media | | Unverified |
| demo-ap-wifi6 | Radios, channels, client design assumptions, controller, PoE input and mount | | Unverified |
| demo-rack-42u | Usable units, rails, payload, dimensions, floor support and ventilation | | Unverified |
| demo-rack-12u | Wall support, load limits, depth and cable clearance | | Unverified |
| demo-pp-24 | Port count, connector and cable compatibility, rating and mounting | | Unverified |

## Repeat for each actual product or revision

Record ID ____ Site asset or proposed role ____ Catalog ID ____ Related demo ID if any ____

- [ ] Manufacturer ____ Exact model ____ SKU / regional part number ____ Hardware revision ____ Firmware and license ____
- [ ] Nameplate or order evidence ____ Official product URL ____ Official datasheet URL ____ Document revision and date ____ Archived original ID ____
- [ ] Specification source URL ____ Page, table and applicable configuration per claim ____ Verification date ____ Reviewer ____
- [ ] Access ports by quantity, role, media and speed ____ Uplinks ____ Shared and mutually exclusive ports ____ Approved optics and peer support ____
- [ ] VLAN and routing requirements ____ Controller or software dependencies ____ Tested throughput conditions ____
- [ ] Power supplier or receiver ____ PoE standards and per-port limits ____ Simultaneous usable budget in W ____ Supply configuration and redundancy ____ Device maximum draw in W ____
- [ ] Width, height, depth and mounting clearance in mm ____ Rack units and face ____ Mass or rated payload in kg ____ Mount and rail compatibility ____
- [ ] Electrical input and connector ____ Typical and maximum W ____ Heat and airflow ____ Applicable installation constraints ____
- [ ] Independent commercial evidence if required — supplier, dated quote, currency, tax, freight, stock and expiry ____

For a nonapplicable item record why. Leave unresolved values unknown. Absence of a claim does not prove the feature is unsupported.

| Claim and units | Document, revision and page | Applicable configuration | Independent check | Conflict or limitation | Reviewer and date |
|---|---|---|---|---|---|
| | | | | | |

## Release for evaluation

1. Preserve the original proposal and selected profiles. Work in the isolated pilot catalog. Add a new unverified record rather than editing a demo in place.
2. Cross-check each field against the exact manufacturer revision. Verify both ends of a link. Record unsupported fields externally in the evidence log and reference them in notes. Keep supplier pricing distinct from manufacturer evidence.
3. Resolve conflicting documents or hold the affected selection. Only mark verified after human review. Presence of a URL is insufficient.
4. Select the new product in a separate design revision. Recheck port assignments, PoE, VLANs, mounting, clearance, cable media, cost and exported evidence. Track changes in the comparison register.

Disposition ____ Missing evidence ____ Reviewer signature and date ____ Retest revision ____
