# RC 低通滤波器

蓝色信号线从左侧输入，经串联电阻 R 到达右侧输出；红色电容 C 从输出节点接地。
电阻与电容由 `circuitikz` 绘制，颜色在源代码里指定。

```tikz
\usepackage{circuitikz}
\begin{tikzpicture}
  \draw[blue, thick] (0,0) to[R=$R$,o-*] (3,0) to[short,-o] (4,0);
  \draw[red, thick] (3,0) to[C=$C$] (3,-2) node[ground]{};
\end{tikzpicture}
```
