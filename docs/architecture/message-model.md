# 消息模型与存储选型

## 结论

learn-app 不需要在 DSH、pi、Cherry Studio 之间整体选一个。三家解决的是不同层的问题：

| 层   | 要解决的问题                         | 最值得借                                                             |
| ---- | ------------------------------------ | -------------------------------------------------------------------- |
| 存储 | 会话怎么落库，能不能分支、回放、压缩 | learn-app 的记录树（entry + parent / tip）+ Cherry 的 `activeNodeId` |
| 协议 | 内核里有几种消息，谁负责投影给模型   | pi 的自定义 role + 单一 `convertToLlm`                               |
| 视图 | 渲染层怎么拿消息，上下文怎么隐藏     | Cherry 的 parts + 投影期提醒                                         |

推荐 **H1-lite：记录树 + 四类消息 + 派生视图**。

一句话概括：**存储层保留 entry（记录），协议层只认消息，视图层只认渲染项；三者用两个投影函数隔开，任何一层都不把下一层的类型当自己的类型用。**

这样 entry 不再“奇怪”：它只是存储层的记录信封，和消息协议无关。

---

## 三家分别在做什么

### DSH：事件日志 + 类型化消息

DSH 的会话是一份 append-only 的事件日志，消息是日志里的一类事件。消息本身有五类 role：`system`、`developer`、`user`、`assistant`、`tool`，每条消息必带 `id` 和 `source`。`source` 回答“谁产生的”，`ContextForm` 回答“这是哪类上下文”（instructions / catalog / snapshot / notice / relay / recall）。

上下文不是单独的消息类型，而是 **user 消息 + 特定的 source**。模型请求前，`convertToLlm` 把内部消息投影成 provider 认识的 role；上下文可以保持 user，也可以在这里改写。

DSH 还多一层 `surface`：日志之上维护一份“模型可见的有序视图”，消息事件可以带 `surfaceOp: replace`，追加一条替换记录遮住旧范围。压缩、系统提示改写、快照覆盖都走这套机制。代价是每个事件要带替换元数据，校验和双投影都很重。

### pi：自定义 role + 单一投影

pi 的 `AgentMessage = provider Message | CustomAgentMessages`，应用通过声明合并往 `CustomAgentMessages` 里加自己的 role。内置了 `custom`、`bashExecution`、`branchSummary`、`compactionSummary` 四种。

它只有两个关键约定：

- `convertToLlm` 是唯一投影点，自定义消息在这里变成 user/assistant/toolResult，或者被过滤掉。
- `display` 控制 UI 是否显示，和“是否进模型”是两件事。

pi 的会话日志里，`custom` 只存状态，`custom_message` 进上下文并带 `display` / `details`。这个区分很重要：**不是所有自定义记录都应该变成消息。**

它的 entry 种类也值得对照：消息、模型变更、思考级别变更、压缩、分支摘要、扩展状态、扩展消息、书签、会话信息。learn-app 现在的 entry 只覆盖了其中三种，缺的并不是“更多消息类型”，而是“状态记录”和“上下文消息”的区分。

### Cherry Studio：状态表 + 树

Cherry 没有 entry，也没有信封。聊天消息就是 `message` 表里的一行：`parentId` 组成树，`topic.activeNodeId` 指向当前叶子，`data.parts` 是 AI SDK 的 `UIMessagePart`。重新生成 = 插一个兄弟节点 + 移动指针；编辑后重发同理。读历史 = 从当前叶子沿 `parentId` 走到根。

Agent 会话是另一张平表 `agent_session_message`，没有分支，模型历史靠 runtime 的 resume token，数据库只是转录。

它没有“上下文消息”这个概念：系统提示是请求参数 `instructions`；文件、知识库是 parts 或请求期检索；唯一像 system-reminder 的东西是 steer，持久化原文，投影时复制一份包上 `<system-reminder>`，并转义用户伪造的标签。`data-*` 这类 part 按 AI SDK 的转换规则不会进入模型消息，天然是 UI-only。

---

## 消息类型怎么定

### 三家的 role 形状

|               | DSH                                          | pi                               | Cherry                                     |
| ------------- | -------------------------------------------- | -------------------------------- | ------------------------------------------ |
| 消息 role     | system / developer / user / assistant / tool | user / assistant / toolResult    | user / assistant / system / root（虚拟根） |
| 应用自定义    | 无独立 role，用 user + source                | `custom` 等声明合并 role         | 无，靠 parts                               |
| 身份          | 每条消息有 `id`                              | 消息有 `timestamp`，无统一 id    | 行有 `id`                                  |
| 来源          | 必填 `source`                                | 无                               | 无                                         |
| UI 与模型分离 | 靠 source / form                             | `display` + `excludeFromContext` | `data-*` part 天然不进模型                 |

