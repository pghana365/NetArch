# NetArch field survey guide

## Prepare the floor

Upload the plan and calibrate a known distance. Verify a second dimension and several landmarks. Select the correct floor before importing. The coordinate origin is the top-left corner of the original plan image, with X increasing right and Y increasing down. Convert GPS, CAD or vendor coordinates to this frame before export.

Metre coordinates are converted to plan pixels using calibrated canvas pixels per metre divided by the plan scale. The plan's scale, rotation and translation map points onto the canvas. A heatmap image has separate manual alignment controls. Reimport structured readings after replacing the plan or changing the metre calibration. New imports store the plan identity, dimensions and applicable conversion factor. Older imports lack this information and receive a warning.

## Export measurements

Use UTF-8 CSV, semicolon or tab-delimited text with one record per line. Use a decimal point and quote fields containing delimiters. Two complete header options are shown below. Only the coordinates and RSSI are required.

```text
x_m,y_m,rssi,band,channel,ssid,bssid,timestamp
x_px,y_px,rssi,band,channel,ssid,bssid,timestamp
```

JSON requires a top-level unit of m or px and a measurements array. Each measurement requires numeric x, y and rssi. Optional fields use the same names as CSV. An optional accessPoints array accepts x and y in the same units, with optional name, band and channel. Supply only observed transmitter locations. A BSSID alone provides no position.

- RSSI must be at least −120 and below 0 dBm. Convert percentages before import using documented instrument calibration.
- Use 2.4, 5 or 6 GHz and integer channel numbers. Channel bounds are basic checks, without country or channel-width rules.
- Supply the actual SSID and a twelve-hex-digit BSSID with consistent colons, hyphens or no separators. Use ISO 8601 timestamps with Z or an explicit offset. Omitted fields stay unknown.
- Review rejected row counts and diagnostics. Invalid rows are dropped. Files with no valid measurements are rejected. The first five problems are shown.
- Supported text extensions are .csv, .txt and .json. PNG and JPEG heatmaps allow color interpretation only. PDFs are attachments. Export native survey projects to structured text first.

## Read the results

Select the target SSID and band. The strongest reading per exact coordinate is used for statistics and interpolation. Repeated visits to the same coordinate do not raise density. All-network summaries can hide service problems. The PDF and validation use the most recently imported eligible field dataset across all networks and bands, independent of view filters.

Dots show readings. Grid colors estimate signal from up to six neighboring locations by inverse squared distance within the configured radius. Without calibration the fallback radius is 10% of the longer analysis dimension. Gray cells have no nearby observations. Faint cells have only one or two supporting locations. The three area percentages describe grid cells. Density counts locations in the analysis rectangle per 100 m². The rectangle encloses drawn rooms or the entire plan and can include walls, exterior space and margins.

Medium sampling confidence requires a calibrated, versioned plan, a single known band and SSID, points in at least three quadrants, and at least 80% of cells supported by three or more locations. Other results have low confidence. These are screening heuristics, with no calibrated error bounds.

Weak locations are clustered within a planning radius derived from assumed AP coverage area. Accepted floor-specific concurrent client demand can reduce that area under a uniform-load assumption. Building-wide demand is used directly only for one floor. Total users alone cannot establish concurrent load. Inspect nearby existing APs first. Sparse regions prompt more sampling. Proposed positions require engineering review for access, obstacles, mounting, power, cabling and capacity.

## Compare installation results

Repeat the walk using the same plan, sampling positions, SSID, band and comparable device settings. Select the later import and choose the earlier baseline. The comparison uses exact paired positions with the strongest signal per visit. It reports mean change in dB and counts crossing the current threshold in either direction. It excludes unmatched locations and rejects conflicting dated walk order. Check chronology manually when timestamps are incomplete. Document which APs actually changed, and review unmatched areas separately. A paired difference cannot establish causation or certify an installation.
