# 两次总线传输

时钟 `clk` 的上升沿用箭头标出。`valid` 拉高期间，`data` 总线先传输 `A5`，再传输 `3C`；两段有效数据之外的交叉阴影表示无效数据。

```wavedrom
{
  "signal": [
    { "name": "clk",   "wave": "P......." },
    { "name": "valid", "wave": "0.1...0." },
    { "name": "data",  "wave": "x.3.4.x.", "data": ["A5", "3C"] }
  ]
}
```

在实时预览中，将光标移入代码块，把 `3C` 改成 `FF`。离开代码块后，第二段数据应显示为 `FF`。

## 长波形：横向查看完整一帧

上面是严格 JSON。下面用 JSON5，允许注释、无引号键名、单引号和尾逗号。横向滚动，从 `Start` 读到最右侧的 `Stop`；打开图表弹窗可看全帧。换成深色主题，背景和时钟会变化，标题 `UART` 保持橙色。

```wavejson
{
  // 空闲两个周期，然后依次发送起始位、数据和停止位。
  head: { text: ['tspan', { fill: '#e66619' }, 'UART'] },
  signal: [
    { name: 'clk', wave: 'P...............' },
    { name: 'tx',  wave: 'x.3.4.......5.x.', data: ['Start', 'Data', 'Stop'] },
  ],
  config: { hscale: 4 },
}
```

## 反例：不能用表达式生成波形

这一块应保留源码并提示语法错误，不影响前两张图。把 `'01'.repeat(4)` 改为 `'01010101'` 即可出图。

```wavedrom
{ signal: [{ name: 'clk', wave: '01'.repeat(4) }] }
```
