# AGENTS.md

easy-learn（原learn-app） 是一个基于electron的本地学习应用。支持AI对话、资料查看和管理等功能

## 工作原则

- 编码前先想清楚：明确列出前提假设；有不确定点先提问；存在多种解读时全部列明，不擅自选定；需求颗粒度不够时继续追问。
- 只完成用户要求的事，不做额外功能；文档和注释随改动更新。
- 改完代码后自行验证并执行 `pnpm lint`。
- 临时文件，写到 ./temp_script/YYYY-MM-DD/
- 写文档前读 [文档规范](docs/README.md)；改注释前读 [注释规范](docs/references/comments.md)；改 tsx 前读 [UI 规范](docs/references/ui.md)；用 git 写入前读 [git 规范](docs/references/git.md)。

## 文档入口

- 文档规范与归属：[docs/README.md](docs/README.md)
- 跨模块架构：[主进程架构](docs/architecture.md)
- 变更文档：[进行中](docs/changes/) / [归档](docs/changes/archive/)
- 开发说明：[项目、命令与目录](docs/references/development.md)
- 代码规范：[coding.md](docs/references/coding.md)
- 注释与提交：[注释](docs/references/comments.md)、[git](docs/references/git.md)、[UI](docs/references/ui.md)
