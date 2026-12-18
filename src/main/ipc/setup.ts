import type { App } from '@main/bootstrap';
import { registerAttachmentHandlers } from './attachment-handlers';
import { registerCardHandlers } from './card-handlers';
import { registerQuestionBankHandlers } from './question-bank-handlers';
import { registerLibraryHandlers } from './library-handlers';
import { registerChatHandlers } from './chat-handlers';
import { registerAppHandlers } from './app-handlers';
import { registerSettingsHandlers } from './settings-handlers';
import { registerTaskHandlers } from './task-handlers';

/**
 * 注册 IPC 处理器。
 *
 * 每个域一个 handler 文件，依赖从装配根取；这里只做分发。
 *
 * @param app 装配好的应用实例，由启动流程传入
 */
export function setupIpcHandlers(app: App): void {
  registerAttachmentHandlers(app.services.attachmentService);
  registerCardHandlers(app.services.cardService);
  registerQuestionBankHandlers(app.services.questionBankService);
  registerLibraryHandlers(
    app.services.libraryService,
    app.services.libraryOcrService,
    app.services.resourceEmbeddingService
  );
  registerTaskHandlers(app.services.taskService);
  registerChatHandlers(app.services.chatService);
  registerSettingsHandlers(app.configService, app.services.embeddingService);
  registerAppHandlers();
}
