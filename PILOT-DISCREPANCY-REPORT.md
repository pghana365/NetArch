# Independent pilot discrepancy report

**Blank review form · Unverified.** Create a new copy for each review. Keep observed, estimated, proposed and independently verified claims in separate fields. A software validation badge does not establish the review outcome.

## 1. Building and floor

Site ____ Floor and scope ____ Project ID ____ Plan revision ____ Software revision ____

Visit and time zone ____ Technician ____ Independent checker ____ Supervising engineer ____

## 2. Survey methodology

Approved criteria revision and signature reference ____ Sampling plan ____ Excluded areas ____

Measurement methods, instrument IDs, calibration and uncertainty basis ____ Load and environmental conditions ____ Independent locations withheld from analysis ____

## 3. Input evidence

| Input ID | Observation or confirmed requirement | Units | Raw file and date | Verified by and scope | Gaps |
|---|---|---|---|---|---|
| | | | | | |

## 4. NetArch-generated design

Survey snapshot ID ____ Initial proposal JSON and checksum ____ PDF and CSV revision ____ Generator notes and selection criteria ____ Capture time ____

| Stable site ID | Generated ID | Estimate and units | Proposed location or product | Assumptions | Export reference |
|---|---|---|---|---|---|
| | | | | | |

## 5. Independent measurements

| Observation ID | Site ID | Measured result and units | Method and conditions | Uncertainty | Evidence ID | Checker and date |
|---|---|---|---|---|---|---|
| | | | | | | |

## 6. Engineering discrepancies

Attach [PILOT-COMPARISONS.csv](PILOT-COMPARISONS.csv). Preserve leading zeros in criteria IDs. Copy the relevant row per object, metric and load case. Assign unique observation IDs. The ten criteria and comparison procedures are in [PILOT-ACCEPTANCE.md](PILOT-ACCEPTANCE.md).

The original register covered signed difference, uncertainty, evidence, disposition and a retest link. The expanded sheet adds method, timestamp, baseline revision, absolute and percentage differences, action details and linked retest results. It is a manual register. Have the checker independently recalculate each reported difference.

- Let N be the frozen NetArch value and I the independent reference, in matching units and scope. Signed difference = N − I. Absolute difference = |N − I|. Preserve precision through calculation and explain rounding.
- For positive ratio-scale references with a meaningful zero, signed percentage difference = 100 × (N − I) / I. Record the denominator and exclusions. If I is zero, negative, missing, or too uncertain to support a ratio, leave percentage blank and explain why. A measured zero can still support an absolute difference.
- Use dB for differences between RSSI readings in dBm and percentage points for coverage shares with the same denominator. Never compute relative percentages on dBm, coordinates, IDs or categorical claims. For positions use a common calibrated frame and record the planar distance between the two locations. For categorical mismatches record both claims and the conflict.
- Keep uncertainty with units, source, confidence basis and the engineer's agreed decision rule. Account for common inputs if results are correlated. Do not assign zero uncertainty to missing data. If a comparison is not defensible, leave calculations blank and mark Unverified.
- Use Pass, Warning or Fail only against a signed rule. Missing evidence or an absent rule leaves the claim Unverified. Retain known failures. Do not combine unrelated metrics or treat missing locations as successful coverage.

| Criterion | Matched observations / in scope | Excluded and reason | Largest absolute difference and units | Disposition | Reviewer comments |
|---|---|---|---|---|---|
| | | | | | |

## 7. Validation findings

| Rule and export revision | Software status | Affected objects | Independent finding | Disposition and evidence |
|---|---|---|---|---|
| | | | | |

## 8. Unverified assumptions

| Assumption or missing input | Impact | Decision withheld | Evidence needed | Owner and date |
|---|---|---|---|---|
| | | | | |

## 9. Corrective actions and retests

Append a new comparison row per retest with its own revision and evidence. Cross-link the old and new observation IDs. Retain the original values and disposition.

| Prior ID | Cause and correction | Owner and due date | Retest ID and method | Result and uncertainty | Evidence | Disposition |
|---|---|---|---|---|---|---|
| | | | | | | |

## 10. Final engineering review

Pass ____ Warning ____ Fail ____ Unverified ____ Exclusions ____ Remaining risks ____

Permitted preliminary use ____ Decisions withheld ____ Follow-up visit ____ Final backup and preview verification ____

Technician and date ____ Independent checker and date ____ Engineer signature and date ____

Record final disposition in the acceptance form. This report cannot authorize installation or procurement.
