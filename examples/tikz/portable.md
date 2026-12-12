# TikZ · 离线绘图

第一次打开，点「前往 TikZ 设置」下载运行包，或导入另一台机器导出的 ZIP。回到这页，应看到两个中文节点、数学标注和一条红色箭头。

```TikzJax
\begin{tikzpicture}
  \node[draw] (a) {采样幅度 $A(t)$};
  \node[draw] (b) at (3,0) {信号输出};
  \draw[->,red] (a) -- (b);
\end{tikzpicture}
```
