# One-floor pilot record

Copy this blank form and [comparison sheet](PILOT-COMPARISONS.csv) into the site's private evidence folder. Keep completed forms outside the repository. This is a companion record, not an import file. Use [PILOT-ACCEPTANCE.md](PILOT-ACCEPTANCE.md) to agree on scope before capture.

**Required** means record the field or explicitly document why it is unknown, who will obtain it and which decision is on hold. Missing authority stops the visit. **Conditional** fields are required to evaluate the named system when in scope. **Optional** fields supplement the record. A confirmed absence differs from unknown. Leave unknown numeric inputs blank. Identify any unavoidable application default as an assumption.

## Visit and setup

| Required field | Entry |
|---|---|
| Site, building, address and physical floor name and level | |
| Real building floor count, surveyed floor only, excluded areas and off-floor dependencies | |
| Access approval, privacy restrictions and evidence folder ID | |
| Visit date, time zone, technician, independent reviewer and supervising engineer | |
| NetArch version, new project ID, floor ID, operator and baseline backup ID | |
| Approved scope and acceptance criteria revision | |
| Confirmed user count, peak simultaneous users, wireless clients and source | |
| Required services, guest isolation, operating hours, growth and availability needs | |
| Authorized owner, confirmation date and unresolved requirements | |

Use a separate pilot instance with a new data directory and separate backup root. **Projects → New project** opens the building record. Keep the real building count and add only the surveyed level under **Floor plans**. State the limited scope in **Setup & assumptions → Description**. Save changes. In **Requirements**, enter demand for this floor only. Separate estimates, fixed quantities and preferences. Accept only reviewed inputs. Record any shared core, WAN or other floors as boundary conditions. Do not invent a local replacement for an unseen asset.

## Repeatable field records

Repeat rows as needed. Assign stable site IDs before using generated device or cable IDs. Cross-reference the [field log](ENGINEERING-EVIDENCE.md) for original file, page, instrument, units, observer and time. Include the field ID and date in NetArch notes or reference fields.

| Record | Required or conditional fields | Site ID, values and evidence |
|---|---|---|
| Plan — required | File, revision, page, raster width × height in pixels, orientation, physical extent in metres, known baseline endpoints, measured metres, displayed px/m and independent check dimension | |
| Space — required | Room ID, function, boundaries, dimensions in metres, access restrictions, equipment room, excluded or unsurveyed areas and constraint notes | |
| Demand — required | Per room and endpoint type, confirmed quantity, wired interfaces, PoE needs, mandatory or preferred, owner and source | |
| Inventory — required | Reconcile switches, routers, firewalls, APs, cameras, servers, panels and other endpoints separately. Asset ID, room, position, existing or reuse, manufacturer, exact model, SKU, revision, ports and power source | |
| Port and logical network — conditional | Device and port at both ends, speed, media, role, uplink, PoE class and watts with basis, VLAN, CIDR, gateway, reservations and demand | |
| Pathway — conditional | Tray, conduit or shaft ID, mapped vertices, penetrations, usable capacity evidence, occupancy and untraced portions | |
| Cable — conditional | Permanent site label, schedule ID, pathway, category, endpoints, unaltered estimate, independent measured metres, included tails, loops and cords, method and date | |
| Rack — conditional | Room, anchor, total U, usable width and depth in mm, clearances, each asset's start U, face, height, depth, verified kg, load limit, supply and cooling in W | |
| Radio — conditional | Raw file, instrument/settings, plan revision, coordinate unit, location ID, X/Y, RSSI in dBm, authorized SSID and band, timestamp with offset, inaccessible areas and independent check locations | |
| Product — conditional | Label photo ID, region and revision, official page, datasheet, specification page references, ratings used, exceptions, reviewer and check date | |
| Cost — conditional | BOM revision, quantity, unit, currency, dated supplier evidence, validity, inclusions, tax, labor and excluded or unpriced lines | |

Optional supporting material includes authorized photos, sketches, service history, channel and BSSID when permitted, and additional supplier quotes. Obtain any optional item the approved method relies on. Never collect login secrets.

## Capture order

1. Upload a legible PNG, JPEG or single-page PDF. Use **Set scale**, select the baseline, record its source and apply. Check a different dimension before relying on derived lengths. Draw rooms and restricted polygons.
2. Place observed equipment at verified landmarks. Set **Existing** or **Existing – reuse**. Record actual connections, rack positions and paths. Split grouped endpoints where routes differ. At a floor boundary, record the handoff and withhold assessment of the unseen continuation.
3. Follow [WIFI-SURVEYS.md](WIFI-SURVEYS.md). Import the survey used for planning. Reserve independent observations separately. Check rejected rows, alignment, band, SSID and no-data areas.
4. Wait for **All changes saved**, reload and compare with the inventory. Archive the existing-state PDF, CSVs and verified snapshot before generation. Save a separate proposal revision using **Network design → Generate**. Reconcile retained equipment, review assumptions and preserve the original cable estimates before entering any overrides.
5. Complete the comparison sheet and sign-off. Retain both revisions and the mapping of site IDs to exported IDs.

| Missing input or discrepancy | Decision withheld | Owner | Due date | Resolution evidence |
|---|---|---|---|---|
| | | | | |
