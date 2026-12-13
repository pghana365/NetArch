# Pilot security review

**Conditional local use only.** Source review and isolated functional checks covered the Express API, file handling, UI, environment settings and backup worker. No network scanning or external security testing was performed.

| Area | Observed behavior | Required decision or control |
|---|---|---|
| Authentication and access | No application accounts, password store, login sessions, user roles or project-level authorization. Any client reaching the service can use project and catalog operations. | Restrict to one trusted operator on an approved private device. No shared workstation, LAN listener, public preview or forwarded port. Decide on authenticated access and authorization before multi-user use. |
| Local HTTP | Default 127.0.0.1:4000, configurable HOST and PORT. No built-in TLS. No explicit origin or CSRF enforcement for mutations. | Use loopback and a dedicated browser profile. Avoid unrelated browsing while running. Before wider access require a security design covering authenticated TLS, request-origin protections, permissions, session controls and audit logging. |
| Uploads | Memory-backed multipart processing, two files per request at most, 25 MiB per file by default. Signature sniffing, generated UUID filenames, dimension checks and forced serving types. PDF preview is supplied separately by the browser. | Use trusted approved files. Header checks cannot demonstrate full decodability, absence of malicious content or correspondence between PDF and preview. Review stronger file validation, malware controls and resource limits before allowing untrusted submissions. |
| Downloads | File routes check stored names, set nosniff and restrictive content policy, and force attachment for CSV, JSON and PDF. Valid file names are accessible without login. Browser caching permits private reuse for an hour. | Protect browser profiles and downloads. Pilot JSON and PDF contain original and superseded plans. Restrict report recipients and decide on cache policy before shared use. |
| Data and backups | SQLite, WAL, uploads, manifests, previews and exports have no application-level encryption. Snapshot checksums detect corruption. They do not authenticate a trusted publisher. | Require encrypted storage and transfers, named custodians and an independent protected copy. Run with umask 077. Verify owner-only modes. Resolve retention, off-site access and disposal before intake. |
| Secrets and external processing | AI_API_KEY, AI_MODEL and optional AI_BASE_URL are read by the backend. Configured AI can transmit requirement text or validation material externally. API logs include paths and identifiers. | Keep AI disabled unless approved. Never place credentials in Vite variables, project notes, exports or Git. Use restricted secret injection if approved. Protect logs and redact support copies. |
| Recovery and independence | The preview application is writable. Local directories under one account do not enforce checker independence. | Verify snapshots before opening a separate preview. Use independently controlled storage for checker records. Review [operations](PILOT-OPERATIONS.md) before handover. |

## Deployment evidence and limits

The clean Linux rehearsal used disposable paths and a blank raster for upload testing. A 24,310,583-byte PNG persisted across restart and isolated recovery. A request exceeding the default file limit returned 413. Interrupting a separate capture immediately before publication left the previous snapshot verifiable and recoverable. A subsequent capture succeeded. The rehearsal did not simulate disk failure, sudden power loss, concurrent editors or hostile traffic.

Operator ____ Device approval ____ Storage approval ____ Isolation verification ____  
Residual risk owner ____ Decision and restrictions ____ Date ____

Deployment checks cannot authorize a site visit or establish engineering accuracy.
