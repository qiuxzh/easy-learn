import type { ImageContent } from '@shared/types/chat';
import type { AttachmentStoreRequest } from '@shared/api/attachment-api';
import type {
  ChatFeedPayload,
  DeleteBranchRequest,
  DeleteChatRequest,
  ForkBranchRequest,
  ForkBranchResult,
  OpenBranchRequest,
  OpenBranchResult,
  OpenChatRequest,
  OpenChatResult,
  RenameBranchRequest,
  RenameChatRequest,
  StreamAbortRequest,
  StreamAbortResponse,
  StreamSendRequest,
  StreamSendResponse,
} from '@shared/api/chat-api';
import type { BranchSummary, ChatSummary } from '@shared/types/chat/summary';
import type { FileOpenRequest, FileOpenResult } from '@shared/types/file';
import type {
  CreateFolderInput,
  DeleteFileInput,
  DeleteFolderRecursiveInput,
  DeleteResourcesInput,
  DeleteResourcesResultDTO,
  ImportFilesInput,
  ImportFilesResult,
  ListChildrenInput,
  ListStarredResourcesInput,
  MoveResourcesInput,
  MoveResourcesResultDTO,
  GetResourcePathInput,
  RenameResourceInput,
  ReparentResourceInput,
  ResourceChunkStateDTO,
  ResourceDTO,
  ResourceDetailDTO,
  ResourcePathItem,
  SetStarredInput,
  StorageUsageDTO,
} from '@shared/types/library';
import type {
  TestEmbeddingEndpointRequest,
  TestEmbeddingEndpointResult,
} from '@shared/types/embedding';
import type {
  CardGroupListResult,
  CardGroupResult,
  CardListResult,
  CardResult,
  CreateCardGroupRequest,
  DeleteCardGroupRequest,
  DeleteCardRequest,
  GetCardRequest,
  ListCardsRequest,
  RenameCardGroupRequest,
  ReviewCardRequest,
  ReviewQueueRequest,
  SaveCardRequest,
} from '@shared/types/flashcards';
import type {
  CreateQuestionRequest,
  CreateQuestionSetRequest,
  DeleteQuestionRequest,
  DeleteQuestionSetRequest,
  DeleteSimilarQuestionRequest,
  QuestionSetDeleteResult,
  QuestionDeleteResult,
  QuestionGraphResult,
  SaveSimilarQuestionRequest,
  SimilarQuestionMutationResult,
  SimilarQuestionsResult,
  QuestionListResult,
  QuestionResult,
  QuestionSetListResult,
  QuestionSetResult,
  QuestionTagListResult,
  SetQuestionStarredRequest,
  UpdateQuestionRequest,
  UpdateQuestionSetRequest,
} from '@shared/api/question-bank-api';
import { ipcRenderer, type IpcRendererEvent } from 'electron';
import { IpcChannel } from '@shared/ipc-channels';
import type { TaskOpResult } from '@shared/types/task';
import type {
  ProcessingAttemptActionInput,
  ProcessingCapabilities,
  ProcessingStatusChangedEvent,
  ResourceProcessingStatusView,
} from '@shared/types/processing-status';
import type {
  ConfigRemoveRequest,
  ConfigSetRequest,
  ConfigSnapshot,
  ConfigUpdateRequest,
} from '@shared/config';

