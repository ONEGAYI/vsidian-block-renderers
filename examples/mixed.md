# 一次触发，两路采样

把使能信号拉高两个周期。只在时钟上升沿采样，能读到几个值？

```wavedrom
{
  head: { text: ['tspan', { fill: '#bf237c' }, 'TRIGGER'] },
  signal: [
    { name: 'clk', wave: 'P.....' },
    { name: 'en', wave: '0.1.0.' },
  ]
}
```

```tikz
\definecolor{gate}{RGB}{0,148,87}
\fill[gate] (2,0) rectangle (4,0.22);
\draw[->] (0,0) -- (6,0);
\foreach \t in {0,...,5} \draw (\t,0) -- (\t,-0.1) node[below] {\t};
\node[above] at (3,0.22) {采样窗口};
```

绿色区间左闭右开，取第 2、3 两个时刻。

```mermaid
flowchart LR
  C[时钟上升沿] --> E[检查使能] -->|高电平| S[同步采样 A 和 B]
  style E fill:#6343ba,color:#fff
```

系统 LaTeX 从两份笔记各自的目录读取同名子图：A 的橙柱上升，B 的蓝柱下降。导出 PDF 时若只允许主文执行程序，嵌入的通道 B 会保留源码。

```tikz
\input{trace.tex}
```

![[data/channel-b.md]]
