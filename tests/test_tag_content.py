import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "checks" / "tag_content_from_filenames.py"
TAG_CATS_SCRIPT = ROOT / "tools" / "tag_categories.py"
MERGED_JSON = ROOT / "collections_merged.json"


def load_tagger():
    spec = importlib.util.spec_from_file_location("tag_content_from_filenames", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TagContentTests(unittest.TestCase):
    def test_single_file_rar_with_rj_code(self):
        mod = load_tagger()
        info = mod.tag_single_file({
            "kind": "file",
            "drive_name": "[Kimochi] RJ01558964.rar",
            "title": "อีเวนต์ #0 — 17.7.69",
            "desc": "XBep V3 · 17.7.69 · จากชื่อโฟลเดอร์",
        })
        self.assertEqual(info["content"], ["game"])
        self.assertEqual(info["content_primary"], "game")
        self.assertEqual(info["format"], ["archive"])
        self.assertEqual(info["creators"], ["Kimochi"])

    def test_single_file_game_with_asmr_desc(self):
        mod = load_tagger()
        info = mod.tag_single_file({
            "kind": "file",
            "drive_name": "[Kimochi] BunnyComing_1.0.1_Windows.rar",
            "title": "โพสต์ #11",
            "desc": "แจกเกมจ้า(สำหรับPC) น่าจะแนว ASMRxL2D [RJ01472279]",
        })
        self.assertEqual(info["content"], ["game", "asmr"])
        self.assertEqual(info["content_primary"], "game")
        self.assertEqual(info["format"], ["archive"])

    def test_single_file_game_with_animation_desc(self):
        mod = load_tagger()
        info = mod.tag_single_file({
            "kind": "file",
            "drive_name": "[Kimochi] Oral_H_Player_3.rar",
            "title": "โพสต์ #11 (Clean14)",
            "desc": "เกมจ้า [RJ01687612] น่าจะแนว L2D Animation",
        })
        self.assertEqual(info["content"], ["game", "animation"])
        self.assertEqual(info["content_primary"], "game")
        self.assertEqual(info["format"], ["archive"])

    def test_single_file_apk_has_app_format_and_game_content(self):
        mod = load_tagger()
        info = mod.tag_single_file({
            "kind": "file",
            "drive_name": "[Kimochi] aslwmus-1.2.0.apk",
            "title": "โพสต์ #25",
            "desc": "แจกเกมจ้า",
        })
        self.assertEqual(info["content"], ["game"])
        self.assertEqual(info["content_primary"], "game")
        self.assertEqual(info["format"], ["app"])

    def test_single_file_non_game_video_not_tagged_game(self):
        mod = load_tagger()
        info = mod.tag_single_file({
            "kind": "file",
            "drive_name": "[Creator]-Cosplay 1080p.mp4",
            "title": "ตัวอย่าง",
            "desc": "คลิปคอสเพลย์จากเกม",
        })
        self.assertEqual(info["content"], ["cosplay"])
        self.assertNotIn("game", info["content"])
        self.assertEqual(info["format"], ["clip"])

    def test_folder_mentioning_game_never_tagged_game(self):
        mod = load_tagger()
        info = mod.tag_folder([
            "18นาที54วิ [Tiny Asa]-ตัวละครจากเกม NIKKE 1080P.mp4",
            "331รูป [Twitter] KotoriYanyan-รวมคอสจาก Anime และเกมต่างๆ",
        ])
        self.assertNotIn("game", info["content"])

    def test_live_dataset_all_alive_items_have_content_tags(self):
        items = json.loads(MERGED_JSON.read_text(encoding="utf-8"))
        alive = [it for it in items if not it.get("dead")]
        folders = [it for it in alive if it.get("kind") != "file"]
        files = [it for it in alive if it.get("kind") == "file"]
        self.assertEqual(len(alive), 44)
        self.assertEqual(len(folders), 31)
        self.assertEqual(len(files), 13)
        for it in folders:
            self.assertTrue(it.get("content"), f"alive folder missing content: {it.get('id')}")
            self.assertNotIn("game", it.get("content", []), f"folder misclassified as game: {it.get('id')}")
        for it in files:
            self.assertIn("game", it.get("content", []), f"alive single file missing game tag: {it.get('id')}")
            self.assertEqual(it.get("content_primary"), "game")
        for it in alive:
            self.assertIsInstance(it.get("size"), int, f"alive item missing int size: {it.get('id')}")
            self.assertGreater(it["size"], 0, f"alive item size must be > 0: {it.get('id')}")

    def test_tag_categories_merges_and_preserves_size(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            tools_dir = root / "tools"
            reports_dir = root / "reports"
            tools_dir.mkdir()
            reports_dir.mkdir()
            script = tools_dir / "tag_categories.py"
            script.write_text(TAG_CATS_SCRIPT.read_text(encoding="utf-8"), encoding="utf-8")

            records = [
                {"id": "a1", "title": "Alive", "kind": "folder", "dead": False, "size": 100},
                {"id": "d1", "title": "Dead", "kind": "folder", "dead": True, "size": 555},
            ]
            data_js = root / "collections-data.js"
            data_js.write_text(
                "const XBEP_COLLECTION = " + json.dumps(records, ensure_ascii=False) + ";\n",
                encoding="utf-8",
            )
            meta_json = reports_dir / "media_meta.json"
            meta_json.write_text(
                json.dumps({"items": {"a1": {"bytes": 987654, "video_count": 1, "file_count": 1, "max_height": 1080}}}),
                encoding="utf-8",
            )

            # With media_meta.json: updates a1 size, preserves d1 size
            res = subprocess.run([sys.executable, str(script)], cwd=root, capture_output=True, text=True, check=False)
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            raw = data_js.read_text(encoding="utf-8")
            updated = json.loads(raw[raw.index("["):raw.rindex(";")])
            by_id = {x["id"]: x for x in updated}
            self.assertEqual(by_id["a1"]["size"], 987654)
            self.assertEqual(by_id["d1"]["size"], 555)

            # Without media_meta.json: preserves both existing sizes
            meta_json.unlink()
            res2 = subprocess.run([sys.executable, str(script)], cwd=root, capture_output=True, text=True, check=False)
            self.assertEqual(res2.returncode, 0, res2.stdout + res2.stderr)
            raw2 = data_js.read_text(encoding="utf-8")
            updated2 = json.loads(raw2[raw2.index("["):raw2.rindex(";")])
            by_id2 = {x["id"]: x for x in updated2}
            self.assertEqual(by_id2["a1"]["size"], 987654)
            self.assertEqual(by_id2["d1"]["size"], 555)


if __name__ == "__main__":
    unittest.main()
