# 门禁

门禁由 `pnpm lint` 执行：

- [architecture.check.ts](spec/architecture.check.ts)：模块依赖方向与门禁配置漂移。
- [change-naming.check.ts](spec/change-naming.check.ts)：`docs/changes` 与 `docs/changes/archive` 下的变更文档文件名。
- [tailwind-class-rules.js](spec/tailwind-class-rules.js)：Tailwind 颜色只使用语义 token。
