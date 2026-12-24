import { initDatabase, type DbHandle } from './infra/db/connection';
import { ConfigService } from './infra/config-service';
import { createUiEventPublisher } from './infra/create-ui-event-publisher';
import { createModelConfig } from './infra/create-model-config';
import { createEmbeddingConfig, createOcrConfig } from './infra/create-config-slices';
import type { Paths } from './paths';
import type { UiEventPublisher } from './contracts/ui-event-publisher';
import type { ModelConfig } from './contracts/model-config';
import type { FlashcardService } from './service/flashcard-service';
import type { QuestionBankService } from './service/question-bank-service';
import type { ChatService } from './chat/chat-service';
import { createBlobStore } from './infra/blob-store';
import { createRepos } from './infra/repo/repos';
import { createCardModule } from './service/create-card-module';
import { createQuestionBankModule } from './service/create-question-bank-module';
import { createChatModule } from './chat/create-chat-module';
import { EmbeddingService } from './service/embedding-service';
import { AttachmentService } from './service/attachment/attachment-service';
import { ImageAttachmentAdapter } from './service/image-attachment-adapter';
import { LibraryService } from './service/library/library-service';
import { LibraryStorage } from './service/library/library-storage';
import { ResourceReaderService } from './service/library/resource-reader-service';
import { ResourceRetrievalService } from './service/library/resource-retrieval-service';
import { TaskScheduler } from './service/task/task-scheduler';
import { createTaskWorkspace } from './service/task/task-workspace';
import { LibraryOcrService } from './service/library/library-ocr-service';
import { createLibraryOcrTask } from './service/library/library-ocr-task';
import { createResourceEmbeddingTask } from './service/library/resource-embedding-task';
import { ResourceEmbeddingService } from './service/library/resource-embedding-service';
import { ProcessingStatusService } from './service/library/processing-status-service';

/** 装配应用需要的底层输入。 */
export interface AppDeps {
  /** 启动时算好的路径。 */
  readonly paths: Paths;
  /** 已打开的数据库连接；省略时按 `paths.databasePath` 打开。测试可传内存库。 */
  readonly db?: DbHandle;
  /** 事件出口；省略时推送到主窗口。 */
  readonly events?: UiEventPublisher;
  /** 配置中心；省略时按 `paths` 读取 data 目录下的 config.json。测试可传内存实现。 */
  readonly configService?: ConfigService;
  /** 模型配置来源；省略时读配置中心。 */
  readonly modelConfig?: ModelConfig;
}

/** 可供边界层调用的业务服务。 */
export interface AppServices {
  attachmentService: AttachmentService;
  imageAttachments: ImageAttachmentAdapter;
  cardService: FlashcardService;
  questionBankService: QuestionBankService;
  embeddingService: EmbeddingService;
  libraryService: LibraryService;
  libraryOcrService: LibraryOcrService;
  resourceEmbeddingService: ResourceEmbeddingService;
  processingStatusService: ProcessingStatusService;
  chatService: ChatService;
  taskService: TaskScheduler;
}

/** 装配完成的应用。 */
export interface App {
  /** 启动时注入的路径。 */
  readonly paths: Paths;
  /** 配置中心，作为门面供边界层与装配根使用。 */
  readonly configService: ConfigService;
  /** 事件出口。 */
  readonly events: UiEventPublisher;
  /** 业务服务。 */
  readonly services: AppServices;
  /** 释放数据库、会话运行时与配置订阅。应用退出时调用一次。 */
  shutdown(): Promise<void>;
}

/**
 * 装配应用：创建连接与各功能模块，负责按创建的反序释放。
 *
 * 这里只认识模块工厂与 kernel（db / config / events / paths）；
 * 各模块内部的仓储与服务由模块自己组装。
 *
 * @param deps 启动时提供的路径与可选覆盖项
 */
