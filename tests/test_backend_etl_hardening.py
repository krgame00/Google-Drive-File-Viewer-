import ast
import importlib.util
import json
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "shared"))
import collection_io  # noqa: E402


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class BackendEtlHardeningTests(unittest.TestCase):
    def test_atomic_write_text_preserves_target_on_invalid_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = pathlib.Path(tmp) / "data.json"
            target.write_text('{"ok": true}\n', encoding="utf-8")
            with self.assertRaises(json.JSONDecodeError):
                collection_io.atomic_write_text(target, "{not-valid-json", validate_json=True)
            self.assertEqual(target.read_text(encoding="utf-8"), '{"ok": true}\n')
            leftovers = list(pathlib.Path(tmp).glob("*.tmp.*"))
            self.assertEqual(leftovers, [])

            collection_io.atomic_write_text(target, '{"ok": false}\n', validate_json=True)
            self.assertEqual(json.loads(target.read_text(encoding="utf-8")), {"ok": False})

    def test_check_drive_names_uses_stdlib_quotes_and_minimizes_fields(self):
        script_path = ROOT / "scripts" / "checks" / "check_drive_names.py"
        src = script_path.read_text(encoding="utf-8")
        tree = ast.parse(src)
        imported = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for a in node.names:
                    imported.add(a.name.split(".")[0])
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.add(node.module.split(".")[0])
        self.assertNotIn("requests", imported)
        self.assertNotIn("owners(displayName)", src)
        self.assertNotIn('"raw": j', src)

        mod = load_module("check_drive_names", script_path)
        url = mod.build_drive_name_url("id/with&chars", "fake+key=")
        self.assertIn("/files/id%2Fwith%26chars?", url)
        self.assertIn("key=fake%2Bkey%3D", url)
        self.assertNotIn("fake+key=", collection_io.redact_secret(f"err key=fake+key=&a=1", "fake+key="))

    def test_daily_script_fails_closed_when_node_missing(self):
        src = (ROOT / "scripts" / "daily_drive_check_and_push.py").read_text(encoding="utf-8")
        self.assertNotIn("WARN: node not found", src)
        self.assertIn("ERROR: node not found", src)
        self.assertIn("sys.exit(1)", src)

    def test_reconcile_reports_passes_on_repository_data(self):
        mod = load_module("reconcile_reports", ROOT / "tools" / "reconcile_reports.py")
        stats = mod.reconcile(ROOT)
        self.assertEqual(stats["duplicate_ids"], 0)
        self.assertEqual(stats["alive_status_drift"], 0)
        self.assertEqual(stats["mega_conflicting_urls"], 0)
        self.assertEqual(mod.main(), 0)


if __name__ == "__main__":
    unittest.main()
