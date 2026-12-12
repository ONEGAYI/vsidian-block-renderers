# 五次采样的幅度

横轴为采样序号，从 0 到 4；纵轴为幅度，从 0 到 5。青色折线穿过
1、3、2、4、1 五个值，最高点应在第 3 号样本处。

```tikz
\usepackage{pgfplots}
\pgfplotsset{compat=1.18}
\begin{tikzpicture}
  \begin{axis}[
      width=7cm,height=4.5cm,xmin=0,xmax=4,ymin=0,ymax=5,
      xtick={0,1,2,3,4},ytick={0,1,2,3,4,5},grid=major]
    \addplot[teal,very thick,mark=*] coordinates {(0,1) (1,3) (2,2) (3,4) (4,1)};
  \end{axis}
\end{tikzpicture}
```
