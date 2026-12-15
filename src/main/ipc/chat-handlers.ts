import { IpcChannel } from '@shared/ipc-channels';
import type {
  DeleteBranchRequest,
  DeleteChatRequest,
  ForkBranchRequest,
  OpenBranchRequest,
  OpenChatRequest,
  RenameBranchRequest,
  RenameChatRequest,
  StreamAbortRequest,
  StreamSendRequest,
} from '@shared/api/chat-api';
import type { ChatService } from '@main/chat/chat-service';
import { registerDirectHandler } from './register-handler';

/**
 * 注册对话与分支相关的 IPC 处理器。
 *
 * 这些通道的既有契约是"直接返回结果或 rejection"，因此用 `registerDirectHandler`，不套成功信封。
 *
 * @param chatService chat 模块门面，由装配根创建并注入
 */
export function registerChatHandlers(chatService: ChatService): void {
  registerDirectHandler(IpcChannel.Chat_ListChats, () => chatService.listChats());

  registerDirectHandler<OpenChatRequest>(IpcChannel.Chat_OpenChat, request =>
    chatService.openChat(request)
  );

  registerDirectHandler<RenameChatRequest>(IpcChannel.Chat_RenameChat, request => {
    chatService.renameChat(request);
  });

  registerDirectHandler<DeleteChatRequest>(IpcChannel.Chat_DeleteChat, request =>
    chatService.deleteChat(request)
  );

  registerDirectHandler<OpenBranchRequest>(IpcChannel.Chat_OpenBranch, request =>
    chatService.openBranch(request)
  );

  registerDirectHandler<RenameBranchRequest>(IpcChannel.Chat_RenameBranch, request => {
    chatService.renameBranch(request);
  });

  registerDirectHandler<DeleteBranchRequest>(IpcChannel.Chat_DeleteBranch, request =>
    chatService.deleteBranch(request)
  );

  registerDirectHandler<ForkBranchRequest>(IpcChannel.Chat_ForkBranch, request =>
    chatService.forkBranch(request)
  );

  registerDirectHandler<{ sourceBranchId: string; forkRunId?: string }>(
    IpcChannel.Chat_CreateTempBranch,
    request => chatService.createTempBranch(request.sourceBranchId, request.forkRunId)
  );

  registerDirectHandler<{ chatId: string }>(IpcChannel.Chat_CreateEmptyBranch, request =>
    chatService.createEmptyBranch(request.chatId)
  );

  registerDirectHandler<StreamSendRequest>(IpcChannel.Chat_StreamSend, request =>
    chatService.streamSend(request)
  );

  registerDirectHandler<StreamAbortRequest>(IpcChannel.Chat_StreamAbort, async request => ({
    success: await chatService.streamAbort(request),
  }));
}
