# 采样折线与图例

选择系统 LaTeX，保留本页和[采样表](points.csv)在同一目录，旁边是 [data](../data/) 目录。
折线的五个值是 1、3、2、4、1。左上角的橙色图例由[子图](../data/label.tex)引入[色块](../data/key.png)。

```tikz
\documentclass[tikz,border=2pt]{standalone}
\usepackage{pgfplots,graphicx}
\pgfplotsset{compat=1.18}
\begin{document}
\begin{tikzpicture}
  \begin{axis}[x=10mm,y=5mm,xmin=0,ymin=0,ymax=5,grid=major]
    \addplot[teal,very thick,mark=*] table[x=t,y=a,col sep=comma]{points.csv};
  \end{axis}
  \input{../data/label.tex}
\end{tikzpicture}
\end{document}
```

单独打开本页时，先点「允许读取」，核对来源笔记和目标文件。可只允许一次，或允许图例所在目录。
再点「允许执行」，分别确认 XeLaTeX 和 dvisvgm。拒绝时图形位置仍保留源码。
在「权限管理」撤销读权限后，图形应退回源码。

试着把本目录 `points.csv` 的末行从 `4,1` 改成 `8,1`，保存后最后一个采样点应移到横坐标 8。把它改回去时，若还在编辑代码块，先把光标移到代码块外。

打开 `examples` 文件夹，在其根目录的另一篇笔记里写 `![[tikz/external-data.md]]`，折线仍取本页旁边的采样表。也可把 `points.csv` 改为执行机上的绝对路径，例如 `D:/lab/points.csv` 或 `/home/me/lab/points.csv`，指向你自己的副本。超出本页所属范围时，需另行授权。
