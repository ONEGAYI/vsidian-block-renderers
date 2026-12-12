import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const r14Dir = resolve(repoRoot, 'docs/research/r14')
const outDir = resolve(repoRoot, 'docs/images/readme')
mkdirSync(outDir, { recursive: true })

function dataUri(name) {
  const buf = readFileSync(resolve(r14Dir, name))
  return 'data:image/jpeg;base64,' + buf.toString('base64')
}

const imgs = {
  mixed: dataUri('mixed.jpg'),
  portable: dataUri('portable.jpg'),
  system: dataUri('system.jpg'),
  wavedrom: dataUri('wavedrom.jpg'),
}

// Strict inner-clipped crop helper: zero bleed from adjacent rows of source screenshot!
function cropBox(srcKey, imgW, imgH, sx, sy, sw, sh, boxW, boxH, extraStyle = '') {
  const scale = Math.min(boxW / sw, boxH / sh)
  const renderW = Math.round(sw * scale)
  const renderH = Math.round(sh * scale)
  return `
    <div style="display:flex;align-items:center;justify-content:center;width:${boxW}px;height:${boxH}px;background:#1f1f1f;overflow:hidden;${extraStyle}">
      <div style="position:relative;width:${renderW}px;height:${renderH}px;overflow:hidden;flex:0 0 auto;">
        <img src="${imgs[srcKey]}" style="position:absolute;left:${(-sx * scale).toFixed(2)}px;top:${(-sy * scale).toFixed(2)}px;width:${(imgW * scale).toFixed(2)}px;height:${(imgH * scale).toFixed(2)}px;max-width:none;">
      </div>
    </div>
  `
}

const commonCss = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: radial-gradient(circle at 38% 30%, #fdfbf7 0%, #f3ebe1 100%);
    color: #2b1d14;
    font-family: "Noto Sans SC", "Microsoft YaHei UI", "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .canvas {
    position: relative;
    padding: 34px 40px 32px;
    background-image: radial-gradient(rgba(142, 122, 105, 0.22) 1px, transparent 1px);
    background-size: 28px 28px;
  }
  .header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 22px;
  }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font: 600 12px/1 "Cascadia Mono", Consolas, monospace;
    letter-spacing: 0.08em;
    color: #b94b1b;
    background: rgba(236, 104, 46, 0.11);
    border: 1px solid rgba(236, 104, 46, 0.26);
    padding: 6px 12px;
    border-radius: 999px;
  }
  .eyebrow::before {
    content: "";
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #ec682e;
  }
  .headline {
    font: 700 28px/1.25 "Noto Serif SC", Georgia, serif;
    color: #2b1d14;
    letter-spacing: -0.01em;
  }
  .sub {
    font-size: 14px;
    color: #7c6858;
  }
  .win {
    background: #1f1f1f;
    border: 1px solid #35302c;
    border-radius: 14px;
    box-shadow: 0 18px 40px rgba(43, 29, 20, 0.14), 0 2px 6px rgba(43, 29, 20, 0.08);
    overflow: hidden;
  }
  .win-bar {
    height: 32px;
    background: #181818;
    border-bottom: 1px solid #2b2b2b;
    padding: 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font: 500 12px "Cascadia Mono", Consolas, monospace;
    color: #a69c92;
  }
  .dots { display: flex; gap: 6px; }
  .dot { width: 9px; height: 9px; border-radius: 50%; }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 500;
    color: #3d2c21;
    background: #fffcf8;
    border: 1px solid #e4d7c8;
    border-radius: 8px;
    padding: 5px 11px;
  }
  .pill i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    display: inline-block;
  }
  .card {
    background: #fffcf8;
    border: 1px solid #e4d7c8;
    border-radius: 14px;
    box-shadow: 0 10px 26px rgba(43, 29, 20, 0.07);
    overflow: hidden;
  }
  .card-foot {
    padding: 12px 16px 13px;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    border-top: 1px solid #efe4d7;
    background: #fffcf8;
  }
  .card-title {
    font-size: 15px;
    font-weight: 700;
    color: #2b1d14;
  }
  .card-desc {
    font-size: 12.5px;
    color: #7c6858;
  }
  .badge-tag {
    font: 600 11px/1 "Cascadia Mono", Consolas, monospace;
    padding: 4px 8px;
    border-radius: 6px;
    background: rgba(236, 104, 46, 0.11);
    color: #b94b1b;
    white-space: nowrap;
  }
