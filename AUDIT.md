# NetArch functional audit · 13 December 2026

## Scope and data

The existing React/Vite client uses Zustand navigation and an SVG plan canvas. Express serves the built client, JSON APIs and PDFKit reports. SQLite in WAL mode stores projects, JSON collections and survey metadata. Files live under data/uploads. The shared TypeScript modules compute design, Wi-Fi analysis, validation and report data. No README was present. The package scripts provided the workflow.

Before any audit writes, GET /api/projects returned [] and a read-only SQLite count returned 0. The uploads directory was empty. No other workspace SQLite project database was found. Demo College could not be opened or verified. No reset, migration, deletion or replacement of the live database occurred. Audit Lab and its synthetic files remain available. The first CSV import preserves the pre-fix error for comparison. Use the later two-row import. Existing imports are never silently rewritten.

## Browser checklist and evidence

Headless Chromium at 1440 × 900 used the running port 4000 application. Screenshots of all primary pages were visually inspected. Navigation and data tables were legible at this size. Dense device labels can still crowd each other at fit zoom. No mobile or cross-browser claim.

- **Projects and setup.** Created Audit Lab, explicitly saved Audit Org, reloaded, returned to All projects and reopened. Setup uses Save changes. Collections use delayed autosave. A blocked network save kept the project open and displayed an error. Retrying succeeded.
- **Requirements.** The supplied sentence produced five keyword candidates without AI. Accepted and reopened them. Desktop and camera counts were 40 and 6. Guest networking and coverage were recognized. IP cameras triggered a PoE candidate, which requires review. Generic internet access did not supply a bandwidth value. No concurrent client count was inferred from this sentence.
- **Plans.** Uploaded an 800 × 500 PNG, zoomed, panned, fit the view, calibrated 367 plan pixels to 20 m, drew a 232 m² rectangular room and placed and moved an AP. The second floor did not display the first floor's devices. Reload retained the room, calibration and positions. Moving the camera group updated its link endpoint to the same saved coordinates. The source PNG hash matched after alignment. Plan opacity and scale are available. The full image transform belongs to the survey overlay. Restricted regions, trays, conduits and risers appear as tools but were not individually exercised.
- **Wi-Fi.** Imported synthetic PNG, CSV, JSON and PDF. An ESX attempt produced a specific unsupported-format message. Import has a busy label, without a percentage meter. Saved overlay offsets 30 and 15 px, scale 0.9 and rotation 4°. Reload restored them. Selecting the color legend produced one low-confidence inferred region. No image-derived RSSI. PDF was stored only. Tested band filtering and an observed AP named LabRadio. No real field data was supplied.
- **Design.** Generated 12 devices and 9 connections alongside one manually placed AP. A 232 m² room at 150 m² per AP yielded two planning APs. The manual AP was retained separately and disconnected. Review retained equipment before procurement. Automatic topology is read-only for layout. Floor plans allow movement. Logical and physical views share device IDs. Checked all connection endpoints and device network references. Network name and VLAN persisted. Regeneration now reuses a unique VLAN, subnet and purpose match. Ambiguous or materially changed networks need manual review.
- **Catalog.** All 12 entries were generic demo profiles with model labels, categories and illustrative specs. No real SKU, manufacturer evidence, official links, datasheet, sourced price or checked availability. Verification metadata checks do not authenticate manufacturer claims.
- **Ports and power.** Switch-02 had 52 ports, 49 used and 3 free including uplink capacity. Two APs contributed 26 W against a demo 740 W budget. Six camera draws were unknown. The remaining wattage is unknown. Allocation is heuristic and does not guarantee a feasible end-to-end design.
- **Cabling and racks.** Confirmed suggested Cat6, manual length persistence and CSV schedule of 6 × 37 m = 222 m. Automatic lengths use rectilinear distances, drops, loops and slack. Drawn trays do not route cables. Created a second 42U rack. Changed equipment start U to force overlap, saw PH-RACK fail and restored it. Reopened with 7U of 12U and 0U of 42U occupied. Rack checks cover mountability, U height, overlap and overflow. Verify depth, weight, cooling, rails and clearance separately. Missing dimensions preclude reliable fit.
- **Validation.** Results are recomputed from saved inputs. Pass, warning, fail and unverified appear separately. In-memory copies with deliberately conflicting data triggered category, media, disconnected equipment, duplicate ports, shortage, PoE and budget failures. Unknown specifications, demo products, unpriced items and missing field evidence prevent approval. Validation references affected objects where available. No historical validation snapshots.
- **Documentation.** Downloaded PDF files before and after changes, extracted their text and checked quantities, links, Mgmt Audit, cable schedule, rack usage, unknown power, cost gaps and validation. Zero known INR is an incomplete subtotal. The saved fixture still has its original media mismatch and disconnected AP. Final regeneration in a browser with collection writes blocked resolved the media mismatch and retained one VLAN 99. Only the disconnected AP failed. No saved assignments were overwritten by this check.

