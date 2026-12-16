# 代码规范

- 自行验证：改完代码后执行 `pnpm lint`，确保语法和门禁通过；改完代码需要自行编译检查语法错误。
- 只完成用户的需求，不做额外功能；文档和注释更新可以随改动进行。
- 尽量不使用 `as unknown as` 强制转换类型。
- 如果 ESLint 报错的文件与本次改动无关，相信自己的判断。
- 防止代码冗余：多次修改或尝试产生冗余时，最终删除冗余代码。
- 文件名：只有 React 组件用 PascalCase；shadcn 组件沿用下载后的组件名；其他一律 kebab-case。
- 代码可读性：不要把大量内容写到一行，多个字段的对象适当换行、缩进。
- 如无特殊要求，过于简单的 TS 类型不独立定义。反例：`type Direction = 'left' | 'right'`、`type XXXRequestDto = { requestId: string }`。
- agent-browser 在用户要求后才使用，因为校验耗时较旧。
