import { IpcChannel } from '@shared/ipc-channels';
import type {
  DeleteSessionRequest,
  ForkBranchRequest,
  ForkSessionRequest,
  OpenChatRequest,
  OpenSessionRequest,
  RenameSessionRequest,
  StreamAbortRequest,
  StreamSendRequest,
} from '@shared/api/chat-api';
import type { ChatService } from '@main/chat/chat-service';
import { registerDirectHandler } from './register-handler';

/**
 * 注册会话相关的 IPC 处理器。
 *
 * 这些通道的既有契约是"直接返回结果或 rejection"，因此用 `registerDirectHandler`，不套成功信封。
 *
 * @param chatService chat 模块门面，由装配根创建并注入
 */
export function registerChatHandlers(chatService: ChatService): void {
  registerDirectHandler(IpcChannel.Chat_ListSessionSummary, () =>
    chatService.listSessionBranchSummaries()
  );

  registerDirectHandler(IpcChannel.Chat_ListChats, () => chatService.listChats());

  registerDirectHandler<OpenSessionRequest>(IpcChannel.Chat_OpenSession, request =>
    chatService.openSessionBranch(request)
  );

  registerDirectHandler<OpenChatRequest>(IpcChannel.Chat_OpenChat, request =>
    chatService.openChat(request)
  );

  registerDirectHandler<RenameSessionRequest>(IpcChannel.Chat_RenameSession, request => {
    chatService.renameSessionBranch(request);
  });

  registerDirectHandler<DeleteSessionRequest>(IpcChannel.Chat_DeleteSession, request =>
    chatService.deleteSessionBranch(request)
  );

  registerDirectHandler<ForkSessionRequest>(IpcChannel.Chat_ForkSession, request =>
    chatService.forkSessionToNewChat(request)
  );

  registerDirectHandler<ForkBranchRequest>(IpcChannel.Chat_ForkBranch, request =>
    chatService.forkBranch(request)
  );

  registerDirectHandler<StreamSendRequest>(IpcChannel.Chat_StreamSend, request =>
    chatService.streamSend(request)
  );

  registerDirectHandler<StreamAbortRequest>(IpcChannel.Chat_StreamAbort, async request => ({
    success: await chatService.streamAbort(request),
  }));
}
