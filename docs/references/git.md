## 注意事项

- 提交前先需要检查要提交的文件清单，避免把本次改动不相关的文件提交
- 提交前先确认暂存的文件是自己更改的，防止误提交不再改动范围内的其他文件
- 提交信息用 `-m` 传，别写临时文件：PowerShell 的 utf8 带 BOM，commitlint 拒

## 提交要求

- 按路径提交：`git commit --only <路径...>`。索引全工作区共享，先 `git add` 再提交会带走别处暂存的文件。
- 提交后 `git show --name-status` 复核清单，不对就 `git reset --soft HEAD~1` 重提。
- 不用 `git add -A` / `git add .`，只列本次改过的路径。