`root` 是 Cherry 为了“重发第一条消息也是普通兄弟”引入的虚拟根，不是真实消息；`system` 是它内部的消息种类，也不是 provider role。这两类都不应该进入 learn-app 的协议。

### 推荐：四类消息

```ts
type AgentMessage = UserMessage | AssistantMessage | ToolResultMessage | ContextMessage;

interface MessageBase {
  id: string;
  timestamp: number;
  source: MessageSource;
}

type MessageSource =
  | { kind: 'user' }
  | { kind: 'model'; provider: string; model: string }
  | { kind: 'tool'; toolName: string; callId: string }
  | { kind: 'context'; producer: string; form: ContextForm };

type ContextForm = 'instructions' | 'catalog' | 'snapshot' | 'notice' | 'relay' | 'recall';
```

`ContextMessage` 的正文是文本，`source.form` 标明种类，payload 里可选带 `summary`。它和 user 消息的区别不是“谁说的”，而是“这条内容要不要按上下文规则处理”：快照要按 producer 去重，一次性通知只出现一次，压缩摘要要包 `<summary>`。

不放进协议的：

- `system`：系统提示是请求参数，不是消息。DSH 把它做成消息是为了支持 surface 改写；learn-app 不需要为此付日志成本。
- `developer`：DSH 用它表达工具增删，learn-app 的工具集在一次 run 内固定，没有这个需求。
- `root`：树根是存储层的哨兵，不是消息。
- 视图层的 `status`：中断、错误这类操作提示是视图项，不是模型消息。`ContextForm` 里的 `notice` 是另一回事，它是给模型看的一次性上下文，走 `context` role。

### 为什么不是 user + source

DSH 的做法（上下文挂在 user 上）少一个 role，但把“用户说的话”和“系统注入的内容”混在了同一个类型里。只要出现“UI 要区分这两者”“压缩要特殊处理摘要”“快照要按 producer 去重”中的任意一个，就会到处写 `source.kind === ...` 的判断。

独立 `context` role 让类型系统直接回答“这是不是人类输入”。代价是投影函数多一个分支，这个代价是值得的。

### 视图项

`ViewMessage` 只保留 UI 需要的字段：

- `message`：`id`、`role`、`parts`、`status`、`createdAt`。parts 是渲染层的唯一内容表示，文本、思考、工具、图片都在这里。
- `status`：`level`（info / warning / error）、`text`、`createdAt`。中断、重试、压缩完成这类提示走这里。

视图项不参与模型投影，模型消息也不直接进 UI。两边都从记录派生，避免再次出现“同一条消息两套结构”。

---

## 存储怎么定

### 三种范式

|              | 事件日志（DSH）      | 记录日志（pi）          | 状态表（Cherry）          |
| ------------ | -------------------- | ----------------------- | ------------------------- |
| 一行是什么   | 事件                 | entry，可能是状态或消息 | 消息本身                  |
| 消息身份     | 日志事件 id          | entry id                | 行 id                     |
| 分支         | 事件图 / surface     | entry 树                | `parentId` + activeNodeId |
| 压缩         | 替换事件             | compaction entry        | session 字段或 runtime    |
| 历史是否可改 | 追加替换，不改旧行   | 追加，不改旧行          | 改行 / 换指针             |
| UI 读什么    | 投影后的视图         | entry 投影              | 行 + parts                |
| 适合         | 审计、回放、复杂替换 | Agent 会话              | 聊天客户端                |

### learn-app 现在其实已经是“记录树”

`src/main/agent/common-agent/session-manager.ts` 里，entry 有 `parentEntryId`，session 有 `tipEntryId`，`walkUp` 从 tip 回溯到根，`buildContextEntries` 用最新 compaction 的 `firstKeptEntryId` 截断。这套结构和 Cherry 的 `parentId + activeNodeId` 是同一个形状，区别只在节点语义：

- Cherry 的节点是“消息行”；
- learn-app 的节点是“记录”，记录里可能装一条消息。

所以不需要从零设计混合方案，**混合的骨架已经在代码里了**。现在的问题是记录信封泄漏到了协议层和视图层：

