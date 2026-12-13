"""NetArch snapshots. Never import the application or initialize a source database."""
import argparse
import fcntl
import hashlib
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

DB = "netarch.db"
COLLECTIONS = ("rooms", "annotations", "devices", "connections", "racks", "networks", "requirements")
ID = re.compile(r"(snapshot|rollback)-\d{8}T\d{12}Z-[0-9a-f]{12}")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sync_directory(directory):
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def publish(stage, destination):
    # Flush the staged tree before exposing it or retiring any older snapshots.
    for directory, _, files in os.walk(stage, topdown=False):
        for name in files:
            with open(Path(directory) / name, "rb") as stream:
                os.fsync(stream.fileno())
        sync_directory(directory)
    require(not destination.exists(), "Destination already exists")
    stage.rename(destination)
    sync_directory(destination.parent)


def inventory(directory):
    """Include empty directories. Reject links, devices and other special files."""
    require(directory.is_dir() and not directory.is_symlink(), f"Missing or unsafe {directory}")
    result = {}
    for entry in directory.iterdir():
        require(not entry.is_symlink(), f"Unexpected link {entry}")
        if entry.is_dir():
            result[entry.name] = inventory(entry)
        else:
            require(entry.is_file(), f"Unexpected file type {entry}")
            with entry.open("rb") as stream:
                result[entry.name] = hashlib.file_digest(stream, "sha256").hexdigest()
    return result


