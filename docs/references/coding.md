## 代码规范

- 自行验证：改完代码后执行 `pnpm lint`，确保语法和门禁通过；改完代码需要自行编译检查语法错误。
- 只完成用户的需求，不做额外功能；文档和注释更新可以随改动进行。
- 防止代码冗余：多次修改或尝试产生冗余时，最终删除冗余代码。

## 风格

- 代码可读性：不要把大量内容写到一行，多个字段的对象适当换行、缩进。
- 尽量不使用 `as unknown as` 强制转换类型。
- 文件名：只有 React 组件用 PascalCase；其他一律 kebab-case。
- 如无特殊要求，过于简单的 TS 类型不独立定义。反例：`type Direction = 'left' | 'right'`、`type XXXRequestDto = { requestId: string }`。
- ipc接口类型，xxxReq 和 xxxRes,如果只有1~2个字段，不应该新建类型，直接使用字段作为参数。反例：

```
  export interface GetQuestionRequest {
    id: string;
  }
```

- ipc的XXXReq和XXXRes的位置在 `src/shared/api` 中
