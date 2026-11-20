## 项目概述

PDF/EPUB 阅读学习应用，Electron 桌面工具

## 技术栈

- 框架: electron-vite + React 19 + TypeScript
- 样式: Tailwind CSS + shadcn/ui + Radix UI
- 状态: zustand v5
- 数据库: Drizzle ORM + better-sqlite3
- 文档解析: EPUB（JSZip + @xmldom/xmldom）、PDF（@hyzyla/pdfium + pdf-lib）
- 代码规范: ESLint 9 + Prettier
- 测试: vitest
- 自定义协议: app://

## 开发命令

```bash
pnpm dev      # 开发
pnpm build    # 编译
pnpm lint     # 检查（每次写完代码后必须执行，确保语法正确）
pnpm lint:fix # 修复
pnpm format   # 格式化
```

## 项目结构

```
src/
├── main/               # Electron 主进程
│   ├── agent/          # 自研 Agent 内核
│   │   ├── core/       #   Agent 循环、抽象类型、流式事件
│   │   ├── model/      #   模型运行时（模型配置解析、api 协议适配）
│   │   └── common-agent/  # 通用 Agent 实现（工具、提示词、压缩策略）
│   ├── chat/           # 会话服务与工具（tools/）
│   ├── service/        # 主进程服务
│   │   ├── content/    #   文档解析与切分（epub/、pdf/、chunking/）
│   │   ├── etl/        #   数据处理流程（ocr/、embedding/）
│   │   ├── library/    #   资料库（导入、预览、检索、删除）
│   │   └── task/       #   后台任务
│   ├── retrieval/      # BM25 检索（分词、检索器）
│   ├── contracts/      # 服务间接口类型
│   ├── infra/          # Drizzle 数据库、仓储、路径、日志
│   │   ├── db/         #   连接与表结构（schema/）
│   │   └── repo/       #   数据访问层
│   ├── ipc/            # IPC 通道注册
│   └── app-protocol.ts # app:// 协议注册
├── preload/            # 预加载，暴露 API 给渲染进程
├── renderer/           # React 渲染进程
│   ├── index.html
│   └── src/
│       ├── components/ # 组件：ui/ 为 shadcn 组件，chat/ layout/ reader/ 为业务组件
│       ├── pages/      # 页面（Home、Library、Chat、Flashcard、Preview、Settings）
│       ├── stores/     # zustand 状态管理
│       ├── hooks/      # 自定义 hooks
│       ├── utils/      # 渲染层工具
│       └── lib/        # 通用工具（cn 等）
└── shared/             # 主进程与渲染进程共享的代码
    ├── types/          # 共享类型定义
    ├── config/         # 配置 schema 与默认值
    ├── utils/          # 共享工具
    └── ipc-channels.ts # IPC 通道常量
```

- temp_script，里面可以放置临时的脚本，用于临时测试。具体位置 temp_script/YYYY-MM-DD/

## 文档

如有任何对文档的写入，务必参考：[文档编写说明](docs/references/documents.md)
在新增和修改任意代码注释前，严格遵守[注释规范](docs/references/comments.md)的纪律
使用git进行写操作前（包括commit、push等），参考[git规范](docs/references/git.md)
在改动任何 tsx 文件前，阅读[UI规范](docs/references/ui.md)

# 工作思维准则

## 编码前先思考

- 明确列出所有前提假设。存在不确定点时，先提问再动手开发。
- 若需求存在多种解读方向，全部列明，不得自行悄悄选定一种方案。
- 若有更简洁的实现思路，主动说明；必要时合理提出异议。
- 遇到模糊不清的内容立刻停止，点明存疑之处并发起询问。
- 如果你觉得任务颗粒度不够，请向我追问，直到你有足够把握理解我的需求，防止开发过程中擅作主张

## 规范

- **自行验证**,改完代码需要自行编译查看是否有语法错误。执行 pnpm lint
- 只需要完成用户的需求，**禁止做用户没有要求的事情**（除了文档和注释更新）。
- 尽量不使用 as unknown as 强制转换类型
- 如果eslint报错，但是报错的文件和你的改动无关，相信你的判断
- 防止代码冗余：如果为了实现某个功能多次修改代码/多次尝试，一定会产生冗余代码，最终需要删除冗余代码。
- 文件名规范：只有 React 组件用 PascalCase，shadcn组件遵循下载后的组件名，其他一律 kebab-case
- 代码可读性：不允许把大量内容写到一行，例如有多个字段的对象。适当的换行、缩进，提高代码可读性
- agent-browser在用户要求后才用，因为校验耗时较旧
- 如无特殊要求，过于简单的ts类型不应该独立出来定义类型。反例：`type Direction = 'left' | 'right'` ，type XXXRequestDto = ｛requestId:string｝

### 前端

- pnpm 下载包时不需要指定store位置，直接使用 `pnpm add` 就可以
- zustand的store里面使用immer，防止出现代码多层嵌套
- **组件复用**：有现成组件，就不要自己造轮子。如果没有需要的组件，优先考虑下载，而不是自己实现
- **尺寸走四档约定**：控件高度只用 `h-8`（默认）、`h-7`（紧凑）、`h-6`（行内最小）、`h-9`（大控件）；载体（页头、标签栏、状态栏）用 `h-9` / `h-10`。不写其它高度值。
- **新增外观改原语**：确实需要新的外观时，在组件里加一档并集中定义，不要在调用处覆盖。
- 在renderer里面严禁使用../导入，尽可能用@/...导入组件
