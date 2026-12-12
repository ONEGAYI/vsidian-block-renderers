# TikZ 中文与数学

## 采样与滤波

两节点使用定位库排列，箭头来自 arrows.meta。下标由数学字体绘制。

```tikz
\usetikzlibrary{positioning,arrows.meta}
\newcommand{\Sample}[1]{x_{#1}}
\begin{tikzpicture}[every node/.style={draw,rounded corners,inner sep=5pt}]
  \node (in) {采样 $\Sample{n}$};
  \node[right=10mm of in] (out) {滤波 $y_n$};
  \draw[teal,thick,-{Stealth}] (in) -- (out);
\end{tikzpicture}
```

## 工作区覆盖

下图默认写着「默认线路」。在当前引擎的导言区保存 `\newcommand{\LabLabel}{用户线路}`，再切到「当前工作区」把同一行改为「项目线路」。恢复用户默认后应重新显示「用户线路」。切换到另一种引擎时，使用的是它自己那一份导言区。

```tikzjax
\providecommand{\LabLabel}{默认线路}
\node[draw,blue,inner sep=6pt] {\LabLabel};
```
