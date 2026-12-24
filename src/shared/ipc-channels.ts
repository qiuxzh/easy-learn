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
  /** 读取一份资料的综合处理状态 */
  Library_ProcessingStatus_Get = 'library:processingStatusGet',
  /** 读取页面级处理能力（OCR / 向量模型是否可用） */
  Library_ProcessingStatus_Capabilities = 'library:processingStatusCapabilities',
  /** 列出资料的综合处理状态；不传 resourceIds 时列出全部文件 */
  Library_ProcessingStatus_List = 'library:processingStatusList',
  /** 资料处理状态变化；渲染层据此重新获取状态 */
  Library_ProcessingStatus_Event = '#library:processingStatusEvent',
  /** 开始或重新开始 OCR */
  Library_ProcessingStatus_StartOcr = 'library:processingStatusStartOcr',
  /** 开始或重新开始向量化 */
  Library_ProcessingStatus_StartEmbedding = 'library:processingStatusStartEmbedding',
  /** 同步重切正文分片 */
  Library_ProcessingStatus_Chunk = 'library:processingStatusChunk',
  /** 对某阶段当前尝试执行暂停、继续、取消、重试 */
  Library_ProcessingStatus_Act = 'library:processingStatusAct',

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
  QuestionBank_UpdateSet = 'questionBank:updateSet',
  QuestionBank_DeleteSet = 'questionBank:deleteSet',
  QuestionBank_ListQuestions = 'questionBank:listQuestions',
  QuestionBank_GetQuestion = 'questionBank:getQuestion',
  QuestionBank_CreateQuestion = 'questionBank:createQuestion',
  QuestionBank_UpdateQuestion = 'questionBank:updateQuestion',
  QuestionBank_ListTags = 'questionBank:listTags',
  QuestionBank_SetQuestionStarred = 'questionBank:setQuestionStarred',
  QuestionBank_DeleteQuestion = 'questionBank:deleteQuestion',
  QuestionBank_GetSimilarQuestions = 'questionBank:getSimilarQuestions',
  QuestionBank_GetQuestionGraph = 'questionBank:getQuestionGraph',
  QuestionBank_SaveSimilarQuestion = 'questionBank:saveSimilarQuestion',
  QuestionBank_DeleteSimilarQuestion = 'questionBank:deleteSimilarQuestion',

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