`

const posters = [
  {
    name: 'before-after.png',
    width: 1440,
    height: 720,
    html: `
      <style>${commonCss}
        .grid {
          display: grid;
          grid-template-columns: 470px 88px 1fr;
          align-items: stretch;
          gap: 0;
          height: 586px;
        }
        .before-body {
          padding: 16px 20px;
          font: 12.5px/1.55 "Cascadia Mono", Consolas, monospace;
          white-space: pre;
          color: #d6cdc4;
          background: #1e1e1e;
          height: 446px;
          overflow: hidden;
        }
        .fence { color: #8c8279; }
        .kw { color: #7cc4fa; }
        .str { color: #f6b26b; }
        .cm { color: #6f9e73; }
        .pain-strip {
          background: #fffaf3;
          border-top: 1px solid #e4d7c8;
          padding: 14px 18px;
          display: grid;
          gap: 6px;
          font-size: 13px;
          color: #6b5647;
        }
        .pain-item { display: flex; align-items: center; gap: 8px; }
        .pain-x { color: #c93b2b; font-weight: 700; font-family: Consolas, monospace; }
        .arrow-col {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
        }
        .arrow-circle {
          width: 52px;
          height: 52px;
          border-radius: 50%;
          background: #ec682e;
          color: #fffcf8;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 24px;
          font-weight: 700;
          box-shadow: 0 10px 22px rgba(236, 104, 46, 0.32);
        }
        .arrow-label {
          font-size: 12px;
          font-weight: 600;
          color: #b94b1b;
          text-align: center;
          line-height: 1.35;
        }
        .after-wrap {
          display: grid;
          grid-template-columns: 1fr 200px;
          background: #1f1f1f;
          height: 552px;
        }
        .callouts {
          background: #fffcf8;
          border-left: 1px solid #e4d7c8;
          padding: 20px 16px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .callout {
          padding: 10px 11px;
          border-radius: 10px;
          border: 1px solid #ebe0d3;
          background: #faf5ee;
        }
        .callout b {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 13px;
          color: #2b1d14;
          margin-bottom: 4px;
        }
        .callout span {
          font-size: 11.5px;
          color: #7c6858;
          line-height: 1.42;
          display: block;
        }
        .callout-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex: 0 0 auto;
        }
      </style>
      <div class="canvas" style="width:1440px;height:720px">
        <div class="header">
          <div>
            <div class="headline">告别源码墙与截图同步，笔记里的代码直接活过来</div>
          </div>
          <span class="eyebrow">BEFORE &amp; AFTER · 真实 VS CODE 宿主实拍</span>
        </div>
        <div class="grid">
          <div class="card" style="display:flex;flex-direction:column;">
            <div class="win-bar">
              <div class="dots"><span class="dot" style="background:#555"></span><span class="dot" style="background:#555"></span><span class="dot" style="background:#555"></span></div>
              <span>以前 · 普通 Markdown 视图</span>
            </div>
            <div class="before-body">
<span class="fence">\`\`\`wavedrom</span>
{
  <span class="kw">head</span>: { <span class="kw">text</span>: [<span class="str">'tspan'</span>, <span class="str">'TRIGGER'</span>] },
  <span class="kw">signal</span>: [
    { <span class="kw">name</span>: <span class="str">'clk'</span>, <span class="kw">wave</span>: <span class="str">'P.....'</span> },
    { <span class="kw">name</span>: <span class="str">'en'</span>,  <span class="kw">wave</span>: <span class="str">'0.1.0.'</span> }
  ]
}
<span class="fence">\`\`\`</span>

<span class="fence">\`\`\`tikz</span>
<span class="kw">\\definecolor</span>{gate}{RGB}{0,148,87}
<span class="kw">\\fill</span>[gate] (2,0) rectangle (4,0.22);
<span class="kw">\\node</span>[above] at (3,0.22) {采样窗口};
<span class="fence">\`\`\`</span>

<span class="fence">\`\`\`tikz</span>
<span class="cm">% 每次改数据都要重新编译、导出 PNG、手动贴回笔记…</span>
<span class="kw">\\input</span>{trace.tex}
<span class="fence">\`\`\`</span>
            </div>
            <div class="pain-strip">
              <div class="pain-item"><span class="pain-x">×</span> 只见干巴巴的代码块，读笔记全靠脑补波形与图形</div>
              <div class="pain-item"><span class="pain-x">×</span> 切外部工具画图、导出 PNG、再手动维护同名附件</div>
              <div class="pain-item"><span class="pain-x">×</span> 改一行采样数据，全文插图立刻过时</div>
            </div>
          </div>

          <div class="arrow-col">
            <div class="arrow-circle">→</div>
            <div class="arrow-label">离开<br>代码块</div>
          </div>

          <div class="win" style="border-color:#d8c8b6;">
            <div class="win-bar" style="background:#1c1917;border-bottom-color:#2e2925;">
              <div class="dots"><span class="dot" style="background:#ec682e"></span><span class="dot" style="background:#e5b25d"></span><span class="dot" style="background:#62a87c"></span></div>
              <span style="color:#e6dcd1;">现在 · mixed.md（Vsidian 实时预览实拍）</span>
            </div>
            <div class="after-wrap">
              ${cropBox('mixed', 1300, 1320, 396, 100, 720, 1034, 600, 552)}
              <div class="callouts">
                <div class="callout">
                  <b><span class="callout-dot" style="background:#bf237c"></span>WaveDrom 时序波形</b>
                  <span>随包内置即开即用，深浅色主题自动跟随编辑器。</span>
                </div>
                <div class="callout">
                  <b><span class="callout-dot" style="background:#17a05e"></span>TikZ 矢量插图</b>
                  <span>原位出图保留作者指定配色，中文标注清晰无缺字。</span>
                </div>
                <div class="callout">
                  <b><span class="callout-dot" style="background:#7c6cff"></span>与 Mermaid 和平共存</b>
                  <span>按渲染类型独立接入，不接管普通代码或内置图表。</span>
                </div>
                <div class="callout">
                  <b><span class="callout-dot" style="background:#ec682e"></span>跨笔记独立外部依赖</b>
                  <span>主文 A（橙柱）与嵌入 B（蓝柱）各自读取同目录子图。</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `,
  },
  {
    name: 'scene-wavedrom.png',
    width: 1440,
    height: 700,
    html: `
      <style>${commonCss}
        .bento {
          display: grid;
          grid-template-columns: 790px 1fr;
          grid-template-rows: 306px 256px;
          gap: 18px;
        }
        .cell { display: flex; flex-direction: column; }
        .shot-area { flex: 1; background: #1f1f1f; display: flex; align-items: center; justify-content: center; }
        .stack-two { display: flex; flex-direction: column; gap: 10px; background: #1f1f1f; padding: 12px 14px; width: 100%; height: 100%; justify-content: center; }
        .sub-divider { height: 1px; background: #2e2e2e; }
      </style>
      <div class="canvas" style="width:1440px;height:700px">
        <div class="header">
          <div>
            <div class="headline">WaveDrom · 一套宽松数据语法，画齐三类硬件电路图</div>
          </div>
          <span class="eyebrow">SCENE 01 · 实拍自 WAVEDROM 3.11.1</span>
        </div>
        <div class="bento">
          <div class="card cell">
            <div class="stack-two">
              ${cropBox('wavedrom', 1170, 1430, 420, 184, 560, 102, 760, 114)}
              <div class="sub-divider"></div>
              ${cropBox('wavedrom', 1170, 1430, 360, 332, 680, 90, 760, 100)}
            </div>
            <div class="card-foot">
              <div><span class="card-title">时序波形 &amp; 超长横滚</span> <span class="card-desc">· 支持严格 JSON 与 JSON5 注释、单引号和尾逗号，长帧横向滚动不压扁文字</span></div>
              <span class="badge-tag">signal</span>
            </div>
          </div>

          <div class="card cell">
            <div class="shot-area">
              ${cropBox('wavedrom', 1170, 1430, 412, 570, 586, 190, 550, 236)}
            </div>
            <div class="card-foot">
              <div><span class="card-title">寄存器位域图</span> <span class="card-desc">· 16/32 位多行自动对齐</span></div>
              <span class="badge-tag">reg</span>
            </div>
          </div>

          <div class="card cell">
            <div class="shot-area">
              ${cropBox('wavedrom', 1170, 1430, 485, 774, 410, 168, 788, 194)}
            </div>
            <div class="card-foot">
              <div><span class="card-title">逻辑门电路</span> <span class="card-desc">· 声明式布尔赋值自动排布与门、异或门与进位连线（半加器实拍）</span></div>
              <span class="badge-tag">assign</span>
            </div>
          </div>

          <div class="card cell" style="border-color:#e8c5b6;">
            <div class="shot-area">
              ${cropBox('wavedrom', 1170, 1430, 368, 426, 618, 128, 550, 194)}
            </div>
            <div class="card-foot" style="background:#fff7f3;">
              <div><span class="card-title">安全拦截 · 错块隔离</span> <span class="card-desc">· 拒绝脚本表达式，不拖垮邻图</span></div>
              <span class="badge-tag">SAFE</span>
            </div>
          </div>
        </div>
      </div>
    `,
  },
  {
    name: 'scene-tikz-engines.png',
    width: 1440,
    height: 740,
    html: `
      <style>${commonCss}
        .cols {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 22px;
          height: 604px;
        }
        .engine-card {
          display: flex;
          flex-direction: column;
        }
        .engine-head {
          padding: 15px 20px 13px;
          border-bottom: 1px solid #efe4d7;
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: #fffcf8;
        }
        .engine-name { font-size: 18px; font-weight: 700; color: #2b1d14; }
        .engine-tag {
          font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px;
        }
        .tag-portable { background: rgba(26, 86, 219, 0.10); color: #1a56db; }
        .tag-system   { background: rgba(236, 104, 46, 0.12); color: #b94b1b; }
        .gallery {
          flex: 1;
          background: #1f1f1f;
          padding: 14px;
          display: grid;
          gap: 10px;
        }
        .g-top {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .g-bot {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .tile {
          position: relative;
          border-radius: 9px;
          overflow: hidden;
          border: 1px solid #302d2a;
          background: #1f1f1f;
        }
        .tile-cap {
          position: absolute;
          left: 8px;
          bottom: 7px;
          font-size: 11px;
          font-weight: 500;
          color: #f3ebe1;
          background: rgba(24, 21, 19, 0.82);
          padding: 2px 8px;
          border-radius: 5px;
          border: 1px solid rgba(255,255,255,0.1);
        }
        .pills {
          padding: 13px 16px;
          background: #fffcf8;
          border-top: 1px solid #efe4d7;
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
      </style>
      <div class="canvas" style="width:1440px;height:740px">
        <div class="header">
          <div>
            <div class="headline">TikZ 双引擎工作台 · 轻装离线与完整论文工具链任选</div>
          </div>
          <span class="eyebrow">SCENE 02 · 便携 WASM vs 系统 TEX LIVE 2025</span>
        </div>
        <div class="cols">
          <div class="card engine-card">
            <div class="engine-head">
              <div>
                <div class="engine-name">默认 · 便携引擎</div>
                <div class="card-desc">不装系统 LaTeX，单次下载或离线导入 ZIP 即可画科研图</div>
              </div>
              <span class="engine-tag tag-portable">开箱轻装</span>
            </div>
            <div class="gallery" style="grid-template-rows: 170px 258px;">
              <div class="g-top">
                <div class="tile">
                  ${cropBox('portable', 1370, 1550, 725, 424, 210, 72, 316, 170)}
                  <div class="tile-cap">数学公式 · E = mc²</div>
                </div>
                <div class="tile">
                  ${cropBox('portable', 1370, 1550, 680, 532, 290, 68, 316, 170)}
                  <div class="tile-cap">中文标注 &amp; 定位库</div>
                </div>
              </div>
              <div class="g-bot">
                <div class="tile">
                  ${cropBox('portable', 1370, 1550, 685, 742, 290, 216, 316, 258)}
                  <div class="tile-cap">circuitikz 显式红蓝配色</div>
                </div>
                <div class="tile">
                  ${cropBox('portable', 1370, 1550, 636, 996, 388, 232, 316, 258)}
                  <div class="tile-cap">pgfplots 五点折线图</div>
                </div>
              </div>
            </div>
            <div class="pills">
              <span class="pill"><i style="background:#1a56db"></i>免装 TeX Live</span>
              <span class="pill"><i style="background:#17a05e"></i>支持 ZIP 脱机迁移</span>
              <span class="pill"><i style="background:#0d8a8a"></i>一条绘图指令即可成图</span>
            </div>
          </div>

          <div class="card engine-card">
            <div class="engine-head">
              <div>
                <div class="engine-name">进阶 · 系统 LaTeX</div>
                <div class="card-desc">接入本机或远端 TeX Live，直接复用已有论文文档与数据表</div>
              </div>
              <span class="engine-tag tag-system">完整能力</span>
            </div>
            <div class="gallery" style="grid-template-rows: 170px 258px;">
              <div class="g-top">
                <div class="tile">
                  ${cropBox('system', 1340, 1340, 735, 708, 150, 88, 316, 170)}
                  <div class="tile-cap">完整 \\documentclass 文档</div>
                </div>
                <div class="tile">
                  ${cropBox('system', 1340, 1340, 710, 598, 200, 74, 316, 170)}
                  <div class="tile-cap">工作区导言区独立覆盖</div>
                </div>
              </div>
              <div class="g-bot">
                <div class="tile">
                  ${cropBox('mixed', 1300, 1320, 652, 746, 234, 98, 316, 258)}
                  <div class="tile-cap">主文 A · 外部子图橙柱</div>
                </div>
                <div class="tile">
                  ${cropBox('mixed', 1300, 1320, 701, 1016, 234, 98, 316, 258)}
                  <div class="tile-cap">嵌入笔记 B · 同名不同源蓝柱</div>
                </div>
              </div>
            </div>
            <div class="pills">
              <span class="pill"><i style="background:#ec682e"></i>读取 CSV / 子图 / PNG</span>
              <span class="pill"><i style="background:#bf237c"></i>文件保存即热更新</span>
              <span class="pill"><i style="background:#6f5c4d"></i>按来源独立授权</span>
            </div>
          </div>
        </div>
      </div>
    `,
  },
  {
    name: 'scene-workflow.png',
    width: 1440,
    height: 490,
    html: `
      <style>${commonCss}
        .strip {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 20px;
          height: 356px;
        }
        .step { display: flex; flex-direction: column; }
        .step-vis {
          height: 222px;
          background: #1f1f1f;
          position: relative;
          overflow: hidden;
        }
        .step-body {
          flex: 1;
          padding: 15px 18px 16px;
          background: #fffcf8;
          border-top: 1px solid #efe4d7;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .step-kicker {
          font: 600 11px/1 "Cascadia Mono", Consolas, monospace;
          color: #ec682e;
          margin-bottom: 5px;
          letter-spacing: 0.06em;
        }
        .step-h { font-size: 16px; font-weight: 700; color: #2b1d14; margin-bottom: 5px; }
        .step-p { font-size: 13px; color: #705c4d; line-height: 1.5; }
        .float-tag {
          position: absolute;
          right: 10px;
          top: 10px;
          font-size: 11px;
          font-weight: 600;
          color: #fffcf8;
          background: rgba(236, 104, 46, 0.92);
          padding: 3px 9px;
          border-radius: 999px;
        }
      </style>
      <div class="canvas" style="width:1440px;height:490px">
        <div class="header">
          <div>
            <div class="headline">不打断写作的日常细节 · 编辑、排错与随处带走</div>
          </div>
          <span class="eyebrow">SCENE 03 · 真实交互与交付闭环</span>
        </div>
        <div class="strip">
          <div class="card step">
            <div class="step-vis">
              ${cropBox('mixed', 1300, 1320, 412, 886, 756, 252, 440, 222)}
              <span class="float-tag">实时预览 · 嵌入卡片</span>
            </div>
            <div class="step-body">
              <div>
                <div class="step-kicker">01 · LIVE FLOW</div>
                <div class="step-h">移入改源码，离开即出图</div>
                <div class="step-p">悬停提供「编辑源码」与「弹窗查看」；文档嵌入与悬停引用直接呈现来源笔记的图形。</div>
              </div>
            </div>
          </div>

          <div class="card step">
            <div class="step-vis">
              ${cropBox('wavedrom', 1170, 1430, 368, 426, 618, 128, 440, 222)}
              <span class="float-tag">精准定位 · 一键复制日志</span>
            </div>
            <div class="step-body">
              <div>
                <div class="step-kicker">02 · DIAGNOSTICS</div>
                <div class="step-h">出错不丢源码，直跳正文行号</div>
                <div class="step-p">实时预览支持「定位错误」回到真实出错行；无需展开即可「复制日志」，单图失败不牵连邻图。</div>
              </div>
            </div>
          </div>

          <div class="card step">
            <div class="step-vis">
              ${cropBox('system', 1340, 1340, 678, 832, 290, 216, 440, 222)}
              <span class="float-tag">SVG · PNG · PDF · MD</span>
            </div>
            <div class="step-body">
              <div>
                <div class="step-kicker">03 · EXPORT ANYWHERE</div>
                <div class="step-h">复制贴报告，整库一键导出</div>
                <div class="step-p">右键复制图片、SVG 源码或原指令，弹窗另存 SVG/PNG；目录导出通用 Markdown 与 PDF 均自动转换。</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `,
  },
]

const browser = await chromium.launch()
try {
  for (const poster of posters) {
    const page = await browser.newPage({
      viewport: { width: poster.width, height: poster.height },
      deviceScaleFactor: 1.5,
    })
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body>${poster.html}</body></html>`, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    const outPath = resolve(outDir, poster.name)
    await page.screenshot({ path: outPath, type: 'png' })
    await page.close()
    console.log('Wrote', poster.name, (statSync(outPath).size / 1024).toFixed(1), 'KB')
  }
} finally {
  await browser.close()
}
