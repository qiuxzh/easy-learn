# 样式与组件规范

- className 由 eslint-plugin-better-tailwindcss 约束：颜色只取 index.css 的语义 token，`bg-[#bada55]`、`text-white`、`bg-red-500` 都不合法。
- 优先复用现有组件，如 Button、Input，而不是使用 button、input 原生组件；有现成组件就不要自己造轮子，没有需要的组件时优先考虑下载。
- 改动任何 tsx 前先读本文。本文没写到的地方，找最近似的已有页面抄，不要就地立新值。
- pnpm 下载包时不需要指定 store 位置，直接使用 `pnpm add`。
- zustand 的 store 里使用 immer，防止多层嵌套。
- 控件高度只用四档：`h-8`（默认）、`h-7`（紧凑）、`h-6`（行内最小）、`h-9`（大控件）；载体（页头、标签栏、状态栏）用 `h-9` / `h-10`，不写其它高度值。
- 确实需要新的外观时，在组件里加一档并集中定义，不要在调用处覆盖。
- renderer 内不使用 `../` 导入，尽可能使用 `@/...`。
