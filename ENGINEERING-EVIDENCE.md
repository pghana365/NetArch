# Engineering evidence rules

An evidence reference is a pointer to a record that a reviewer can retrieve. Use one stable ID per record. Keep originals in an access-controlled folder. The evidence CSV and PDF summarize declarations and model inputs. They do not package external records or authenticate sources.

## Minimum field log

| Record ID | Site, floor and object ID | Value and units | Basis | Method or instrument | Original file, revision and page | Observed date and time zone | Recorded by | Reviewed by and date | Open question or superseding ID |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

Enter the ID and date in the relevant reference or notes field. Include units and method for manual readings. If an input has no dedicated source field, link it through the project description and field log. Keep raw files and prior versions. Do not enter credentials or private access links in reportable notes.

## Interpret the basis

| Basis | Evidence required | Treatment |
|---|---|---|
| Measured | Instrument or direct field observation, location, units, capture time and operator | Retain the original reading and uncertainty |
| Technician-entered | Statement, drawing, asset tag or field reference | An entry or override alone does not establish measurement |
| Calculated or estimated | Input IDs, assumptions and method | Report uncertainty and missing inputs |
| Proposed | Designer or generator and design revision | Confirm installation separately |
| Verified | Identifiable reviewer, source, scope and date | Verification applies only to the checked claim |
| Unknown or outdated | Missing, incompatible or superseded evidence | Leave blank where possible, log the gap and revisit |

**Pass** applies to the named software check only. **Warning** calls for review. **Fail** indicates a detected conflict. **Unverified** means the available evidence cannot support a conclusion. A known overload remains actionable even with incomplete load data.

## What to retain

- **Plan and room geometry** — original drawing, revision, scale endpoints, real baseline, independent check and storey heights. Keep field confirmation of walls, ceiling access and restrictions.
- **Requirements and topology** — signed requirements, accepted quantities, network IDs, addressing authority, equipment inventory, port map and proposed changes. Test guest isolation separately.
- **Hardware** — exact SKU and revision, manufacturer page and datasheet, specification source, review date and reviewer. Distinguish stock checks, supplier quotes, retail pricing and technician estimates. Document custom overrides independently.
- **Cables and racks** — link cable IDs to pathway records, test results and installed-route confirmation. Keep original weights, power limits, usable depths, clearance and cooling references. A cable length override replaces the entire per-cable estimate.
- **Wi-Fi** — original file, plan version, coordinate units, measured RSSI in dBm, SSID, band, channel, BSSID where authorized, capture timestamps and receiver settings. Record excluded rows. Upload time cannot replace capture time. Keep before and after surveys separate.

## Review and export

The pilot uses advisory review prompts after 365 days for specifications and survey captures, and 30 days for prices and availability. The oldest valid capture sets the survey age. Missing or future timestamps leave the capture record incomplete. These intervals are planning choices. Supplier expiry, a site change, equipment replacement or a revised drawing can require earlier review. Reconfirm availability and pricing at purchase. Review prompts do not remove saved prices from calculations or certify newer entries.

**Documentation → Engineering evidence (CSV)** provides the full register. The PDF shortens long fields. Pair both with the validation CSV and original documents. Compare file revisions before relying on a prior export. After changes, update references, save, re-export and retain the previous package separately.
