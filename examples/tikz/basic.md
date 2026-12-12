# TikZ 基础图形

## 一条绘图指令

无需写环境，下面的圆由一行指令绘制。

```tikz
\draw[blue, thick] (0,0) circle (0.6cm);
```

## 已有绘图环境

保留环境参数，斜线应穿过长方形的两个顶点。

```tikz
\begin{tikzpicture}[x=8mm,y=6mm]
  \draw (0,0) rectangle (2,1);
  \draw[red] (0,0) -- (2,1);
\end{tikzpicture}
```

## 块内导言区

先加载宏包、定义公式，再画带边框的节点。声明只对这个代码块生效。

```tikz
\usepackage{amsmath}
\newcommand{\Energy}{E=mc^2}
\node[draw,rounded corners,inner sep=6pt] {$\Energy$};
```

## 完整文档

这段自带文档类。便携引擎保留源码并提供系统 LaTeX 设置入口，不自动切换引擎。选择系统引擎并授权后应看到一个三角形，片段的导言区不影响它。

```tikz
\documentclass[tikz]{standalone}
\begin{document}
\begin{tikzpicture}
  \draw (0,0) -- (1,0) -- (0.5,1) -- cycle;
\end{tikzpicture}
\end{document}
```

## 定位绘图错误

下面故意把第三行的 `\draw` 写成了 `\draww`。在实时预览中点「定位错误」，光标应落在第三行，而不是引擎日志里自动补齐模板后的行号。删去多余的 `w`，离开代码块后应看到从 A 向右延伸的线段。

```tikz
\def\Label{A}
\node (a) at (0,0) {\Label};
\draww (a) -- (1,0);
```
