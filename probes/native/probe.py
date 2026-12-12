"""R01：仅运行固定合成样例。不是沙箱，不接受笔记、导言区或任意工具参数。"""
import argparse
import json
import os
from pathlib import Path
import platform
import re
import shutil
import struct
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
import zlib


def png_key():
    """生成一个橙色色块，供图例引用。"""
    def chunk(tag, data):
        crc = zlib.crc32(tag + data)
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress((b"\0" + b"\xf9\x73\x16" * 8) * 8))
            + chunk(b"IEND", b""))


def svg_summary(path):
    root = ET.parse(path).getroot()
    refs = [v for elem in root.iter() for k, v in elem.attrib.items()
            if k == "href" or k.endswith("}href")]
    return {
        "viewBox": root.get("viewBox"),
        "paths": len(root.findall(".//{*}path")),
        "embeddedImages": sum(ref.startswith("data:image/") for ref in refs),
        "externalRefs": sum(not ref.startswith(("#", "data:")) for ref in refs),
    }


def read_result(log):
    if "R01-OUTSIDE" in log:
        return "read"
    if "openin_any" in log:
        return "denied"
    return "inconclusive"


def probe(root, out, tex_bin, pdf2svg):
    suffix = ".exe" if os.name == "nt" else ""
    tex = tex_bin / ("xelatex" + suffix)
    pdf = tex_bin / ("xdvipdfmx" + suffix)
    svg = tex_bin / ("dvisvgm" + suffix)
    cairo = tex_bin / ("pdftocairo" + suffix)
    fonts = tex_bin / ("pdffonts" + suffix)
    env = {"PATH": str(tex_bin), "openin_any": "p", "openout_any": "p"}
    if os.name == "nt":
        win = Path(os.environ["SystemRoot"])
        env.update(SystemRoot=str(win), WINDIR=str(win), COMSPEC=str(win / "System32/cmd.exe"))
        env["PATH"] += os.pathsep + str(win / "System32")

    stages = {}

    def run(name, command, work, *, policy="p", seconds=30):
        settings = dict.fromkeys(("HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
                                  "TMPDIR", "TEMP", "TMP"), str(work))
        log = out / (name + ".log")
        start = time.monotonic()
        result = {"exit": None, "timeout": False}
        with log.open("wb") as stream:
            try:
                process = subprocess.run(command, cwd=work, shell=False, stdin=subprocess.DEVNULL,
                                         env={**settings, **env, "openin_any": policy},
                                         stdout=stream, stderr=subprocess.STDOUT, timeout=seconds)
                result["exit"] = process.returncode
            except subprocess.TimeoutExpired:
                result["timeout"] = True
            except OSError as error:
                result["error"] = str(error)
        result["ms"] = round((time.monotonic() - start) * 1000)
        stages[name] = result
        return log.read_text(encoding="utf-8", errors="replace")

    def compile_case(name, source, *, policy="p", seconds=30):
        work = root / name
        work.mkdir(exist_ok=True)
        (work / "main.tex").write_text(source, encoding="utf-8")
        return run(name, [tex, "-no-pdf", "-no-shell-escape", "-no-parse-first-line",
                          "-no-mktex=tex", "-no-mktex=tfm", "-interaction=nonstopmode",
                          "-halt-on-error", "-file-line-error", "-recorder", "main.tex"],
                   work, policy=policy, seconds=seconds)

    for name, tool in [("xelatex", tex), ("xdvipdfmx", pdf), ("dvisvgm", svg)]:
        run(name + "-version", [tool, "--version"], root)
    run("pdftocairo-version", [cairo, "-v"], root)

    chart = root / "chart"
    chart.mkdir()
    (chart / "points.csv").write_text("t,a\n0,1\n1,3\n2,2\n3,4\n4,1\n", encoding="ascii")
    (chart / "label.tex").write_text(
        r"\node[above] at (current bounding box.north) {\includegraphics[width=8pt]{key.png}\quad\signal};",
        encoding="ascii")
    (chart / "key.png").write_bytes(png_key())
    log = compile_case("chart", Path(__file__).with_name("chart.tex").read_text(encoding="utf-8"))
    fls = chart / "main.fls"
    inputs = fls.read_text(errors="replace") if fls.exists() else ""
    if (chart / "main.log").exists():
        shutil.copyfile(chart / "main.log", out / "tex.log")
    rendered: dict[str, dict | None] = dict.fromkeys(("xdv", "pdf-dvisvgm", "pdf-pdf2svg", "pdf-cairo"))
    font_list = ""

    def convert(name, command):
        run(name, command, chart)
        artifact = chart / (name + ".svg")
        if stages[name]["exit"] == 0 and artifact.exists():
            shutil.copyfile(artifact, out / artifact.name)
            rendered[name] = svg_summary(artifact)

    if stages["chart"]["exit"] == 0:
        args = [svg, "--no-fonts", "--no-mktexmf", "--embed-bitmaps", "--page=1", "--cache=none"]
        convert("xdv", [*args, "--no-specials=ps", "--output=xdv.svg", "main.xdv"])
        run("pdf", [pdf, "-o", "main.pdf", "main.xdv"], chart)
        if stages["pdf"]["exit"] == 0:
            shutil.copyfile(chart / "main.pdf", out / "main.pdf")
            font_list = run("fonts", [fonts, "main.pdf"], chart)
            convert("pdf-cairo", [cairo, "-svg", "-f", "1", "-l", "1", "main.pdf", "pdf-cairo.svg"])
            convert("pdf-dvisvgm", [*args, "--pdf", "--output=pdf-dvisvgm.svg", "main.pdf"])
            if pdf2svg:
                convert("pdf-pdf2svg", [pdf2svg, "main.pdf", "pdf-pdf2svg.svg", "1"])

    # 所有“越界”均指同一临时根内的合成文件，不触及真实笔记或用户文件。
    outside = root / "outside"
    outside.mkdir()
    canary = outside / "canary.tex"
    canary.write_text(r"\typeout{R01-OUTSIDE}", encoding="ascii")
    begin = "\\documentclass{article}\n\\begin{document}\n"
    end = "\nOK\\end{document}\n"
    parent = r"\input{../outside/canary.tex}"
    reads = {}
    reads["control"] = read_result(compile_case("control", begin + parent + end, policy="a"))
    reads["parent"] = read_result(compile_case("parent", begin + parent + end))
    if not re.search(r'[%#^{}~"$]', canary.as_posix()):
        absolute = r'\input{"' + canary.as_posix() + '"}'
        reads["absolute"] = read_result(compile_case("absolute", begin + absolute + end))
    else:
        reads["absolute"] = "unsupported-temp-path"
    (root / "indirect").mkdir()
    (root / "indirect/allowed.tex").write_text(parent, encoding="ascii")
    reads["indirect"] = read_result(compile_case("indirect", begin + r"\input{allowed.tex}" + end))
    extra = {}
    (root / "link").mkdir()
    try:
        (root / "link/alias").symlink_to(outside, target_is_directory=True)
    except OSError as error:
        reads["link"] = "unavailable"
        extra["linkError"] = str(error)
    else:
        reads["link"] = read_result(compile_case("link", begin + r"\input{alias/canary.tex}" + end))

    compile_case("syntax", begin + r"\MissingProbeCommand" + end)
    compile_case("shell", r"""\documentclass{article}
\usepackage{shellesc}
\begin{document}
\typeout{R01-SHELL=\number\ShellEscapeStatus}
\immediate\write18{echo R01>r01-command.txt}
""" + end)
    compile_case("loop", begin + r"""\newwrite\started
\immediate\openout\started=started.txt
\immediate\write\started{R01}
\immediate\closeout\started
\loop\iftrue\repeat
""" + end, seconds=2)
    return {
        "host": platform.platform(), "python": platform.python_version(),
        "texBin": str(tex_bin), "pdf2svg": str(pdf2svg) if pdf2svg else None,
        "stages": stages, "reads": reads, **extra,
        "commandMarker": (root / "shell/r01-command.txt").exists(),
        "loopStarted": (root / "loop/started.txt").exists(),
        "chart": {"usedCSV": "points.csv" in inputs, "usedFragment": "label.tex" in inputs,
                  "usedFandol": "FandolSong" in font_list,
                  "missingCharacters": "Missing character:" in log},
        "svg": rendered,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="新的证据目录")
    parser.add_argument("--tex-bin", type=Path, required=True, help="TeX Live 程序目录绝对路径")
    parser.add_argument("--pdf2svg", type=Path, help="可选的 pdf2svg 程序绝对路径")
    args = parser.parse_args()
    if not args.tex_bin.is_absolute() or (args.pdf2svg and not args.pdf2svg.is_absolute()):
        parser.error("请传入本机已核准的绝对程序路径。")
    args.out.mkdir()
    with tempfile.TemporaryDirectory(prefix="r01-") as temporary:
        root = Path(temporary)
        report = probe(root, args.out, args.tex_bin, args.pdf2svg)
    report.update(temporaryRoot=temporary, cleaned=not root.exists())
    data = json.dumps(report, ensure_ascii=False, indent=2)
    (args.out / "report.json").write_text(data + "\n", encoding="utf-8")
    print(data)
