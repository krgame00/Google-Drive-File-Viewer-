import importlib.util
import json
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "checks" / "tag_content_from_filenames.py"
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


if __name__ == "__main__":
    unittest.main()
