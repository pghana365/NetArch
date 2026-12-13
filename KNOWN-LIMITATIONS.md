# Pilot limitations and decision boundaries

| Area | Limit | Field control |
|---|---|---|
| Plan images | PDF import uses page one. One scale cannot correct perspective or nonuniform stretching. | Check two independent dimensions and landmark positions. Replace distorted drawings in a separate revision. |
| Rooms and devices | Rectangular room geometry, manual placement and grouped endpoints simplify buildings. Unmapped space may be inaccessible. | Verify each room and individual critical endpoints. Check labels at working zoom. |
| Evidence | Notes and source links are editable. A reference cannot prove its contents. No signed audit trail or per-field evidence history exists. | Keep a separate versioned field log and retain originals. Review references after edits. |
| Catalog and cost | Demo profiles are illustrative. Commercial evidence requires human review. Some prices may be outdated and missing costs are excluded. | Confirm manufacturer revision, local quote and availability before any purchasing decision. |
| Network design | Generated VLANs, subnets and port assignments are proposals. Host counts reflect recorded assignments. Guest policy, licensing, failover and throughput are not tested on live equipment. | Check addressing, DHCP demand, controller support and actual network policy separately. |
| Cabling | Route selection is heuristic. Drawn paths, geometric tails, storey heights and service allowances may differ from the installation. Counts do not model conduit fill by diameter. | Trace paths, verify penetrations, segregation and bend limits. Obtain cable certification separately. |
| Rack engineering | Both faces reserve the same U space. Enclosure depth is approximate usable space. Input ratings approximate heat. | Check rail fit, weights, loading, power feeds, UPS runtime, cooling and airflow on site. |
| Wi-Fi | Strongest readings at each coordinate and interpolation can conceal weak service. The analysis rectangle can include exterior space. Image colours cannot establish RSSI. | Check raw samples by network and band. Repeat measurements after installation. |
| Survey reports | Validation and PDF use the last eligible structured import in project order, independent of interactive filters. Capture order may differ from import order. | Check the selected survey, frame, dates and network mix before issuing a report. |
| Persistence | Server-backed edits require connectivity. Collection saves are separate operations. A browser warning cannot guarantee recovery after a crash. Regeneration can replace generated records. | Use one editor, save and reopen, and take verified snapshots before major edits. Store protected copies off-machine. |

Stop affected calculations when geometry is unreliable. Withhold equipment or installation decisions where evidence is incomplete. Software tests exercise logic and persistence using synthetic inputs. They establish no field accuracy, regulatory compliance, RF performance or installation approval.
