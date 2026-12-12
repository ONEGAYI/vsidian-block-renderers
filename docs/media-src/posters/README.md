# README 特性海报源码

本目录存放用于从真实 VS Code + Vsidian 测试宿主截图（`docs/research/r14/*.jpg`）自动合成 `README.md` 特性配图的脚本。此目录与 `docs/media-src/hero/` 一样不打入 `dist/block-renderers.vsix`（由 `package.json` 的 `"files"` 白名单排除）。

## 产物清单

- `docs/images/readme/before-after.png`：以前 / 现在视觉对比与 `mixed.md` 实拍标注。
- `docs/images/readme/scene-wavedrom.png`：WaveDrom 三类电路图（`signal` / `reg` / `assign`）与安全拦截错块隔离 Bento 拼图。
- `docs/images/readme/scene-tikz-engines.png`：TikZ 便携引擎与系统 LaTeX（TeX Live 2025）双列对比画廊。
- `docs/images/readme/scene-workflow.png`：实时预览、精准报错定位与多格式导出三步连环画。

## 重新生成

使用仓库已安装的 Node 24 与 Playwright Chromium 即可重新渲染（1.5× DPR PNG）：

```powershell
node docs/media-src/posters/render.mjs
```
