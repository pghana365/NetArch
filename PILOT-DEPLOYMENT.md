# Deploy NetArch for a supervised pilot

Use a dedicated, approved Linux account on encrypted local storage. Limit access to one trusted operator and loopback. Review [security](PILOT-SECURITY-REVIEW.md) and [entry criteria](PILOT-ENTRY-CRITERIA.md) before collecting site information. This guide assumes a source copy of the reviewed version including uncommitted work, package-lock.json, client, server, shared, scripts, tests, tsconfig.json and vite.config.ts. Do not copy existing databases, uploads, node_modules, backups or secrets into the installation.

## Prerequisites

- Tested on Linux x86-64 with Node.js 24.22.3, npm 11.19.1, Python 3.12.14 and Chromium 156. Use Node 24 LTS with built-in node:sqlite. The locked PDF library requires at least 22.13 on Node 22. Older releases and other majors were not qualified.
- Python 3.11+ with sqlite3, fcntl and hashlib.file_digest is required for backups. Native Windows lacks fcntl. macOS and WSL were not tested. Use a filesystem with reliable SQLite locking, flock, fsync and atomic renames. Reserve space for WAL, uploads, retention, staging, exports and a full separate restore.
- npm needs registry access or a complete trusted cache. Install development dependencies too. Vite builds React, tsx runs Express and concurrently supervises the API and Python worker. Production startup rebuilds dist and requires a writable dedicated source copy. Keep persistent evidence outside the build tree.

## Install from the source root

Use Bash. Run each block from the same source directory. Stop on any failure.

```sh
umask 077
node --version
npm --version
python3 --version
node -e "require('node:sqlite')"
python3 -c "import sqlite3, fcntl, hashlib; assert hasattr(hashlib, 'file_digest')"
npm ci --include=dev
npm run typecheck
npm run build
```

For an offline install use `npm ci --include=dev --offline --cache "$NPM_CACHE"` with NPM_CACHE set to a populated, writable cache. Rehearse this before leaving for site.

## Select private storage and start

No environment variable is mandatory for the application itself. Explicit paths are essential for pilot isolation. In this workspace use the existing prepared directory below. On a separate approved installation use the private directory created once under [acceptance prerequisites](PILOT-ACCEPTANCE.md) instead. Record its absolute path and reuse it on every restart.

```sh
umask 077
export PILOT_ROOT=/workspace/NetArch-field-pilot
export DATA_DIR="$PILOT_ROOT/data" BACKUP_DIR="$PILOT_ROOT/backups"
export HOST=127.0.0.1 PORT=4100
export MAX_UPLOAD_MB=25 BACKUP_KEEP=14 BACKUP_INTERVAL_SECONDS=86400
export SEED_DEMO_CATALOG=false
unset AI_API_KEY AI_MODEL AI_BASE_URL
mkdir -p "$DATA_DIR/uploads" "$BACKUP_DIR"
realpath "$DATA_DIR" "$DATA_DIR/uploads" "$BACKUP_DIR"
stat -c '%a %U %n' "$PILOT_ROOT" "$DATA_DIR" "$DATA_DIR/uploads" "$BACKUP_DIR"
```

Check ownership and permissions before proceeding. Require private directories (0700), owner-only files (0600), distinct non-nested data and backup trees and the intended database. Stop on unexpected existing files. Never correct a wrong path by deleting its contents.

```sh
npm start
```

From a second shell with the same exports, run the following and open the local URL in a browser.

```sh
curl -fsS "http://$HOST:$PORT/api/health"
curl -fsS "http://$HOST:$PORT/api/projects"
curl -fsS -o /dev/null "http://$HOST:$PORT/"
```

Expect a true ok value and an empty project list on first launch. Stop if Audit Lab appears. Verify the UI loads and the worker prints a verified backup. Health alone does not check backup status. Continue with [operations](PILOT-OPERATIONS.md).

## Defaults and alternatives

Express serves dist, /api and /files together on 127.0.0.1 port 4000 by default. DATA_DIR defaults to ./data and contains netarch.db in WAL mode and uploads/. There is no independent upload path. BACKUP_DIR defaults to backups beside DATA_DIR. The size, retention and interval values above match defaults. SEED_DEMO_CATALOG=false suppresses initialization of an empty catalog. Existing entries remain. Supply approved products separately.

Development only, use `HOST=127.0.0.1 PORT=4000 npm run dev` with isolated paths. Vite uses port 5173 and proxies to localhost:4000. Changing PORT alone breaks that proxy. For production use npm start. Starting server/index.ts directly omits the worker.

## Optional regression rehearsal

Use a separate disposable source copy and private test paths. The existing workflow uses isolated regression fixtures. Never include these in pilot evidence. The Linux browser harness expects /usr/bin/chromium, pdftotext and pdfdetach (Poppler utilities), and runs Chromium without its sandbox. Use only an isolated test machine and trusted local files.

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install playwright Pillow
npm test
npm run typecheck
npm run build
python3 tests/workflow.py
```
