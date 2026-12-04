# Markdown 渲染

## mermaid

### 渲染

mermaid 渲染通过 Markdown fenced code block 触发，language 为 `mermaid`：

````md
```mermaid

```
````

### 颜色配置

Mermaid 颜色由三层配置组成，优先级从低到高如下。

1. `theme: 'base'` 配合 `themeVariables`，取值来自 `MermaidBlock.tsx` 的 `MERMAID_PALETTES`。
2. `themeCSS` 用同一套配色按节点顺序循环施加分色，节点数超过槽位数就从第一槽重新开始。
3. 组件外层的 CSS（`styles/mermaid.css`）只处理图表背景、边标签和语义高亮节点。

整套配色写在 `MermaidBlock.tsx` 的 `MERMAID_PALETTES`，亮暗各一套；换图表配色只改这个常量。

为什么配色是写死的色值而不是 CSS 变量：mermaid 内部会对 `themeVariables` 做明暗运算，而它依赖的颜色库只认 hex / `rgb()` / `hsl()`，传 `var()` 或 `color-mix()` 派生的值会直接抛 `Unsupported color format`。节点分色也因此无法由外部 CSS 变量覆盖。代价是主题切换后图表必须重新渲染才会换色，这一步由 `useThemeRevision` 监听根节点主题属性触发。

## svg

### 渲染

SVG 渲染通过 Markdown fenced code block 触发，language 为 `svg`：

````md
```svg
<svg ...>...</svg>
```
````

预览使用原始 SVG 创建 Blob URL，再交给 `<img>` 渲染。预览不会把 SVG 栅格化，也不会把原始 SVG 直接注入 DOM。这样可以保留 SVG 的矢量效果，同时避免 SVG 脚本执行。

源码模式始终保留原始代码，可以复制完整 SVG 源码。预览模式不会提供 SVG 内部文字的选择能力；如果需要选择文字，需要切换源码模式，或后续单独引入经过清洗的内联 SVG 方案。

复制图片时会把 SVG 转成 PNG 后写入剪贴板。SVG 会先进行基础校验，包含脚本、事件属性、`foreignObject` 或外部引用时不会进入预览。

### 安全

基础 SVG 校验：

- 非法 XML 不进入预览
- 非 <svg> 根节点不进入预览
- 禁止 <script>
- 禁止 on\* 事件属性
- 禁止 foreignObject
- 禁止远程或其他外部 href 引用

## markmap

### 渲染

markmap 渲染通过 Markdown fenced code block 触发，language 为 `markmap`，内容按 markmap 的大纲语法解析，标题层级与嵌套列表都能展开：

````md
```markmap
# 根节点
## 一级分支
### 二级分支
```
````

`markmap-lib` 与 `markmap-view` 都按需动态加载，首屏不引入。

### 缩放

- 内联预览只响应 Ctrl/⌘ + 滚轮，普通滚轮留给聊天区滚动；全屏浮层里直接滚轮缩放。
- 滚轮一档约 1.17 倍，按住 Ctrl 不会额外放大步长，快速滑动也只走一级。
- 工具条以「适应」为 100%。浮层入场动画是缩放动画，动画期间的尺寸会让图偏小，所以入场结束后会再适应一次。
- 拖动平移与点击节点折叠由 markmap 自己处理，不接图片预览的缩放引擎。

## 预览与全屏

mermaid、svg 与 markmap 代码块都需要在不离开对话的情况下看清图表细节，因此提供内联预览与全屏查看：

- 内容完整可见，并随可用空间自适应。
- 支持放大、缩小、拖动与回到适应尺寸；内联预览不能拦截页面滚动。
- 全屏查看提供更大的查看区域，并且随时可以退出：关闭键与 Esc；mermaid 与 svg 还能点击空白处退出。
- 切换主题后，内联与全屏的配色保持一致。
- 三种代码块的放大入口与缩放工具条位置一致：右上角进全屏，底部中间是缩放工具条。