export function bootstrap(deps: AppDeps): App {
  const events = deps.events ?? createUiEventPublisher();
  const configService = deps.configService ?? new ConfigService(deps.paths, events);
  const db = deps.db ?? initDatabase(deps.paths.databasePath);

  const ocrConfig = createOcrConfig(configService);
  const embeddingConfig = createEmbeddingConfig(configService);
  const modelConfig = deps.modelConfig ?? createModelConfig(configService);

  const blobStore = createBlobStore(deps.paths);
  const repos = createRepos(db);
  let processingStatusService: ProcessingStatusService;
  const resourceRetrievalService = new ResourceRetrievalService({
    chunkRepo: repos.resourceChunkRepo,
  });
  const attachmentService = new AttachmentService({
    attachmentRepo: repos.attachmentRepo,
    blobStore,
  });
  const imageAttachments = new ImageAttachmentAdapter(attachmentService);
  const resourceReaderService = new ResourceReaderService({
    paths: deps.paths,
    resourceRepo: repos.resourceRepo,
    ocrPageRepo: repos.resourceOcrPageRepo,
    imageAttachments,
  });

  const libraryOcrTask = createLibraryOcrTask({
    paths: deps.paths,
    transaction: fn => db.transaction(fn),
    ocrConfig,
    resourceRepo: repos.resourceRepo,
    pageRepo: repos.resourceOcrPageRepo,
    chunkRepo: repos.resourceChunkRepo,
    imageAttachments,
    onChunksReplaced: resourceId => {
      resourceRetrievalService.invalidate(resourceId);
      processingStatusService.refreshChunk(resourceId);
    },
    onSettled: resourceId => processingStatusService.refreshOcr(resourceId),
  });

  const resourceEmbeddingTask = createResourceEmbeddingTask({
    transaction: fn => db.transaction(fn),
    embeddingConfig,
    resourceRepo: repos.resourceRepo,
    chunkRepo: repos.resourceChunkRepo,
    embedIndexRepo: repos.embedIndexRepo,
    embedVectorRepo: repos.embedVectorRepo,
    onComplete: (resourceId, modelFingerprint) => {
      processingStatusService.markEmbeddingComplete(resourceId, modelFingerprint);
    },
  });

  const taskService = new TaskScheduler({
    taskRepo: repos.taskRepo,
    definitions: [libraryOcrTask, resourceEmbeddingTask],
    workspace: createTaskWorkspace(deps.paths.taskWorkDir),
  });
  const libraryOcrService = new LibraryOcrService({
    paths: deps.paths,
    transaction: fn => db.transaction(fn),
    resourceRepo: repos.resourceRepo,
    pageRepo: repos.resourceOcrPageRepo,
    taskService: taskService,
  });

  const resourceEmbeddingService = new ResourceEmbeddingService({
    resourceRepo: repos.resourceRepo,
    chunkRepo: repos.resourceChunkRepo,
    embedIndexRepo: repos.embedIndexRepo,
    embedVectorRepo: repos.embedVectorRepo,
    embeddingConfig,
    taskService,
  });

  const libraryService = new LibraryService({
    resourceRepo: repos.resourceRepo,
    storage: new LibraryStorage(deps.paths),
    transaction: fn => db.transaction(fn),
    chunkRepo: repos.resourceChunkRepo,
    pageRepo: repos.resourceOcrPageRepo,
    // 资料删除会级联删掉分片与识别页，内存索引与向量表要同步清理：
    // 前者按 id 缓存，后者是运行时表、没有外键级联
    onResourcesDeleted: ids => {
      for (const id of ids) resourceRetrievalService.invalidate(id);
      resourceEmbeddingService.dropVectors(ids);
    },
    // 导入与手动重切都会替换分片，同样要丢弃按资料缓存的索引
    onChunksReplaced: resourceId => {
      resourceRetrievalService.invalidate(resourceId);
      processingStatusService.refreshChunk(resourceId);
    },
    onFileImported: resourceId => {
      processingStatusService.refreshOcr(resourceId);
      processingStatusService.refreshChunk(resourceId);
    },
  });

  processingStatusService = new ProcessingStatusService({
    statusRepo: repos.resourceProcessingStatusRepo,
    resourceRepo: repos.resourceRepo,
    pageRepo: repos.resourceOcrPageRepo,
    chunkRepo: repos.resourceChunkRepo,
    embedIndexRepo: repos.embedIndexRepo,
    embedVectorRepo: repos.embedVectorRepo,
    embeddingConfig,
    ocrConfig,
    taskRepo: repos.taskRepo,
    taskService,
    libraryOcrService,
    resourceEmbeddingService,
    libraryService,
    events,
  });
  taskService.subscribe(event => processingStatusService.handleTaskEvent(event));
  taskService.start();

  const cardModule = createCardModule({ repos });
  const questionBankModule = createQuestionBankModule({ repos });
  const chatModule = createChatModule({
    repos,
    imageAttachments,
    libraryService,
    resourceReaderService,
    resourceRetrievalService,
    cardModule,
    modelConfig,
    events,
  });

  return {
    paths: deps.paths,
    configService,
    events,
    services: {
      attachmentService,
      imageAttachments,
      cardService: cardModule.cardService,
      questionBankService: questionBankModule.questionBankService,
      embeddingService: new EmbeddingService(),
      libraryService,
      libraryOcrService,
      resourceEmbeddingService,
      processingStatusService,
      chatService: chatModule.chatService,
      taskService,
    },
    shutdown: async () => {
      await taskService.shutdown();
      await chatModule.chatService.dispose();
      db.sqlite.close();
    },
  };
}
