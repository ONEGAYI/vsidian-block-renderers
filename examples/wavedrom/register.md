# 读懂寄存器位域

字段从最低位开始写。图中从右到左依次是 `DATA[7:0]`、`MODE[14:8]` 和 `EN[15]`。最下一行标出读写权限。

```wavedrom
{
  "reg": [
    { "bits": 8, "name": "DATA", "attr": "R/W", "type": 4 },
    { "bits": 7, "name": "MODE", "attr": "R/W", "type": 5 },
    { "bits": 1, "name": "EN",   "attr": "R",   "type": 3 }
  ],
  "config": { "bits": 16, "hspace": 560 }
}
```

## 分两行显示 32 位

用 JSON5 给字段加注释。低 16 位在下行，高 16 位在上行。把 `lanes` 改为 `1` 可以合回一行。

```wavejson
{
  reg: [
    { bits: 12, name: 'COUNT', type: 4 }, // 计数值
    { bits:  4, name: 'SRC',   type: 5 },
    { bits:  8, name: 'FLAG',  type: 3 },
    { bits:  8, name: 'TAG',   type: 4 },
  ],
  config: { bits: 32, lanes: 2, hspace: 560 },
}
```