## Survey evidence and placement limits

CSV and text exports accept x_px/y_px or calibrated x_m/y_m plus RSSI and optional band, channel, SSID and BSSID. JSON accepts an explicit px or m unit, measurements and optional accessPoints with positions. CSV BSSIDs do not establish transmitter coordinates. JPG and PNG are image inputs. PDF is reference material. TXT and JPEG were identified in code and were not independently uploaded. Native vendor projects are unsupported.

At each location analysis uses the strongest sampled signal, optionally filtered by band. The grid uses inverse-distance interpolation from up to six nearby locations within the configured radius, with a fallback on uncalibrated plans. Distant cells remain unknown. Area percentages use the bounding box of rooms or plan, including possible gaps. Validation uses the latest eligible structured survey per floor. Check survey recency, band, SSID and measurement quality independently.

Weak samples are clustered using an assumed area radius. Nearby observed or non-proposed APs prompt inspection. Other weak clusters suggest a centroid. Unsampled regions prompt additional walking. Image colors yield inferred regions only. The generator uses grid proposals or placeholders on surveyed floors. Demand assumptions and catalog matching are separate from spatial recommendations. Total users can become an explicitly labeled one-client-per-user assumption. No wall propagation, contention model, installation evidence or post-install verification is established.

## Repairs and regression checks

| Defect | Repair and evidence |
| --- | --- |
| Empty CSV values became zero | Reject incomplete rows. The same browser file changed from four rows including 0 dBm to two valid rows at −83 and −52 dBm. All-invalid upload returned 422 in an isolated API test. |
| Hidden band filter suppressed the next survey | Scoped filter to survey identity. Switching from 2.4 GHz CSV to JSON restored both points and LabRadio. |
| Synthetic data could drive field decisions | Excluded it from field validation, placement selection and report analysis. Browser demo analysis stays labeled. PDF shows missing evidence. Sparse surveys above the existing 20% no-data threshold cannot earn a coverage pass. |
| Missing area and demand produced a minimum AP | Removed the unsupported fallback and added a regression test. Missing client counts now appear in validation and PDF. |
| Immediate navigation dropped pending edits | Await collection saves and guard close, reload, setup save and downloads. Verified immediate reopen and simulated failure. Clear project calculation snapshots on switching and label later edits. |
| Generation hid devices and duplicated an edited VLAN | Reserve distinct equipment slots and reuse uniquely matching network IDs. Engine tests and browser regeneration checked the fixes. |
| Firewall used copper against a fiber core | Consider peer media for new allocations. Browser showed firewall port 5 to core port 1. Existing assignments remain untouched. |
| Unknown power implied available capacity | Return unknown headroom. Verified in the port view, PDF and engine test. |
| PDF status wrapped and arrows were garbled | Widened the status column and substituted printable arrows. Checked extracted text. |

## Reproduction and next step

Run npm test, npm run typecheck and npm run build from the repository root. All 32 engine and 15 isolated API tests passed, along with typecheck, production build and git diff --check. No dependencies changed.

Next, reopen a separate copy of the recovered database with its matching uploads when available. Use a real calibrated survey with known control points and a declared target network. Compare imported locations and readings against the source, then record installed AP identities and a post-install survey before approving coverage.

Changed files include this report, client/src/store.ts, client/src/pages/{Design,Projects,Validation,Wifi}.tsx, server/pdf.ts, shared/{planner,ports,report,validation,wifi}.ts and tests/{api,engine}.test.ts.
