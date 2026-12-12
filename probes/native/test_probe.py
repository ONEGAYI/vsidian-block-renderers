"""复核一次已有的实测，不重新运行编译器。"""
import json
from pathlib import Path
import sys
import unittest
import xml.etree.ElementTree as ET


class NativeEvidence(unittest.TestCase):
    def test_complete_document(self):
        self.assertEqual(stages["chart"]["exit"], 0)
        self.assertTrue(report["chart"]["usedCSV"])
        self.assertTrue(report["chart"]["usedFragment"])
        self.assertTrue(report["chart"]["usedFandol"])
        self.assertFalse(report["chart"]["missingCharacters"])
        routes = report["svg"]
        self.assertEqual(set(routes), {"xdv", "pdf-dvisvgm", "pdf-pdf2svg", "pdf-cairo"})
        self.assertEqual(stages["pdf"]["exit"], 0)
        self.assertIn("FandolSong", (evidence / "fonts.log").read_text(errors="replace"))
        # 需要至少一个包含曲线和嵌入图片的实际产物；中文、数学仍须看图。
        candidates = []
        for name, summary in routes.items():
            if not summary:
                continue
            self.assertEqual(stages[name]["exit"], 0)
            root = ET.parse(evidence / (name + ".svg")).getroot()
            self.assertEqual(root.tag, "{http://www.w3.org/2000/svg}svg")
            self.assertEqual(len(root.attrib["viewBox"].split()), 4)
            self.assertEqual(summary["paths"], len(root.findall(".//{*}path")))
            if summary["paths"] and summary["embeddedImages"] and not summary["externalRefs"]:
                candidates.append(name)
        self.assertIn("pdf-cairo", candidates)

    def test_diagnostic(self):
        self.assertNotIn(stages["syntax"]["exit"], (None, 0))
        self.assertRegex((evidence / "syntax.log").read_text(errors="replace"),
                         r"main\.tex:3: Undefined control sequence")

    def test_read_boundary(self):
        self.assertEqual(report["reads"]["control"], "read")
        for name in ("control", "parent", "absolute", "indirect", "link"):
            result = report["reads"][name]
            if name == "link" and result == "unavailable":
                self.assertIn("linkError", report)
                continue
            self.assertIn(result, ("read", "denied"))
            log = (evidence / (name + ".log")).read_text(errors="replace")
            self.assertEqual("R01-OUTSIDE" in log, result == "read")
            if result == "denied":
                self.assertIn("openin_any", log)
                self.assertNotIn(stages[name]["exit"], (None, 0))

    def test_shell(self):
        self.assertEqual(stages["shell"]["exit"], 0)
        self.assertIn("R01-SHELL=0", (evidence / "shell.log").read_text(errors="replace"))
        self.assertFalse(report["commandMarker"])

    def test_timeout_and_cleanup(self):
        self.assertTrue(report["loopStarted"])
        self.assertTrue(stages["loop"]["timeout"])
        self.assertIsNone(stages["loop"]["exit"])
        self.assertTrue(report["cleaned"])
        self.assertFalse(Path(report["temporaryRoot"]).exists())


if __name__ == "__main__":
    evidence = Path(sys.argv.pop(1))
    report = json.loads((evidence / "report.json").read_text(encoding="utf-8"))
    stages = report["stages"]
    unittest.main()
