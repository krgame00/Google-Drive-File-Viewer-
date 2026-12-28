import importlib.util
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
CHECK_SCRIPT = ROOT / "scripts" / "checks" / "check_drive_alive.py"
DAILY_SCRIPT = ROOT / "scripts" / "daily_drive_check_and_push.py"
WORKFLOW_YML = ROOT / ".github" / "workflows" / "daily-drive-check.yml"


def load_check_module():
    spec = importlib.util.spec_from_file_location("check_drive_alive", CHECK_SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class CiDriveCheckHardeningTests(unittest.TestCase):
    def test_build_drive_check_url_quotes_id_and_key(self):
        mod = load_check_module()
        url = mod.build_drive_check_url("id/with&chars?x=1", "fake-key+value=")
        self.assertIn("/files/id%2Fwith%26chars%3Fx%3D1?", url)
        self.assertTrue(url.endswith("&key=fake-key%2Bvalue%3D"))

    def test_redact_secret_masks_literal_key_and_query_param(self):
        mod = load_check_module()
        fake_key = "fakeTestKeyValue123456"
        raw = f"Request failed for https://example.test/v3?key={fake_key}&alt=json ({fake_key})"
        redacted = mod.redact_secret(raw, fake_key)
        self.assertNotIn(fake_key, redacted)
        self.assertIn("key=REDACTED", redacted)

        other = mod.redact_secret("Upstream echoed key=anotherSecretToken&foo=bar", "")
        self.assertNotIn("anotherSecretToken", other)
        self.assertIn("key=REDACTED", other)

    def test_daily_script_checks_git_exit_codes(self):
        src = DAILY_SCRIPT.read_text(encoding="utf-8")
        self.assertIn('a = run_proc(["git", "add"', src)
        self.assertIn("if a.returncode != 0:", src)
        self.assertIn("if c.returncode != 0:", src)
        self.assertIn('rb = run_proc(["git", "pull", "--rebase", "origin", "main"])', src)
        self.assertIn("if rb.returncode != 0:", src)

    def test_workflow_scopes_contents_write_to_job(self):
        yml = WORKFLOW_YML.read_text(encoding="utf-8")
        self.assertIn("permissions: {}", yml)
        self.assertIn("  drive-alive-check:\n    permissions:\n      contents: write", yml)


if __name__ == "__main__":
    unittest.main()