export const api = {
  // 对话与分支管理
  listChats: () => ipcRenderer.invoke(IpcChannel.Chat_ListChats) as Promise<ChatSummary[]>,
  openChat: (params: OpenChatRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_OpenChat, params) as Promise<OpenChatResult>,
  renameChat: (params: RenameChatRequest) => ipcRenderer.invoke(IpcChannel.Chat_RenameChat, params),
  deleteChat: (params: DeleteChatRequest) => ipcRenderer.invoke(IpcChannel.Chat_DeleteChat, params),
  openBranch: (params: OpenBranchRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_OpenBranch, params) as Promise<OpenBranchResult>,
  renameBranch: (params: RenameBranchRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_RenameBranch, params),
  deleteBranch: (params: DeleteBranchRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_DeleteBranch, params),
  /** 从某个落库的 run_end fork；target 决定同一 chat 内建分支还是新建 chat */
  forkBranch: (params: ForkBranchRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_ForkBranch, params) as Promise<ForkBranchResult>,
  /** 从某个落库的 run_end 创建临时分支；关闭界面时删除 */
  createTempBranch: (params: { sourceBranchId: string; forkRunId?: string }) =>
    ipcRenderer.invoke(IpcChannel.Chat_CreateTempBranch, params) as Promise<BranchSummary>,
  /** 在当前对话里创建一个没有历史的空分支 */
  createEmptyBranch: (params: { chatId: string }) =>
    ipcRenderer.invoke(IpcChannel.Chat_CreateEmptyBranch, params) as Promise<ForkBranchResult>,

  // 流式响应 - render 发起请求
  sendMessage: (params: StreamSendRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_StreamSend, params) as Promise<StreamSendResponse>,
  streamAbort: (params: StreamAbortRequest) =>
    ipcRenderer.invoke(IpcChannel.Chat_StreamAbort, params) as Promise<StreamAbortResponse>,

  // 流式响应 - main 主动推送，render 监听（监听逻辑在 chatStreamController 中初始化）
  onChatFeed: (callback: (data: ChatFeedPayload) => void) => {
    ipcRenderer.on(IpcChannel.Chat_Event, (_, data) => callback(data));
  },

  // 配置
  config: {
    get: () => ipcRenderer.invoke(IpcChannel.Config_Get) as Promise<ConfigSnapshot>,
    set: (request: ConfigSetRequest) =>
      ipcRenderer.invoke(IpcChannel.Config_Set, request) as Promise<ConfigSnapshot>,
    update: (request: ConfigUpdateRequest) =>
      ipcRenderer.invoke(IpcChannel.Config_Update, request) as Promise<ConfigSnapshot>,
    remove: (request: ConfigRemoveRequest) =>
      ipcRenderer.invoke(IpcChannel.Config_Remove, request) as Promise<ConfigSnapshot>,
    onChanged: (callback: (snapshot: ConfigSnapshot) => void) => {
      const listener = (_event: IpcRendererEvent, snapshot: ConfigSnapshot) => callback(snapshot);
      ipcRenderer.on(IpcChannel.Config_Changed, listener);
      return () => ipcRenderer.removeListener(IpcChannel.Config_Changed, listener);
    },
  },

  // 向量模型配置：只有「这套参数能不能用」这一件事
  embedding: {
    testEndpoint: (request: TestEmbeddingEndpointRequest) =>
      ipcRenderer.invoke(
        IpcChannel.Embedding_TestEndpoint,
        request
      ) as Promise<TestEmbeddingEndpointResult>,
  },
  // 窗口相关的内容
  minimize: () => ipcRenderer.send(IpcChannel.Window_Minimize),
  maximize: () => ipcRenderer.send(IpcChannel.Window_Maximize),
  close: () => ipcRenderer.send(IpcChannel.Window_Close),
  isMaximized: () => ipcRenderer.invoke(IpcChannel.Window_IsMaximized) as Promise<boolean>,
  onMaximizedStateChanged: (callback: (isMaximized: boolean) => void) => {
    ipcRenderer.on(IpcChannel.Window_MaximizedStateChanged, (_, isMaximized) =>
      callback(isMaximized)
    );
  },

  // 文件操作
  openFileDialog: (req?: FileOpenRequest) =>
    ipcRenderer.invoke(IpcChannel.File_OpenDialog, req) as Promise<FileOpenResult>,

  // 资料库（虚拟文件系统）
  library: {
    listChildren: (request: ListChildrenInput) =>
      ipcRenderer.invoke(IpcChannel.Library_ListChildren, request) as Promise<ResourceDTO[]>,
    listStarredResources: (request: ListStarredResourcesInput = {}) =>
      ipcRenderer.invoke(IpcChannel.Library_ListStarredResources, request) as Promise<
        ResourceDTO[]
      >,
    getStorageUsage: () =>
      ipcRenderer.invoke(IpcChannel.Library_GetStorageUsage) as Promise<StorageUsageDTO>,
    createFolder: (request: CreateFolderInput) =>
      ipcRenderer.invoke(IpcChannel.Library_CreateFolder, request) as Promise<ResourceDTO>,
    importFiles: (request: ImportFilesInput) =>
      ipcRenderer.invoke(IpcChannel.Library_ImportFiles, request) as Promise<ImportFilesResult>,
    renameResource: (request: RenameResourceInput) =>
      ipcRenderer.invoke(IpcChannel.Library_RenameResource, request) as Promise<ResourceDTO>,
    reparentResource: (request: ReparentResourceInput) =>
      ipcRenderer.invoke(IpcChannel.Library_ReparentResource, request) as Promise<ResourceDTO>,
    setStarred: (request: SetStarredInput) =>
      ipcRenderer.invoke(IpcChannel.Library_SetStarred, request) as Promise<ResourceDTO>,
    markOpened: (id: string) =>
      ipcRenderer.invoke(IpcChannel.Library_MarkOpened, id) as Promise<ResourceDTO>,
    getResourcePath: (request: GetResourcePathInput) =>
      ipcRenderer.invoke(IpcChannel.Library_GetResourcePath, request) as Promise<
        ResourcePathItem[]
      >,
    getResource: (id: string) =>
      ipcRenderer.invoke(IpcChannel.Library_GetResource, id) as Promise<ResourceDetailDTO>,
    deleteFile: (request: DeleteFileInput) =>
      ipcRenderer.invoke(IpcChannel.Library_DeleteFile, request) as Promise<void>,
    deleteFolderRecursive: (request: DeleteFolderRecursiveInput) =>
      ipcRenderer.invoke(IpcChannel.Library_DeleteFolderRecursive, request) as Promise<void>,
    deleteResources: (request: DeleteResourcesInput) =>
      ipcRenderer.invoke(
        IpcChannel.Library_DeleteResources,
        request
      ) as Promise<DeleteResourcesResultDTO>,
    moveResources: (request: MoveResourcesInput) =>
      ipcRenderer.invoke(
        IpcChannel.Library_MoveResources,
        request
      ) as Promise<MoveResourcesResultDTO>,
    processingStatus: {
      get: (resourceId: string) =>
        ipcRenderer.invoke(
          IpcChannel.Library_ProcessingStatus_Get,
          resourceId
        ) as Promise<ResourceProcessingStatusView | null>,
      list: (resourceIds?: string[]) =>
        ipcRenderer.invoke(IpcChannel.Library_ProcessingStatus_List, resourceIds) as Promise<
          ResourceProcessingStatusView[]
        >,
      capabilities: () =>
        ipcRenderer.invoke(
          IpcChannel.Library_ProcessingStatus_Capabilities
        ) as Promise<ProcessingCapabilities>,
      onChanged: (callback: (event: ProcessingStatusChangedEvent) => void) => {
        const listener = (_event: IpcRendererEvent, payload: ProcessingStatusChangedEvent) =>
          callback(payload);
        ipcRenderer.on(IpcChannel.Library_ProcessingStatus_Event, listener);
        return () =>
          ipcRenderer.removeListener(IpcChannel.Library_ProcessingStatus_Event, listener);
      },
      startOcr: (resourceId: string, restart = false) =>
        ipcRenderer.invoke(IpcChannel.Library_ProcessingStatus_StartOcr, {
          resourceId,
          restart,
        }) as Promise<{ taskId: string }>,
      startEmbedding: (resourceId: string, force = false) =>
        ipcRenderer.invoke(IpcChannel.Library_ProcessingStatus_StartEmbedding, {
          resourceId,
          force,
        }) as Promise<{ taskId: string }>,
      chunk: (resourceId: string) =>
        ipcRenderer.invoke(
          IpcChannel.Library_ProcessingStatus_Chunk,
          resourceId
        ) as Promise<ResourceChunkStateDTO>,
      act: (request: ProcessingAttemptActionInput) =>
        ipcRenderer.invoke(
          IpcChannel.Library_ProcessingStatus_Act,
          request
        ) as Promise<TaskOpResult>,
    },
  },

  // 附件（聊天输入）
  storeAttachments: (req: AttachmentStoreRequest) =>
    ipcRenderer.invoke(IpcChannel.Attachment_Store, req) as Promise<ImageContent[]>,

  // 题库
  questionBank: {
    listSets: () =>
      ipcRenderer.invoke(IpcChannel.QuestionBank_ListSets) as Promise<QuestionSetListResult>,
    createSet: (request: CreateQuestionSetRequest) =>
      ipcRenderer.invoke(IpcChannel.QuestionBank_CreateSet, request) as Promise<QuestionSetResult>,
    updateSet: (request: UpdateQuestionSetRequest) =>
      ipcRenderer.invoke(IpcChannel.QuestionBank_UpdateSet, request) as Promise<QuestionSetResult>,
    deleteSet: (request: DeleteQuestionSetRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_DeleteSet,
        request
      ) as Promise<QuestionSetDeleteResult>,
    listQuestions: (setId: string) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_ListQuestions,
        setId
      ) as Promise<QuestionListResult>,
    getQuestion: (id: string) =>
      ipcRenderer.invoke(IpcChannel.QuestionBank_GetQuestion, id) as Promise<QuestionResult>,
    createQuestion: (request: CreateQuestionRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_CreateQuestion,
        request
      ) as Promise<QuestionResult>,
    updateQuestion: (request: UpdateQuestionRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_UpdateQuestion,
        request
      ) as Promise<QuestionResult>,
    listTags: (setId: string) =>
      ipcRenderer.invoke(IpcChannel.QuestionBank_ListTags, setId) as Promise<QuestionTagListResult>,
    setQuestionStarred: (request: SetQuestionStarredRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_SetQuestionStarred,
        request
      ) as Promise<QuestionResult>,
    deleteQuestion: (request: DeleteQuestionRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_DeleteQuestion,
        request
      ) as Promise<QuestionDeleteResult>,
    getSimilarQuestions: (questionId: string) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_GetSimilarQuestions,
        questionId
      ) as Promise<SimilarQuestionsResult>,
    getQuestionGraph: (setId: string) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_GetQuestionGraph,
        setId
      ) as Promise<QuestionGraphResult>,
    saveSimilarQuestion: (request: SaveSimilarQuestionRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_SaveSimilarQuestion,
        request
      ) as Promise<SimilarQuestionMutationResult>,
    deleteSimilarQuestion: (request: DeleteSimilarQuestionRequest) =>
      ipcRenderer.invoke(
        IpcChannel.QuestionBank_DeleteSimilarQuestion,
        request
      ) as Promise<SimilarQuestionMutationResult>,
  },

  // 闪卡
  listCardGroups: () =>
    ipcRenderer.invoke(IpcChannel.Card_ListGroups) as Promise<CardGroupListResult>,
  createCardGroup: (request: CreateCardGroupRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_CreateGroup, request) as Promise<CardGroupResult>,
  renameCardGroup: (request: RenameCardGroupRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_RenameGroup, request) as Promise<CardGroupResult>,
  deleteCardGroup: (request: DeleteCardGroupRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_DeleteGroup, request) as Promise<CardGroupResult>,
  listCards: (request: ListCardsRequest = {}) =>
    ipcRenderer.invoke(IpcChannel.Card_ListCards, request) as Promise<CardListResult>,
  getCard: (request: GetCardRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_GetCard, request) as Promise<CardResult>,
  saveCard: (request: SaveCardRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_SaveCard, request) as Promise<CardResult>,
  deleteCard: (request: DeleteCardRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_DeleteCard, request) as Promise<CardResult>,
  getReviewQueue: (request: ReviewQueueRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_GetReviewQueue, request) as Promise<CardListResult>,
  reviewCard: (request: ReviewCardRequest) =>
    ipcRenderer.invoke(IpcChannel.Card_ReviewCard, request) as Promise<CardResult>,
};
