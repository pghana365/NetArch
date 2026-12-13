# Physical network planning

1. Calibrate each floor. Draw equipment rooms, room outlines, restricted polygons and cable paths in **Floor plans**. Use the coordinate editor to join endpoints exactly. Enter each path's allowable cable count. Give every riser on the same shaft the same unique ID on consecutive levels.
2. In **Network design → Racks**, place devices, assign their mounting face and check U positions. Enter enclosure dimensions, minimum spare depth, payload and power and cooling limits. Set the plan coordinates and enable the rack anchor for routing. Generated rack coordinates are proposals. Missing rack positions fall back to device positions. Verify rack locations before confirming runs.
3. In **Connections**, expand **Route**. Automatic scoring compares both orthogonal bends and whole drawn paths. It discounts mapped distance by 35% to favor pathways, penalizes room crossings and avoids restricted zones. It follows up to eight directly joined paths without branching. For branches, append paths manually in travel order per floor. Use **Automatic routing** to clear assignments. Select a shaft explicitly if the nearest continuous shaft is unsuitable. Check capacity after routing. Capacity does not trigger automatic rerouting.
4. Review dashed estimates and red conflicts on **Floor map**. Validate room penetrations, fire stops, tray fill, bend radii and ceiling access in the building. Apply installed status and confirm the entire manual route only after field inspection. Changes to geometry or port assignments can invalidate that confirmation. A length override alone cannot verify a route.
5. Export the cable CSV or project PDF. Each connection ID plus a one-based cable number identifies a run until that connection is regenerated. Grouped endpoints share geometry. Split the group into individual connections when runs differ.

## Calculation limits

Horizontal geometry uses each floor's scale. Inter-floor height sums the heights of the lower levels. Horizontal slack equals horizontal length times the slack factor minus the original horizontal length. Drops and service loops are each added twice. The total rounds after multiplying unrounded length by cable count. A technician override replaces the entire per-cable estimate.

Room outlines are possible wall barriers. The planner cannot infer doors or approved penetrations from raster drawings. Restricted crossings suppress automatic lengths. Capacity is a count of assigned cables, excluding undocumented occupancy. Obtain usable counts from a site engineer.

Front and rear placements reserve the same U space. Remaining enclosure depth is a screening check. Confirm rail spacing and usable depth with the manufacturer. Total weight requires verified catalog weights for all devices. Input ratings approximate heat load in watts. Check actual power feeds, PoE loads, UPS losses, airflow and redundancy separately.
