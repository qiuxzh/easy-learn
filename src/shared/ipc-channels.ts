// 井号开头表示是后端向前端发送的消息
export enum IpcChannel {
  // 对话与分支管理（模块 src/main/chat）
  /** 对话摘要列表，包含分支与聚合运行态 */
  Chat_ListChats = 'chat:listChats',
  Chat_RenameChat = 'chat:renameChat',
  Chat_DeleteChat = 'chat:deleteChat',
  /** 打开对话：返回 chat、当前分支、日志与运行态快照 */
  Chat_OpenChat = 'chat:openChat',
  /** 打开分支：返回摘要、完整日志与运行态快照 */
  Chat_OpenBranch = 'chat:openBranch',
  Chat_RenameBranch = 'chat:renameBranch',
  Chat_DeleteBranch = 'chat:deleteBranch',
  /** 从某个落库的 run_end fork：同 chat 分支或新建 chat */
  Chat_ForkBranch = 'chat:forkBranch',
  /** 从某个落库的 run_end 创建临时分支：挂在 chat 下，关闭承载界面时删除 */
  Chat_CreateTempBranch = 'chat:createTempBranch',
  /** 在当前对话里创建一个没有历史的空分支 */
  Chat_CreateEmptyBranch = 'chat:createEmptyBranch',

  // AI 流式响应
  Chat_StreamSend = 'chat:streamSend',
  Chat_StreamAbort = 'chat:streamAbort',
  /** 后端向前端推送的分支事件，载荷为 { branchId, feed } */
  Chat_Event = '#chat:event',

  // Window Control
  Window_Minimize = 'window:minimize',
  Window_Maximize = 'window:maximize',
  Window_Close = 'window:close',
  Window_IsMaximized = 'window:isMaximized',
  Window_MaximizedStateChanged = 'window:maximizedStateChanged',

  // File 操作
  File_OpenDialog = 'file:openDialog',

  // 资料库（虚拟文件系统）
  /** 列出某目录的直接子项 */
  Library_ListChildren = 'library:listChildren',
  /** 新建文件夹 */
  Library_CreateFolder = 'library:createFolder',
  /** main 端弹框选多个文件并复制进目标目录 */
  Library_ImportFiles = 'library:importFiles',
  /** 重命名单个文件或文件夹 */
  Library_RenameResource = 'library:renameResource',
  /** 把文件或文件夹移到新父目录 */
  Library_ReparentResource = 'library:reparentResource',
  /** 删除单个文件（含库内源文件） */
  Library_DeleteFile = 'library:deleteFile',
  /** 递归删除文件夹及其全部子项（含库内源文件） */
  Library_DeleteFolderRecursive = 'library:deleteFolderRecursive',
  /** 批量删除文件与文件夹 */
  Library_DeleteResources = 'library:deleteResources',
  /** 批量移动文件与文件夹 */
  Library_MoveResources = 'library:moveResources',
  /** 列出收藏的条目 */
  Library_ListStarredResources = 'library:listStarredResources',
  /** 资料库占用的磁盘空间 */
  Library_GetStorageUsage = 'library:getStorageUsage',
  /** 设置收藏状态 */
  Library_SetStarred = 'library:setStarred',
  /** 记录文件最近打开时间 */
  Library_MarkOpened = 'library:markOpened',
  /** 取目录到根的路径，用于面包屑 */
  Library_GetResourcePath = 'library:getResourcePath',
  /** 取单个资料详情，含 doc_meta 里的目录缓存 */
  Library_GetResource = 'library:getResource',
  /** 读取一份资料的正文处理状态（识别 + 分片） */
  Library_ResourceState = 'library:resourceState',
  /** 重新切分一份资料的正文分片 */
  Library_ChunkStart = 'library:chunkStart',
  /** 批量读取正文处理状态，供列表展示 */
  Library_ResourceStates = 'library:resourceStates',
  /** 启动识别；`restart` 为 true 时清掉旧页块与分片 */
  Library_OcrStart = 'library:ocrStart',
  /** 按当前分片生成向量；重新触发时覆盖旧向量 */
  Library_EmbeddingStart = 'library:embeddingStart',

  // 后台任务（任务编排器）
  /** 全部任务：排队、运行、暂停与失败 */
  Task_List = 'task:list',
  /** 按 id 取单个任务 */
  Task_Get = 'task:get',
  Task_Pause = 'task:pause',
  Task_Resume = 'task:resume',
  Task_Cancel = 'task:cancel',
  Task_Retry = 'task:retry',
  /** 忽略失败任务，删除记录 */
  Task_Dismiss = 'task:dismiss',
  /** 主进程推给渲染层的任务事件 */
  Task_Event = '#task:event',

  // 附件（聊天输入）
  /** 附件入库：落盘图片字节或弹框选择，返回图片引用 */
  Attachment_Store = 'attachment:store',

  // 闪卡
  Card_ListGroups = 'card:listGroups',
  Card_CreateGroup = 'card:createGroup',
  Card_RenameGroup = 'card:renameGroup',
  Card_DeleteGroup = 'card:deleteGroup',
  Card_ListCards = 'card:listCards',
  Card_GetCard = 'card:getCard',
  Card_SaveCard = 'card:saveCard',
  Card_DeleteCard = 'card:deleteCard',
  Card_GetReviewQueue = 'card:getReviewQueue',
  Card_ReviewCard = 'card:reviewCard',

  // 题库
  QuestionBank_ListSets = 'questionBank:listSets',
  QuestionBank_CreateSet = 'questionBank:createSet',
  QuestionBank_ListQuestions = 'questionBank:listQuestions',
  QuestionBank_GetQuestion = 'questionBank:getQuestion',
  QuestionBank_CreateQuestion = 'questionBank:createQuestion',
  QuestionBank_ListTags = 'questionBank:listTags',
  QuestionBank_SetQuestionStarred = 'questionBank:setQuestionStarred',
  QuestionBank_DeleteQuestion = 'questionBank:deleteQuestion',

  // 配置
  Config_Get = 'config:get',
  Config_Set = 'config:set',
  Config_Update = 'config:update',
  Config_Remove = 'config:remove',
  /** 后端向前端推送的配置快照 */
  Config_Changed = '#config:changed',

  // 向量模型配置
  /** 调用 embeddings 接口发一条测试文本，返回向量维度 */
  Embedding_TestEndpoint = 'embedding:testEndpoint',
}
