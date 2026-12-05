# chat 模块术语与命名

本文约定 chat 模块里 Chat、Branch、Session 等词的含义，避免把“对话”“分支”“前端控制器”混成一个 session。分支行为见 [分支逻辑](../../src/main/chat/docs/分支逻辑.md)。

## 为什么需要这份约定

项目早期一个 session 就代表一个对话。引入 Chat → Branch 之后，`session` 同时被用来指：

- 对话（Chat）
- 分支（Branch）
- 分支的运行时
- 分支的事件日志
- 前端对话界面控制器

这些概念现在必须分开。代码层统一以 **Chat** 和 **Branch** 为业务词，`session` 只作为分支的内部别名存在。

## 领域词

- **Chat**：对话容器，对话列表中的一项。
- **Branch**：分支，一条独立的事件链，指向某个事件末端。
- **Run**：一次运行，属于某条分支。
- **Event**：已落库的日志事件。
- **Runtime**：某条分支的内存执行体。
- **View**：前端对某条分支的投影。

对应的 id：

```text
chatId
branchId
runId
eventId
```

## 公开 API 规则

对外 API、IPC、preload、共享类型统一使用 `branchId`，不使用 `sessionId` 表示分支。

推荐命名：

```ts
OpenBranchRequest;
OpenBranchResult;
RenameBranchRequest;
DeleteBranchRequest;
StreamSendRequest.branchId;
StreamAbortRequest.branchId;
ChatFeedPayload.branchId;
```

命令使用 `openBranch` / `renameBranch` / `deleteBranch` / `forkBranch` 这类动词。

已经删除的旧名字不要重新引入：

```text
SessionSummary
OpenSessionRequest / OpenSessionResult
RenameSessionRequest / DeleteSessionRequest
ForkSessionRequest / ForkSessionResult
openSession / renameSession / deleteSession / forkSession
Chat_OpenSession / Chat_RenameSession / Chat_DeleteSession / Chat_ForkSession
SessionStore
SessionManager
```

分支摘要统一用 `BranchSummary`，分支运行态快照用 `BranchRunState`。`SessionSummary` 不再存在。

分支日志持久化统一用 `SessionPersistence`（接口）与 `RepositorySessionPersistence`（仓储实现）；`SessionStore` / `SessionManager` 不再存在。

## 前端控制器

`useChat()` 返回的是对话界面控制器，不是领域实体。它的类型叫：

```ts
ChatController;
```

不要再用 `ChatSession`。组件里表示控制器时变量名用 `chat`：

```tsx
const chat = useChat();
const history = useChatHistory(chat);

<ChatMessages chat={chat} />;
```

不要写：

```tsx
const session = useChat();
<ChatMessages session={session} />;
```

`ChatSession` 会让人误以为它是后端的会话对象，实际上它只包含当前分支的视图、切换与发送操作。

## 内部允许的 session 命名

以下名字表示“分支的内部实现”，可以保留；它们不应出现在新的公开 API 里：

```text
SessionRuntime
SessionRuntimePool
SessionPersistence
SessionLogEntry
sessionsMap
activeSessionId
switchSession
loadSession
session_branch
session_event
```

含义约定：

- `SessionRuntime` / `SessionRuntimePool`：按 branchId 管理的分支运行时。
- `SessionPersistence` / `SessionLogEntry`：分支事件日志的持久化入口与记录模型；`RepositorySessionPersistence` 是基于两个仓储的实现。
- `sessionsMap`：前端的分支视图表，key 是 branchId。
- `activeSessionId`：当前分支 id。
- `switchSession` / `loadSession`：切换、加载分支。
- `session_branch` / `session_event`：数据库旧表名，没有做数据迁移。

在这些内部位置看到 `session`，一律按 `branch` 理解。

## 边界

```text
UI / IPC / 共享 API      → branch
chat 模块内部实现        → session 可作为 branch 的别名
数据库旧表名             → session_branch / session_event
```

新增代码时优先使用 `branch`。只有扩展上述内部实现时，才继续使用 `session`，并保持“session = branch”的含义。

## 命名检查清单

新增 chat 相关代码前检查：

- 公开接口里是否出现 `sessionId`？如果表示分支，改成 `branchId`。
- 是否新增了 `ChatSession`？控制器应叫 `ChatController`。
- 是否新增了 `SessionSummary`？分支摘要应叫 `BranchSummary`。
- 组件里的 `session` 是否其实指控制器？改成 `chat`。
- 是否在用 `session` 表示对话？对话应叫 `chat`。
- 是否新增了旧的 session IPC 通道？不要再加。
- 分支相关变量是否带 `branch` 前缀或 `branchId` 后缀？

## 示例

推荐：

```ts
const branchId = chat.activeSessionId;
await window.api.openBranch({ branchId });
await window.api.renameBranch({ branchId, title });
const branch = chat.branches.find(item => item.id === branchId);
```

不推荐：

```ts
const sessionId = chat.activeSessionId;
await window.api.openSession({ sessionId });
const session = chat.branches.find(item => item.id === sessionId);
```

第二种写法不是不能运行，而是会让新代码继续把“分支”和“会话”混在一起。

## 相关文档

- [分支逻辑](../../src/main/chat/docs/分支逻辑.md)