- `SessionEntry` 同时被 session-manager、renderer 的 `sessionEntriesToAppMessages` 使用；
- `SessionEntryKind` 是闭集，新增记录种类要改契约；
- compaction 在 `sessionEntryToContextMessages` 里被投影成一条普通 user 字符串，丢掉了“这是摘要”的语义；
- `model_change` 只在新建会话时写一次，`getSessionContextSettings` 的 TODO 就是这个问题；
- `transformContext` 声明了但 `create-session-runtime.ts` 从未接线，真正跑的只有 `convertToLlm` 里的图片水合。

### 推荐：保留记录树，收敛信封

存储层：

```ts
// 只在 agent 边界使用；数据库里 type 仍是 string，payload 仍是 unknown
type SessionRecord =
  | { type: 'message'; message: AgentMessage }
  | { type: 'compaction'; summary: string; firstKeptId: string; tokensBefore: number }
  | { type: 'model_change'; provider: string; modelId: string }
  | { type: 'thinking_change'; level: ThinkingLevel };
```

规则：

- 数据库 `type` 用 `string`，加载时 `parseRecord` 校验；不认识的 type 丢弃并记日志，不让它阻断整条分支。
- `SessionRecord` 只在 session 层出现。`SessionRuntime` 对外发的是 `AgentMessage`，不是 record。
- 信封必须带种类标签，因为加载要分派、查询要过滤、未来要演进；但信封不知道 `AgentMessage` 的语义，也不参与模型投影。
- 不再维护 `SessionEntryKind` 这种闭集契约；闭集放在 `SessionRecord` 的判别联合里，由 `parseRecord` 守住。

这样 entry 的职责只剩三件：排序、寻址（分支点）、回放。它不再假装自己是消息。

### 不推荐的两条路

**H2：改成 Cherry 的状态表。** 消息行 + `session.activeNodeId`，压缩放 session 字段。好处是读写直观、UI 天然，坏处是丢掉审计和回放，压缩不再是分支上的一个点（不能在压缩前后各开一条分支），而且要重写现有 entry 表和 `SessionManager`。除非你确定“永远不需要回放和压缩点分支”，否则不值得。

**H3：状态表 + 审计事件。** 消息行是事实来源，另开一张只写的 `session_event` 做审计。它解决了“不想要信封”和“想要审计”的矛盾，代价是每次写消息要双写，流式更新时一致性更难保证。适合“审计是合规要求”的场景，不是 learn-app 当前阶段。

---

## 上下文与 system-reminder

### 三家的注入方式

|              | DSH                        | pi                               | Cherry                             |
| ------------ | -------------------------- | -------------------------------- | ---------------------------------- |
| 系统提示     | system 消息                | 请求参数                         | 请求参数 `instructions`            |
| 运行时上下文 | user + source/form，持久化 | custom 消息，`convertToLlm` 投影 | 不持久化，请求期拼                 |
| 快照替换     | surface replace            | 投影时过滤                       | 无                                 |
| 提醒包装     | user 正文                  | 自定义 role 转 user              | steer 投影期包 `<system-reminder>` |
| UI 隐藏      | source/form 决定           | `display: false`                 | `data-*` 不进模型                  |

### 推荐：context 消息 + 投影期包装

写入时：

```ts
const context: ContextMessage = {
  role: 'context',
  id: uuid(),
  timestamp: Date.now(),
  source: { kind: 'context', producer: 'reading-position', form: 'snapshot' },
  content: '当前读到第三章第 2 节，选中了 120 字。',
};
```

投影时（唯一的 `convertToLlm`）：

- `snapshot`：同一 producer 只保留最新一条，旧的从模型消息里丢掉；包成 user + `<system-reminder>`。日志里旧记录仍在，只是不参与本次请求。
- `notice`：保留，包成 user + `<system-reminder>`。
- `instructions` / `catalog`：包成 user + `<system-reminder>`，是否去重按 producer 决定。
- `relay` / `recall`：包成 user + `<system-reminder>`，或按需要加 `<summary>`。
- compaction：投影成 context + `<summary>`，放在切点位置，不伪装成普通 user 消息。

包装函数只做两件事：加固定外壳、转义正文里的伪造标签。参考 Cherry 的 `wrapSteerReminder`：把 `</system-reminder>` 之类的闭合标签转义，避免注入内容提前闭合外壳。

**持久化的判断**：注入后的 context 消息要落库。理由是压缩、重开、分支都从日志重建；不落库的话，重开后会丢失“当时模型看到过什么”，压缩摘要也会和实际上下文对不上。代价是日志变大，靠压缩和保留策略解决。

