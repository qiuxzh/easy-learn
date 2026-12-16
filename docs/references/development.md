# 开发说明

## 项目概述

PDF/EPUB 阅读学习应用，Electron 桌面工具。

## 技术栈

- 框架: electron-vite + React 19 + TypeScript
- 样式: Tailwind CSS + shadcn/ui + Radix UI
- 状态: zustand v5
- 数据库: Drizzle ORM + better-sqlite3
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

```text
src/
├── main/       # 主进程：agent、chat、业务服务、基础设施和 IPC
├── preload/    # 预加载 API
├── renderer/   # React 界面、状态和渲染层工具
└── shared/     # 主进程与渲染层共享的类型、配置和工具
```

## 临时脚本

临时测试脚本放在 `temp_script/YYYY-MM-DD/`。
