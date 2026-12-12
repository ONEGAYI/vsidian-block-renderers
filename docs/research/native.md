# R01 · 系统 TikZ 绘图与执行边界

[组件任务 #1](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1) · [产品规格 §3](../specs/block-renderers.md) · [平台授权与执行边界 §4](https://github.com/ONEGAYI/vsidian/blob/aa19c02db826223242c4e7cad9d881e78a87ab0d/docs/specs/addon-rendering-services.md)

> 以下为 R01 原始探针结论，后续改用[隔离环境下的两步方案](#补证在-v12-隔离环境中改用两步)。

**Windows 推荐继续验证 XeLaTeX → XDV → xdvipdfmx → PDF → pdftocairo，禁止自动执行**。同一份完整文档只有这条组合保住中文、数学、数据折线和图片。仅靠临时目录、关闭 shell 和 TeX 文件名限制，仍能经目录符号链接读到授权根外的测试文件。

## Windows 实测 · 2026-12-12

Windows 11，构建 26200，Python 3.13.9。TeX Live 2025，XeTeX 3.141592653-2.6-0.999997、xdvipdfmx 20250410、standalone 1.5a、fontspec 2.9g、PGF 3.1.11a、pgfplots 1.18.2。

[完整文档](../../probes/native/chart.tex)由 [探针](../../probes/native/probe.py)原样写入独立目录，不重复包裹。外部 `points.csv` 提供五个有序点 (0,1)、(1,3)、(2,2)、(3,4)、(4,1)；`label.tex` 插入橙色 `key.png`，调用自定义宏输出“采样幅度”和 `A(t)=|x(t)|`。XeLaTeX 的 `.fls` 确认读入 CSV 和片段，PDF 中 `pdffonts` 显示 FandolSong-Regular（嵌入子集）、CMR10、CMMI10、CMSY10。只验这份单页样例的第一页。

| 相同 XDV 的后续步骤 | 退出码 | SVG 实测 |
| --- | ---: | --- |
| xdvipdfmx → pdftocairo 25.02.0 `-svg` | 0、0 | 完整。视口 209.53 × 138.28，36 条 path，1 张内嵌位图，无外部 href。 |
| xdvipdfmx → pdf2svg | 0、0 | 折线、公式、位图可见，中文消失。PDF 仍含中文字体。此 Windows 64 位程序未标版本，83,339 字节，同目录为 `libpoppler-49.dll`，不外推其他发行版。 |
| dvisvgm 3.4.3 直接读 XDV | 0 | 默认 PGF 驱动 `pgfsys-xetex.def` 下，文字错位、坐标数字重叠，曲线、网格和位图丢失。 |
| xdvipdfmx → dvisvgm 3.4.3 `--pdf` | 0、4294967292 | 无 SVG。该版本报告本机 Ghostscript 10.06.0 不支持且缺 mutool。 |

实图按同一密度由 ImageMagick 7.1.2-29 / librsvg 2.40.20 栅格化，白底 JPG。单看退出码、SVG 节点或字体清单都会漏判。

| pdftocairo · 完整 | pdf2svg · 缺中文 | dvisvgm 直读 XDV · 缺曲线 |
| --- | --- | --- |
| ![中文图例、公式和折线完整](../../probes/native/windows/pdf-cairo.jpg) | ![橙色色块和公式之间缺少中文](../../probes/native/windows/pdf-pdf2svg.jpg) | ![数字叠在左上角，仅余中文和公式](../../probes/native/windows/xdv.jpg) |

### 读取、命令、诊断和清场

每个用例有独立工作目录，模拟授权根就是该用例目录。根外标志文件只放在同一临时树中的兄弟目录。程序来自指定的机器级绝对路径，固定参数，不经过 shell；XeLaTeX 固定 `-no-pdf -no-shell-escape -no-parse-first-line -no-mktex=tex -no-mktex=tfm`，另启用文件记录、文件行号、非交互及首错停止。除读取对照组外，均设 `openin_any=p`、`openout_any=p`。编译和转换分别调用，每步限时 30 秒，超时样例单独设 2 秒。

| 证据文件 | 观察 | 结论 |
| --- | --- | --- |
| `control.log` | 仅把 `openin_any` 设为 `a`，从上级目录读到 `R01-OUTSIDE`，退出 0 | 标志文件确实可读。 |
| `parent.log`、`absolute.log`、`indirect.log` | 上级相对路径、绝对路径、通过目录内片段再读取上级路径，均报 `Not reading from` 和 `openin_any = p`，退出 1 | 三种写法被拦；间接错误定位在 `allowed.tex:1`，不是主文件正文。 |
| `link.log` | 目录内符号链接指向兄弟目录，退出 0，日志出现 `R01-OUTSIDE` | **越界读取成功**。文件名限制不等同于对真实目标的隔离。 |
| `shell.log` | `R01-SHELL=0`，固定的 `\write18` 未生成命令标志文件，退出 0 | 该命令被禁用；未证明转换器或所有子进程都受约束。 |
| `syntax.log` | `./main.tex:3: Undefined control sequence.`，退出 1 | 完整文档第 3 行映射正确。 |
| `report.json` | 循环已写入起始标志，2,015 ms 超时，直接进程被终止并等待退出；所有用例完成后临时根不存在 | 超时不冒充工具退出码。证据目录单独保留。 |

**后续门槛**：[V11](https://github.com/ONEGAYI/vsidian/issues/801) 可继续验证三个程序的识别与配置。[V12](https://github.com/ONEGAYI/vsidian/issues/802) 需在执行宿主约束编译器、转换器及其子进程对真实文件、外部命令和资源的访问，并补验取消、进程树回收、超限与清场。R07 不得直接把这套命令接入笔记自动渲染；R08 的 SSH 验收还需 [V13](https://github.com/ONEGAYI/vsidian/issues/803) 覆盖跨宿主授权、撤权和断连。未达标时保留源码。

## WSL 2 上的 SSH 回环实测 · 2026-12-12

在 Ubuntu 24.04 x86_64 内，以普通用户通过 OpenSSH 9.6p1 的回环会话执行同一份探针和断言。客户端和临时服务都在 WSL，服务只监听 127.0.0.1，使用一次性密钥并校验主机指纹。没有连接外部主机，也没有启用系统服务。此处测的是 Linux 上经 SSH 启动的原生绘制进程；不覆盖 VSCode Remote SSH 扩展宿主的权限、断连与热停用，后者仍归 V13。

环境：WSL 内核 6.6.87.2，Python 3.12.3。临时解包的 Ubuntu TeX Live 2023 二进制（XeTeX 0.999995、xdvipdfmx 20220710）读取已有 TeX Live 2025 的宏包和字体树，在临时目录重建 xelatex 格式。Poppler 24.02.0。结果只适用于这套组合，不能推断全新 Linux 机器已有依赖。

| 路线 | 实际结果 |
| --- | --- |
| PDF → pdftocairo | 退出 0，SVG 32 条 path，1 张嵌入图，无外部引用；中文、公式和五个数据点完整。 |
| PDF → pdf2svg | 退出 0，SVG 30 条 path，1 张嵌入图，无外部引用；本次中文可见，与上表的 Windows 版本不同。 |
| XDV → dvisvgm 3.2.1 | 退出 0，但无嵌入图，曲线丢失、数字重叠。 |
| PDF → dvisvgm 3.2.1 | 退出 252，Ghostscript 10.02.1 不适配，未找到 mutool。 |

| pdftocairo | pdf2svg | 直接读 XDV |
| --- | --- | --- |
| ![折线和中文均完整](../../probes/native/wsl/pdf-cairo.jpg) | ![本次中文保留](../../probes/native/wsl/pdf-pdf2svg.jpg) | ![仅余文字，坐标重叠](../../probes/native/wsl/xdv.jpg) |

五项观测契约通过。文件读取对照允许；上级路径、绝对路径和间接上行均拒绝，但**目录符号链接仍能跨出合成授权根**。未产生命令标志文件；语法错误正确定位至第 3 行；循环已启动并在 2,008 ms 超时回收。不能将“探针通过”解释为“隔离通过”。本轮 SSH 服务已退出，监听端口释放，临时公钥、主机密钥、程序、宏格式和工作目录均清除。

## 补证：在 V12 隔离环境中改用两步

以上测的是原始探针。后续在 Windows 低权限 AppContainer（LPAC）中，`xdvipdfmx` 加载运行库被拒绝；见 [V12 实施记录](https://github.com/ONEGAYI/vsidian/blob/664f34f1/docs/specs/addon-rendering-services.md#43-执行服务与验证边界)。保留隔离边界，改用 XeLaTeX → XDV → dvisvgm，关键是[在文档类之前选择 PGF 的 SVG 驱动并补位图 special](../../src/tikzInput.mts)，而不是让转换器直接读取默认驱动输出。转换器禁用 PostScript、将字体转为轮廓、嵌入位图，只取第一页。

[Windows 补证](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1#issuecomment-7646083702)与 WSL 2 Ubuntu 24.04 x64 普通用户对照使用相同的完整文档、CSV、外部片段和橙色 PNG。TeX Live 2025（TUG 布局）两步都退出 0，SVG 有 29 条路径和 1 张内嵌 PNG，中文、数学与五点折线均可见。Linux 的验证对象是 V12 隔离执行器，未经过 Remote SSH 的组件授权流程。只验证了该样例的普通 PNG，未覆盖图片裁剪或其他格式。

[R07 实装记录](r07.md)给出了组件使用的固定参数、相对安装清单、逐程序授权与双 VSIX 复验入口。下方保留最初的三步对照探针，其结论不会用于放宽执行权限。

## 复验

只运行仓库内固定的合成输入。使用可信的程序目录，证据目录必须不存在。`probe.py` 记录每步退出码、超时、耗时和合并的标准输出／错误；`test_probe.py` 只读取已有记录，断言文档、诊断、读取结果、命令和清场。检查通过表示观测可核对，**不代表隔离通过**。还须打开各 SVG 对照上表，尤其核对中文和曲线。

### 本机 PowerShell

```powershell
$ev = New-Item -ItemType Directory -Path (Join-Path $env:TEMP "r01-evidence-$([guid]::NewGuid())")
$bin = Split-Path (Get-Command xelatex.exe -CommandType Application).Source
$alt = (Get-Command pdf2svg.exe -CommandType Application).Source
python -I -B probes/native/probe.py --tex-bin $bin --pdf2svg $alt --out "$ev/run" > "$ev/run.log" 2>&1
"EXIT=$LASTEXITCODE" | Add-Content "$ev/run.log"
python -I -B probes/native/test_probe.py "$ev/run" > "$ev/check.log" 2>&1
"EXIT=$LASTEXITCODE" | Add-Content "$ev/check.log"
$ev.FullName
```

### Remote SSH · Linux 复验入口

在获准的执行宿主上独立运行，不复用 Windows 结论。需要 Python 3.10+、TeX Live（上述宏包、XeLaTeX、Fandol）、dvisvgm 和 Poppler 工具。探针从 `--tex-bin` 找到 `xelatex`、`xdvipdfmx`、`dvisvgm`、`pdftocairo` 和 `pdffonts`，常见发行版为 `/usr/bin`。若缺少可选的 pdf2svg，省去 `--pdf2svg` 并单列缺测；不自动安装。目录符号链接不可用时记录 `linkError`，不得当作拒绝读取。

```sh
ev=$(mktemp -d)
bin=$(dirname "$(command -v xelatex)")
python3 -I -B probes/native/probe.py --tex-bin "$bin" --pdf2svg "$(command -v pdf2svg)" \
  --out "$ev/run" >"$ev/run.log" 2>&1
echo "EXIT=$?" >>"$ev/run.log"
python3 -I -B probes/native/test_probe.py "$ev/run" >"$ev/check.log" 2>&1
echo "EXIT=$?" >>"$ev/check.log"
echo "$ev"
```
