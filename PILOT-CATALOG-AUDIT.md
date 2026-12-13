# One-floor pilot catalog audit

Reviewed 2026-12-13 against NetArch revision `1c7f497`. The active catalog was queried from a separate SQLite copy including the WAL. Its integrity check returned OK. The 12 IDs agree with the demonstration seed in `shared/catalog-seed.ts`.

| Group | Actual catalog IDs | Evidence status |
|---|---|---|
| PoE access switches | demo-sw-24-poe, demo-sw-48-poe | Demo |
| Other access switches | demo-sw-24, demo-sw-48, demo-sw-8-unmanaged | Demo |
| Core switch | demo-sw-core-24x10g | Demo |
| Router and firewall | demo-rt-1, demo-fw-1 | Demo |
| Wireless AP | demo-ap-wifi6 | Demo |
| Racks | demo-rack-42u, demo-rack-12u | Demo |
| Patch panel | demo-pp-24 | Demo |

**Zero commercial entries** have complete official documentation. There are zero separately classified unverified commercial entries. All 12 demos lack SKU, official URL, specification source, datasheet URL and price. Treat all as unsuitable for commercial decisions. No controller or UPS record was present. No vendor claims were verified during this audit.

## Verification order

This is a research queue, not a product selection. Promote any site-critical dependency to the first group. Verify the exact installed revision before researching alternatives.

1. **Installed access switch, AP and camera draw.** Start with nameplates and inventory. Check usable port combinations, per-port PoE standard, aggregate budget for the installed supply, endpoint maximum draw, WLAN bands, licensing and controller dependencies. Cameras may be recorded as endpoints with external datasheet references.
2. **Installed uplink peers, router, firewall and optical modules.** Confirm interface media, speed, simultaneous link support, VLANs, routing, VPN and inspected throughput under the required features.
3. **Rack, patch panel, UPS and pathways.** Obtain enclosure and rail dimensions, occupied U, equipment mass, electrical and thermal ratings, installed battery configuration, patch media and usable cable capacity.
4. **Replacement candidates only after demand is known.** The existing [catalog backlog](CATALOG.md) lists Ubiquiti USW-Lite-8-PoE, USW-Lite-16-PoE, TP-Link TL-SG2008P and Cisco Catalyst 1200 series. The Cisco model remains unspecified. None is a verified pilot selection. Investigate only candidates relevant to the measured site.

For each product retain the official regional product page, datasheet revision and page numbers, applicable configuration and compatibility notes. Cross-check every rating used. Record exceptions and reviewer/date. Keep commercial records separate from demos. Treat current pricing and stock as distinct claims requiring dated sources.

| Priority | Asset / exact model / revision | Official page and datasheet reference | Claims checked and gaps | Reviewer and date | Disposition |
|---|---|---|---|---|---|
| | | | | | |
