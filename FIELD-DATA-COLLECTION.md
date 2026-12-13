# One-floor field record

Use private copies only after [written approval](BUILDING-SELECTION-CHECKLIST.md). Keep a separate checker copy inaccessible to the design team until both records are frozen. Never enter predictions on the checker's field sheets.

Visit ID ____ Site / floor ID ____ Permit ID and expiry ____ Scope ____  
Collection date, time and zone ____ Technician ____ Escort ____  
Independent checker ____ Supervising engineer ____ Record revision ____

## Evidence log

Repeat this header for every reading, document or inventory row. Link each entry below by evidence ID. Use Unknown with a reason, owner and revisit date for missing data. Mark inaccessible areas explicitly. Preserve raw values and units alongside any conversions.

| Evidence ID and object ID | Source, file and revision or witness | Collected by, date/time/zone | Method, instrument ID and calibration record | Raw value, units and uncertainty basis | Reviewer, date and finding |
|---|---|---|---|---|---|
| | | | | | |

Classify each record as observed, independently measured, owner-confirmed, documented, estimated or unknown. Store calculations and proposals separately. Retain original filenames, checksums, access permissions and custody transfers. Give corrections new IDs linked to prior records.

## Survey sheets

Repeat rows as needed. Record a separate entry for each object, run, span or observation. Use a marked-up copy of the drawing for boundaries and point IDs.

| Sheet | Fields to complete | Evidence ID |
|---|---|---|
| 1. Building and floor | Building name / type ____ Floor name / level ____ Use ____ Floor height and units ____ Equipment room ____ Off-floor handoffs ____ | |
| 2. Drawing | Author ____ Drawing ID / revision / issue date ____ Original file ____ Sheet / page ____ Image dimensions in pixels ____ Drawing units / stated scale ____ Orientation, origin, margins or distortion ____ | |
| 3. Dimensions | Span ID ____ Role (baseline, independent horizontal or independent vertical) ____ Endpoint landmarks and plan coordinates A/B ____ Instrument / method ____ Repeated readings and units ____ Conversion to metres ____ Uncertainty ____ | |
| 4. Rooms | Room ID / name / purpose ____ Boundary vertices or sketch ID ____ Wall and opening locations ____ Installation restrictions ____ Inaccessible areas and reasons ____ | |
| 5. Existing assets | Asset ID ____ Switch / router / firewall / AP / other ____ Manufacturer, model, SKU and revision ____ Location / rack U ____ Ports, uplinks and power source ____ Existing or reuse ____ | |
| 6. Demand | Endpoint type and room ____ Installed count ____ Required count ____ Fixed or estimate ____ Concurrent users / wireless clients ____ Guest access, VLANs, addressing, services, bandwidth, redundancy and growth ____ Owner confirmation ____ | |
| 7. Cabling | Run ID ____ From / to device and port ____ Media and category ____ Tray, conduit, riser and restrictions ____ Measured horizontal, vertical, drops, loops and total with units ____ Measurement endpoints and method ____ Slack allowance kept separate ____ | |
| 8. Rack | Rack ID / location ____ Usable U, occupied positions and face ____ Width, depth and clearances in mm ____ Rated and installed load in kg ____ Supply, UPS and cooling ratings with units ____ Observed power and operating state ____ | |
| 9. Wi-Fi | Raw file ID ____ Receiver / software ____ Coordinate frame and units ____ Point X/Y ____ Time and zone ____ RSSI dBm ____ Band GHz / channel ____ Approved network identifiers ____ Height, occupancy and test conditions ____ Blind check point or planning sample ____ | |
| 10. Commercial evidence | Asset / SKU / revision ____ Manufacturer datasheet URL, page and access date ____ Supplier and quote ID ____ Issue / expiry ____ Currency, quantity, unit price, taxes, labour, freight and exclusions ____ | |

Use [survey import guidance](WIFI-SURVEYS.md) for structured files. Separate planning samples from independent checks. Drawing labels and inferred AP positions cannot establish field measurements. Record measured cable portions individually when the whole route cannot be observed.

## Secure handover

- [ ] Collect only permitted information. Exclude credentials, payloads and unrelated personal information. Restrict identifiers to the approved scope.
- [ ] Use approved encrypted storage and transfer, named recipients and separate access controls for independent observations. Keep originals read-only. Use redacted derivatives where required. JSON and PDF exports can carry superseded drawings.
- [ ] Record the protected archive location ____ Manifest ID ____ Sender / recipient ____ Transfer date ____ Retention owner and disposal instructions ____.
- [ ] Check for missing evidence and log each gap ____ Owner ____ Revisit date ____. Report any exposure to the named site contact and suspend the affected transfer.
- [ ] Reviewer ____ Technical exceptions ____ Signature and date ____.

Follow the [independent evaluation procedure](INDEPENDENT-EVALUATION-PROCEDURE.md) before disclosing either set of results.
