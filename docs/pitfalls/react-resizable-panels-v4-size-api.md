# react-resizable-panels v4: 数值类型 size 属性被视为像素

## 问题

ResizablePanel 宽度低于预期，分隔条只能单向拖拽（chat 变窄但不能变宽）。

## 根因

`react-resizable-panels` 从 v3 升级到 v4 后，数值 size 的语义从百分比改成像素：

| 写法               | v3 含义 | v4 含义 |
| ------------------ | ------- | ------- |
| `defaultSize={60}` | 60%     | 60px    |
| `minSize={20}`     | 20%     | 20px    |

v4 中数值类型统一视为像素值，百分比必须用字符串明确指定：

```tsx
// v3：数值 = 百分比
<Panel defaultSize={60} minSize={20} />

// v4：数值 = 像素，字符串 = 百分比
<Panel defaultSize="60%" minSize="20%" />
```

受影响属性：`defaultSize`、`minSize`、`maxSize`。

## 修复

使用 shadcn/ui 的 `ResizablePanelGroup`、`ResizablePanel`、`ResizableHandle` 封装，不直接使用底层 API。封装内为面板保留 `minWidth: 0; minHeight: 0`，确保 flex 子项可以正常收缩；需要百分比时继续使用字符串。