**注入时机**：用 `prepareNextTurn`。learn-app 已经在这个钩子上挂压缩（`session-runtime.ts` 的 `_initNextTurnRefresh`），再加一个上下文刷新是同一类逻辑：turn 结束、下一次请求之前，检查哪些 producer 需要更新，返回新的 context。首轮没有 turn，用 `prompt([userMessage, contextMessage])` 一起送进去。

三个已知的坑：

- 只返回 `context` 不会发消息事件。context 消息需要自己持久化并同步 `agent.state.messages`，否则下一轮 `convertToLlm` 看不到它。
- 不要在 toolCall 和 toolResult 之间插 context。`prepareNextTurn` 在 turn 结束之后，天然安全；如果以后要做“中途插话”，必须走 steering 队列并在 turn 末 flush。
- 排队中的 context 不持久化。只有真正进入下一次请求的那条才落库，否则 abort 后会留下“模型从没见过的记录”。

**UI 可见性**：context 默认不渲染。需要调试时做一个“上下文”折叠面板，读的是同一份 ViewMessage，不另开一条渲染路径。

---

## 三种混合方案

### H1-lite：记录树 + 四类消息 + 派生视图（推荐）

```
存储：session_entry (parent_entry_id, type, payload) + session.tip_entry_id
  │  parseRecord
  ▼
协议：AgentMessage = user | assistant | toolResult | context
  │  convertToLlm                    │  projectView
  ▼                                  ▼
provider messages                ViewMessage = message | status
```

- 存储保留现有 entry 树，不动 `parentEntryId` / `tipEntryId`。
- 协议层只认 `AgentMessage`，消息带 `id` / `source`；`context` 独立 role。
- 视图层只认 `ViewMessage`，UI 不再读 `SessionEntry`。
- 压缩是 record，投影成 context 摘要；模型切换、思考级别是 record，投影为空。
- 系统提示是请求参数，不落日志。
- 分支继续用现有 tip 机制，不引入 surface。

代价：要写两个投影函数，要一次性迁移消息的 `id` / `source`，要清理渲染层三条转换路径。

### H2：状态表 + 树（Cherry 化）

```
message (parent_id, parts, status) + session.active_node_id
  │  projectView
  ▼
ViewMessage
```

- 没有 entry，消息行就是事实来源。
- 压缩放 session：`summary` + `compacted_through_message_id`。
- 模型切换、思考级别放 session 列。
- 上下文提示做成 `text` part 或 `data-context` part，投影时决定是否进模型。

好处：读写路径最短，UI 和存储同构，没有信封。
代价：丢审计和回放；压缩点不能分支；现有 entry 表和 `SessionManager` 要重写；流式消息需要可变行 + 恢复逻辑。

### H3：状态表 + 审计事件

```
message (事实来源) ──► ViewMessage
      │
      └──► session_event (只写审计，不参与主读路径)
```

- 消息行是模型和 UI 的共同来源。
- 压缩、模型切换同时写一条 event，供审计和问题排查。
- 读取不经过 event 表，避免双投影。

好处：没有信封，又有审计。
代价：双写一致性；流式更新时 event 和行可能短暂不一致；多一套写入路径。

### 对比

| 维度           | H1-lite           | H2         | H3             |
| -------------- | ----------------- | ---------- | -------------- |
| 读取路径       | 中等（记录→投影） | 最短       | 最短           |
| 写入路径       | 追加              | 改行       | 改行 + 追加    |
| 分支           | 原生支持          | 原生支持   | 原生支持       |
| 压缩点可分支   | 可以              | 不可以     | 不可以         |
| 审计 / 回放    | 原生              | 无         | 有，但依赖双写 |
| 信封           | 有，但在存储层    | 无         | 无             |
| 与现有代码距离 | 最近              | 远         | 中             |
| 主要风险       | 信封再次泄漏      | 丢历史能力 | 双写不一致     |

---

## 推荐方案 H1-lite 的落地顺序

### 定类型，不动存储

- 在 `src/shared/types/chat.ts` 给三条消息加 `id`、`source`、`timestamp`（现在只有 timestamp）。
- 新增 `ContextMessage`、`ContextForm`、`ViewMessage`。
- 新增 `SessionRecord` 判别联合；`SessionEntry` 保留为存储层类型，不再从渲染层直接 import。

这一步只加类型，不改行为。现有代码仍能编译。

### 单点投影

