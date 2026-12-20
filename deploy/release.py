"""Forced SSH command on the pilot host. Install separately from app releases."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.request import urlopen

ROOT = Path.home() / "runwise"
ORIGIN = "https://runwise.wilzen.duckdns.org"
MAX = 32 * 1024 * 1024
ID = r"v[0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.]+)?-r[0-9]+\.[0-9]+-[a-f0-9]{12}"


def run(*args, cwd=ROOT):
    return subprocess.run(args, cwd=cwd, check=True, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, text=True).stdout.strip()


def compose(path, *args):
    return run("docker", "compose", "-f", "deploy/compose.yaml", *args, cwd=path)


def unpack(archive, dest):
    with tarfile.open(archive, "r:gz") as tar:
        total = 0
        for index, item in enumerate(tar):
            path = Path(item.name)
            total += item.size
            if (index > 2048 or total > 96 * 1024 * 1024 or not path.parts
                    or path.is_absolute() or ".." in path.parts
                    or not (item.isfile() or item.isdir())
                    or path.parts[0] not in {"package.json", "package-lock.json", "apps",
                                              "dist", "src", "scripts", "supabase", "packages",
                                              "deploy", ".dockerignore", ".npmrc"}):
                raise ValueError("Invalid release member")
            if path.parts[0] in {"deploy", ".dockerignore", ".npmrc"}:
                continue  # Only the operator may change container/host policy.
            target = dest / path
            if item.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open("xb") as out:
                    shutil.copyfileobj(tar.extractfile(item), out)
                target.chmod(0o644)
    if not (dest / "dist/index.html").is_file():
        raise ValueError("Missing portal")


def probe(expected=None):
    for attempt in range(5):
        try:
            def get(path):
                with urlopen(ORIGIN + path, timeout=8) as response:
                    if response.url != ORIGIN + path:
                        raise ValueError("Unexpected redirect")
                    return json.load(response)
            health = get("/healthz")
            status = get("/api/status")
            if (health.get("ok") and (not expected or health.get("release") == expected)
                    and status.get("inviteOnly") is True and status.get("mode") == "supabase"
                    and get("/readyz").get("ok")):
                return
        except (OSError, ValueError):
            pass
        if attempt < 4:
            time.sleep(3)
    raise RuntimeError("Public verification failed")


def restore(root, version):
    app = root / "app"
    previous = root / ("previous-" + version)
    if not previous.is_dir() or (app / ".release").read_text().strip() != version:
        raise ValueError("Rollback target is not active")
    run("docker", "tag", "runwise-portal:before-" + version, "runwise-portal:latest")
    app.rename(root / ("failed-" + version))
    previous.rename(app)
    compose(app, "up", "-d", "--no-build", "--force-recreate", "--wait", "--wait-timeout", "120")
    probe((app / ".release").read_text().strip() if (app / ".release").exists() else None)
    print("Rollback verified", version)


def activate(root, candidate, version):
    app = root / "app"
    previous = root / ("previous-" + version)
    if previous.exists() or (root / ("failed-" + version)).exists():
        raise ValueError("Release ID already used")
    cid = compose(app, "ps", "-q", "portal")
    current = run("docker", "inspect", "-f", "{{.Image}}", cid)
    run("docker", "tag", current, "runwise-portal:before-" + version)
    compose(candidate, "build")
    app.rename(previous)
    try:
        candidate.rename(app)
    except BaseException:
        previous.rename(app)
        raise
    try:
        compose(app, "up", "-d", "--no-build", "--wait", "--wait-timeout", "120")
        compose(app, "exec", "-T", "portal", "node", "scripts/check-geo.mjs")
        probe(version)
    except BaseException:
        restore(root, version)
        raise


def validate_claims(claims, version):
    repo = "williamzenger/runwise"
    expected = {
        "repository": repo,
        "repository_id": "1502897769",
        "ref": "refs/heads/main",
        "event_name": "workflow_dispatch",
        "workflow_ref": repo + "/.github/workflows/production.yml@refs/heads/main",
        "environment": "production",
    }
    suffix = "-r" + claims["run_number"] + "." + claims["run_attempt"] + "-" + claims["sha"][:12]
    if any(claims.get(k) != v for k, v in expected.items()) or not version.endswith(suffix):
        raise ValueError("Unexpected deployment identity")


def authenticate(command):
    import jwt
    issuer = "https://token.actions.githubusercontent.com"
    token = sys.stdin.buffer.readline(16384).strip().decode("ascii")
    keys = jwt.PyJWKClient(issuer + "/.well-known/jwks", timeout=10)
    key = keys.get_signing_key_from_jwt(token)
    claims = jwt.decode(token, key.key, algorithms=["RS256"], issuer=issuer,
                        audience="runwise-" + hashlib.sha256(command.encode()).hexdigest(),
                        options={"require": ["exp", "iat", "nbf"]})
    validate_claims(claims, command.split()[1])


def configure(candidate, version):
    # Compose resolves its default .env beside the -f file on the pilot host.
    (candidate / "deploy/.env").write_text("RUNWISE_RELEASE=" + version + "\n")
    config = json.loads(compose(candidate, "config", "--format", "json"))
    portal = config["services"]["portal"]
    if (portal.get("image") != "runwise-portal:latest"
            or portal["environment"].get("RUNWISE_RELEASE") != version):
        raise ValueError("Unexpected Compose image or release version")


def main():
    os.umask(0o022)
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    command = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    if command == "check":
        probe()
        print("Runwise ready")
        return
    lock = (ROOT / "private/release.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    if re.fullmatch("rollback " + ID, command):
        authenticate(command)
        restore(ROOT, command.split()[1])
        return
    if not re.fullmatch("(deploy|verify) " + ID + " [a-f0-9]{64}", command):
        raise ValueError("Unsupported command")
    authenticate(command)
    operation, version, digest = command.split()
    if shutil.disk_usage(ROOT).free < 3 * 1024**3:
        raise RuntimeError("Insufficient disk space")
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        archive = Path(tmp) / "portal.tar.gz"
        data = sys.stdin.buffer.read(MAX + 1)
        if len(data) > MAX or hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Archive verification failed")
        archive.write_bytes(data)
        # Compose resolves ../../private and ../../geo relative to app/deploy.
        candidate = ROOT / ("candidate-" + version)
        candidate.mkdir()
        try:
            unpack(archive, candidate)
            for name in (".npmrc", ".dockerignore", "deploy/Dockerfile",
                         "deploy/compose.yaml", "deploy/health.mjs"):
                (candidate / name).parent.mkdir(exist_ok=True)
                shutil.copyfile(ROOT / "ops" / name, candidate / name)
            (candidate / ".release").write_text(version)
            configure(candidate, version)
            if operation == "verify":
                print("Package and deployment identity verified")
                return
            activate(ROOT, candidate, version)
        finally:
            if candidate.exists():
                shutil.rmtree(candidate)
        print("Published", version)


if __name__ == "__main__":
    main()
