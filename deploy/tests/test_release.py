import io
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import release


class Releases(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.version = "v2.0.0-beta.2-r1.1-abcdef123456"
        self.app = self.root / "app"
        self.app.mkdir()
        (self.app / ".release").write_text("previous")
        self.new = self.root / "candidate"
        self.new.mkdir()
        (self.new / ".release").write_text(self.version)
        for name in ("compose", "run", "probe"):
            mock = patch.object(release, name)
            setattr(self, name, mock.start())
            self.addCleanup(mock.stop)

    def activate(self):
        release.activate(self.root, self.new, self.version)

    def test_build_failure_keeps_old_service(self):
        self.compose.side_effect = ["cid", RuntimeError()]
        with self.assertRaises(RuntimeError):
            self.activate()
        self.assertEqual((self.app / ".release").read_text(), "previous")
        self.assertEqual(self.compose.call_count, 2)

    def test_success_and_rollback(self):
        self.activate()
        self.probe.assert_called_once_with(self.version)
        with self.assertRaises(ValueError):
            release.restore(self.root, "different")
        release.restore(self.root, self.version)
        self.probe.assert_called_with("previous")
        self.assertEqual((self.app / ".release").read_text(), "previous")

    def test_map_failure(self):
        self.compose.side_effect = ["cid", "", "", RuntimeError(), ""]
        with self.assertRaises(RuntimeError):
            self.activate()
        self.probe.assert_called_once_with("previous")
        self.assertIn("--force-recreate", self.compose.call_args[0])

    def test_readiness_failure(self):
        self.compose.side_effect = ["cid", "", RuntimeError(), ""]
        with self.assertRaises(RuntimeError):
            self.activate()
        self.probe.assert_called_once_with("previous")

    def test_external_failure(self):
        self.probe.side_effect = [RuntimeError(), None]
        with self.assertRaises(RuntimeError):
            self.activate()
        self.assertEqual((self.app / ".release").read_text(), "previous")

    def test_archive_boundaries(self):
        for name in ("../private/pilot.env", ".env", "dist/link", "/tmp/file"):
            archive = self.root / "bundle"
            with tarfile.open(archive, "w:gz") as tar:
                info = tarfile.TarInfo(name)
                if name == "dist/link":
                    info.type = tarfile.SYMTYPE
                tar.addfile(info, io.BytesIO())
            with self.assertRaises(ValueError):
                release.unpack(archive, self.new)

    def test_real_package(self):
        with tempfile.TemporaryDirectory() as dest:
            release.unpack(".local/portal.tar.gz", Path(dest))
            self.assertTrue((Path(dest) / "apps/api/server.ts").exists())
            self.assertFalse((Path(dest) / "deploy/compose.yaml").exists())

    def test_workflow_identity(self):
        claims = dict(repository="williamzenger/runwise", repository_id="1502897769", ref="refs/heads/main",
                      workflow_ref="williamzenger/runwise/.github/workflows/production.yml@refs/heads/main",
                      environment="production", event_name="workflow_dispatch",
                      sha="abcdef123456" + "a" * 28, run_number="1", run_attempt="1")
        release.validate_claims(claims, self.version)
        for name in claims:
            with self.assertRaises(ValueError):
                release.validate_claims({**claims, name: "untrusted"}, self.version)

    def test_compose_version_must_match_before_cutover(self):
        (self.new / "deploy").mkdir()
        self.compose.return_value = '{"services":{"portal":{"image":"runwise-portal:latest","environment":{"RUNWISE_RELEASE":"local"}}}}'
        with self.assertRaises(ValueError):
            release.configure(self.new, self.version)
        self.assertIn(self.version, (self.new / "deploy/.env").read_text())
        self.compose.return_value = self.compose.return_value.replace("local", self.version)
        release.configure(self.new, self.version)