- 把 `convertToLlm` 收成一个函数：图片水合 + context 投影 + snapshot 去重。
- 把渲染层的 `sessionEntriesToAppMessages`、`chat-stream-controller` 的增量拼装、`assistantContentToParts` 收成一个 `projectView`：`SessionRecord[] → ViewMessage[]`，流式时用 `AgentMessage` 的 partial 版本。
- 删除 `toolResultToText` 的两份实现和死代码 `stringToAppMessage`。

这一步做完，UI 的 abort/error 提示、时间戳、流式消息都能从同一份数据派生，不再出现“重载后消失”。

### 接上下文注入

- 在 `SessionRuntime` 的 `prepareNextTurn` 里，除了压缩，再跑一遍 context producer（时间、阅读位置、选中文本等）。
- 产生 `ContextMessage` 后：`sessionManager.appendMessage(context)` + `agent.state.messages.push(context)`。
- 首轮在 `prompt([user])` 时追加 context。
- UI 默认过滤 `role === 'context'`。

### 压缩与运行期设置

- `compaction` record 投影成 context + `<summary>`，不再投影成普通 user 字符串。
- `model_change` 在模型真正变化时追加，不再只在新建会话写一次；思考级别变化追加 `thinking_change`。
- 修正 `getSessionContextSettings`：按最后一条 `model_change` / `thinking_change` 取值，而不是只扫 assistant 消息。

### 清理与测试

- 删除 `src/main/agent/common-agent/compaction/compat.ts`（与 `compaction.ts` 重复且无人 import）。
- 加三组投影测试：消息→provider、记录→视图、压缩切点。
- 加一条“重开会话后 abort/error 提示仍在”的回归测试。

---

## 需要拍板的点

下面每个问题都会改变方案，建议先回答再动手。

| 问题                                            | 默认建议           | 选另一个的后果                                 |
| ----------------------------------------------- | ------------------ | ---------------------------------------------- |
| 是否需要“同一会话内任意历史替换”（DSH surface） | 不需要             | 需要的话要引入替换记录和双投影，H1 复杂度翻倍  |
| 是否需要分支 / 重新生成                         | 需要               | 不需要可以退到更简单的线性日志                 |
| 是否需要审计 / 回放                             | 需要（Agent 会话） | 不需要可以选 H2，entry 直接消失                |
| 上下文提示是否持久化                            | 持久化             | 不持久化则重开后上下文与压缩摘要对不上         |
| 系统提示是否进日志                              | 不进               | 进日志可以支持“提示词历史”，但每轮都要处理版本 |
| 压缩是记录还是 session 字段                     | 记录               | 放 session 字段更简单，但压缩点不能分支        |
| 是否接受一次性迁移                              | 接受               | 不接受就只能长期双类型并存，维护成本更高       |

如果“不要信封”的优先级高于“审计和压缩点分支”，选 H2；如果两者都要，选 H3；否则选 H1-lite。

---

## 附：代码索引

DSH：

- `packages/llm/llm/src/message.ts`：五类消息、`MessageSource`、`ContextForm`。
- `packages/core/session/src/surface.ts`：`surfaceOp`、`foldSurface`、替换校验。
- `packages/core/agent-loop/src/runtime-context.ts`：运行时上下文快照替换。

pi：

- `packages/agent/src/types.ts`：`AgentMessage`、`convertToLlm`、`transformContext`、`prepareNextTurn`。
- `packages/agent/src/harness/messages.ts`：`custom` / `bashExecution` / `branchSummary` / `compactionSummary` 及默认投影。

Cherry Studio：

- `src/main/data/db/schemas/message.ts`：消息行、树、状态。
- `src/main/data/db/schemas/topic.ts`：`activeNodeId`。
- `docs/references/chat/message-tree.md`：虚拟根、删除、消费者契约。
- `src/main/ai/messages/messageConverter.ts`：行 → UIMessage → 模型消息。
- `src/main/ai/steerReminder.ts`：投影期 `<system-reminder>` 包装。
- `src/main/data/db/schemas/agentSessionMessage.ts`：Agent 会话平表与 resume token。

learn-app：

- `src/shared/types/chat.ts`：现有三条消息、`SessionEntry`、IPC 契约。
- `src/main/agent/common-agent/session-manager.ts`：entry 树、`buildContextEntries`、压缩切点。
- `src/main/agent/common-agent/create-session-runtime.ts`：`convertToLlm` 装配、模型回放。
- `src/main/agent/common-agent/session-runtime.ts`：`prepareNextTurn` 压缩钩子。
- `src/renderer/src/utils/message-util.ts`：现有历史映射与 parts 转换。
- `src/renderer/src/stores/chat-stream-controller.ts`：流式增量拼装。
