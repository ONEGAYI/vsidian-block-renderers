# README 英雄动图源码

本目录存放 `README.md` 首屏英雄动图（`docs/images/readme/hero.gif`）的确定性单文件动效源与渲染脚本，不进入 `.vsix` 扩展包（见 `package.json` 的 `files` 白名单）。

- `hero.html`：单文件确定性动效合成（`window.__seek(t)`、弹性曲线、跟随运镜、无缝循环）。浏览器打开并附加 `?play` 可实时预览，`?t=9.2&hud` 可定格检查任意帧。
- `render.mjs`：使用本仓库已安装的 Playwright Chromium 与系统 `ffmpeg` 渲染线性光 180° 快门模糊帧，并两遍调色板编码为高帧率循环 GIF。

## 重新生成

```powershell
node docs/media-src/hero/render.mjs --stills   # 仅输出 9 格关键帧预览图（stills.jpg，生成后可删除）
node docs/media-src/hero/render.mjs            # 重新渲染 docs/images/readme/hero.gif
```