def inspect_data(directory):
    """Inspect a standalone backup with no journal files or SQLite writes."""
    files = inventory(directory)
    require(set(files) == {DB, "uploads"}, "Unexpected or missing snapshot contents")
    uploads = directory / "uploads"
    require(uploads.is_dir(), "Missing uploads directory")
    with closing(sqlite3.connect((directory / DB).as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        require(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "SQLite integrity failed")
        require(not db.execute("PRAGMA foreign_key_check").fetchone(), "Broken foreign keys")
        projects = {}
        for pid, name, settings in db.execute("SELECT id,name,settings FROM projects"):
            require(pid and name.strip() and isinstance(json.loads(settings), dict), "Invalid project")
            projects[pid] = name
        buildings = dict(db.execute("SELECT id,project_id FROM buildings"))
        floors = dict(db.execute("SELECT id,project_id FROM floors"))
        for (data,) in db.execute("SELECT data FROM products"):
            require(isinstance(json.loads(data), dict), "Invalid catalog record")
        db.row_factory = sqlite3.Row
        for table in ("floors", "surveys", *COLLECTIONS):
            for row in db.execute(f"SELECT * FROM {table}"):
                item = json.loads(row["data"])
                pid = row["project_id"]
                require(pid in projects and item["projectId"] == pid and item["id"] == row["id"],
                        f"Invalid {table} record")
                if table == "floors":
                    require(buildings.get(row["building_id"]) == pid and
                            item["buildingId"] == row["building_id"], "Invalid floor building")
                if table == "surveys":
                    require(floors.get(row["floor_id"]) == pid and
                            item["floorId"] == row["floor_id"], "Invalid survey floor")
                if table not in ("floors", "surveys"):
                    continue
                revisions = item.get("history", []) if table == "floors" else []
                for record in [item, *revisions]:
                    ref = record["file"]
                    if ref is None and table == "floors" and record["previewName"] is None:
                        continue
                    require(isinstance(ref, dict), "Missing file metadata")
                    names = [ref["storedName"]]
                    if table == "floors":
                        names.append(record["previewName"])
                    for name in names:
                        require(isinstance(name, str) and Path(name).name == name and
                                (uploads / name).is_file(), f"Missing or unsafe upload {name}")
                    require((uploads / names[0]).stat().st_size == ref["size"], "Upload size mismatch")
    return dict(integrity="ok", project_count=len(projects), projects=projects,
                upload_count=sum(p.is_file() for p in uploads.rglob("*")), sha256=files)


def verify(snapshot):
    require(ID.fullmatch(snapshot.name) and not snapshot.is_symlink(), "Invalid snapshot ID")
    require({p.name for p in snapshot.iterdir()} == {"data", "manifest.json"}, "Incomplete snapshot")
    manifest = snapshot / "manifest.json"
    require(manifest.is_file() and not manifest.is_symlink(), "Invalid manifest")
    info = json.loads(manifest.read_bytes())
    require(info["id"] == snapshot.name and info["version"] == 1, "Invalid snapshot metadata")
    require(info["contents"] == inspect_data(snapshot / "data"), "Snapshot checksum or metadata mismatch")
    return info


def capture(source, target):
    """Reject concurrent database commits or upload changes across the copy."""
    path = source / DB
    require(path.is_file() and not path.is_symlink(), f"Missing or unsafe database {path}")
    target.mkdir()
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        def version():
            return db.execute("PRAGMA data_version").fetchone()[0]

        original = path.stat()
        initial = version()
        files = inventory(source / "uploads")
        with closing(sqlite3.connect(target / DB)) as copy:
            db.backup(copy)
            # Publish a self-contained SQLite file. Only the copy changes journal mode.
            copy.execute("PRAGMA journal_mode=DELETE")
        shutil.copytree(source / "uploads", target / "uploads", symlinks=True)
        require(files == inventory(source / "uploads") and initial == version()
                and os.path.samestat(original, path.stat()),
                "Source changed during capture. Retry when idle.")
    contents = inspect_data(target)
    require(contents["sha256"]["uploads"] == files, "Uploads changed during copy")
    return contents


def snapshot(source, root, kind="snapshot"):
    now = datetime.now(timezone.utc)
    name = f"{kind}-{now:%Y%m%dT%H%M%S%fZ}-{uuid4().hex[:12]}"
    final = root / name
    with tempfile.TemporaryDirectory(dir=root, prefix=".capture-") as tmp:
        stage = Path(tmp) / name
        stage.mkdir()
        contents = capture(source, stage / "data")
        info = dict(version=1, id=name, timestamp=now.isoformat(), source=str(source), contents=contents)
        (stage / "manifest.json").write_text(json.dumps(info, indent=2))
        verify(stage)
        publish(stage, final)
    return final


def prune(source, root, keep):
    # Only complete, verified snapshots of this data directory count toward retention.
    # Preserve the latest populated snapshot even if a new database is empty.
    require(keep >= 1, "BACKUP_KEEP must be positive")
    valid = 0
    populated = False
    for path in sorted(root.glob("snapshot-*"), reverse=True):
        if not ID.fullmatch(path.name):
            continue
        try:
            info = verify(path)
        except Exception as error:
            print(f"Skipping invalid snapshot {path}: {error}", file=sys.stderr)
            continue
        if info["source"] != str(source):
            continue
        valid += 1
        has_projects = bool(info["contents"]["project_count"])
        if valid > keep and (populated or not has_projects):
            shutil.rmtree(path)
        populated |= has_projects


def restore(source, root, name, confirm):
    require(ID.fullmatch(name), "Supply a snapshot directory name")
    selected = root / name
    info = verify(selected)
    with tempfile.TemporaryDirectory(dir=source.parent, prefix=".restore-") as tmp:
        stage = Path(tmp) / "data"
        shutil.copytree(selected / "data", stage, symlinks=True)
        require(inspect_data(stage) == info["contents"], "Staged restore failed verification")
        if confirm:
            print("Rollback:", snapshot(source, root, "rollback"))
        prefix = "restored" if confirm else "preview"
        destination = source.parent / f"{source.name}.{prefix}-{uuid4().hex}"
        publish(stage, destination)
        return destination


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["create", "watch", "verify", "restore"])
    parser.add_argument("name", nargs="?")
    parser.add_argument("--confirm", action="store_true", help="Create rollback and prepare a new DATA_DIR")
    args = parser.parse_args()
    if args.action in ("restore", "verify") and not ID.fullmatch(args.name or ""):
        parser.error("Expected a snapshot or rollback ID")
    source = Path(os.environ.get("DATA_DIR", "data")).resolve()
    root = Path(os.environ.get("BACKUP_DIR", source.parent / "backups")).resolve()
    require(not root.is_relative_to(source) and not source.is_relative_to(root),
            "Backup and data directories must be separate")
    keep = int(os.environ.get("BACKUP_KEEP", "14"))
    interval = int(os.environ.get("BACKUP_INTERVAL_SECONDS", "86400"))
    require(keep >= 1 and interval >= 1, "Retention and interval must be positive")
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    while True:
        try:
            with (root / ".netarch.lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                if args.action == "verify":
                    print(json.dumps(verify(root / args.name), indent=2))
                    return
                if args.action == "restore":
                    print("Verified data:", restore(source, root, args.name, args.confirm))
                    return
                saved = snapshot(source, root)
                print("Verified backup:", saved, flush=True)
                prune(source, root, keep)
        except Exception as error:
            if args.action != "watch":
                raise
            print(f"Backup failed: {error}. Retrying shortly.", file=sys.stderr, flush=True)
            time.sleep(min(interval, 30))
            continue
        if args.action != "watch":
            return
        time.sleep(interval)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        main()
    except Exception as error:
        sys.exit(f"NetArch backup operation failed: {error}")
