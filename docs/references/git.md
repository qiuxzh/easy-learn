## 注意事项

- 提交前先需要检查要提交的文件清单，避免把本次改动不相关的文件提交
- 提交前先确认暂存的文件是自己更改的，防止误提交不再改动范围内的其他文件
- 提交信息用 `-m` 传，别写临时文件：PowerShell 的 utf8 带 BOM，commitlint 拒

## 提交要求

- 按路径提交：`git commit --only <路径...>`。索引全工作区共享，先 `git add` 再提交会带走别处暂存的文件。
- 提交后 `git show --name-status` 复核清单，不对就 `git reset --soft HEAD~1` 重提。
- 不用 `git add -A` / `git add .`，只列本次改过的路径。

## Worktree

- 创建：`git worktree add .agents/worktrees/<名称> -b <分支>`；临时验证可用 `git worktree add --detach .agents/worktrees/<名称> HEAD`。
- 每个 worktree 单独执行 `pnpm install`，不要复制主仓库的 `node_modules`、Electron 或 `better_sqlite3.node`。`postinstall` 会按 Electron ABI 重建 `better-sqlite3`；本机需预先安装 Python 和 Visual Studio 的“使用 C++ 的桌面开发”工作负载。
- 手动重建原生模块用 `pnpm run rebuild`；`pnpm rebuild` 是 pnpm 内置命令，不会执行项目的 rebuild 脚本。
- 启动 Electron 前清掉 `ELECTRON_RUN_AS_NODE`，否则会以 Node 模式运行；多个实例使用不同调试端口。
