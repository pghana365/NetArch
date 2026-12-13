# NetArch hardware catalog

## Baseline and verification backlog

The original seed contains illustrative profiles. The catalog already stores JSON specifications, grouped ports and price metadata. The planner, connection editor, costing and PDF report use those records by product ID. The changes extend those records without a database migration. Managed and PoE are independent switch capabilities, so a model can appear under both filters.

No commercial records were seeded. Manufacturer documentation requests to techspecs.ui.com, dl.ui.com, www.tp-link.com and www.cisco.com were blocked by the environment proxy (HTTP 403). The following are research candidates only.

- Ubiquiti USW-Lite-8-PoE and USW-Lite-16-PoE
- TP-Link TL-SG2008P
- Cisco Catalyst 1200 series, exact model pending selection

For each candidate, confirm identity, regional SKU, hardware revision, official links, port groups, simultaneous uplinks, supported PoE standards and usable budget, management, VLANs, switching capacity, input power and mounting dimensions. No specifications, prices or stock for these candidates have been verified. All other commercial categories also await source review.

## Entering a product

1. Open **Catalog & recommend** → **Catalog** → **Add product**. Start unverified. Use the exact manufacturer, model and SKU. Keep missing values blank or unknown. Review every port group against the specific revision.
2. Check the official product page and datasheet. Record both URLs and the specification source URL (repeat the datasheet URL if appropriate). Record revision and page references in notes. Enter the review date and select verified only after human review. Recheck edited or imported claims. The application checks evidence completeness, URL syntax and dates. It cannot authenticate publishers or determine if the cited document supports each claim.
3. Track pricing separately. Enter the amount, currency, source type, source and check date. Manufacturer, quote and retailer evidence can support comparisons in the project currency. Technician estimates are excluded. Stock requires its own source and date. Recheck both before procurement.
4. Review accepted project requirements in **Recommendation**. A mandatory mismatch excludes a product and missing mandatory evidence prevents qualification. Preferred criteria influence ranking. Demo-only categories still support illustrative design generation. Manually adding equipment does not certify it. Review placement, cabling, validation and the PDF after selection.

The catalog evaluates one switch against aggregate demand. Design generation can split demand. AP area and client estimates are planning assumptions. Verify coverage on site. Check licensing, controller firmware interoperability, transceivers, actual rack clearances, power redundancy and UPS runtime separately. Stock and prices are dated observations without live updates.
