import type {
  AppUIMessage,
  AppUIMessagePart,
  AppTextPart,
  AppReasoningPart,
  AppToolCallPart,
  AppToolResultPart,
  AppImagePart,
  AppAbortPart,
  AppErrorPart,
  AppCompactionPart,
} from '@/types/message';
import type {
  AssistantMessage,
  TextContent,
  ThinkingContent,
  ToolCall,
  ToolResultMessage,
  UserMessage,
} from '@shared/types/chat';

export function isTextPart(part: AppUIMessagePart | undefined | null): part is AppTextPart {
  return part !== undefined && part !== null && part.type === 'text';
}

export function isReasoningPart(
  part: AppUIMessagePart | undefined | null
): part is AppReasoningPart {
  return part !== undefined && part !== null && part.type === 'reasoning';
}

export function isToolCallPart(part: AppUIMessagePart | undefined | null): part is AppToolCallPart {
  return part !== undefined && part !== null && part.type === 'tool-call';
}

export function isToolResultPart(
  part: AppUIMessagePart | undefined | null
): part is AppToolResultPart {
  return part !== undefined && part !== null && part.type === 'tool-result';
}

export function isImagePart(part: AppUIMessagePart | undefined | null): part is AppImagePart {
  return part !== undefined && part !== null && part.type === 'image';
}

export function isAbortPart(part: AppUIMessagePart | undefined | null): part is AppAbortPart {
  return part !== undefined && part !== null && part.type === 'abort';
}

export function isErrorPart(part: AppUIMessagePart | undefined | null): part is AppErrorPart {
  return part !== undefined && part !== null && part.type === 'error';
}

export function isCompactionPart(
  part: AppUIMessagePart | undefined | null
): part is AppCompactionPart {
  return part !== undefined && part !== null && part.type === 'compaction';
}

/** 判断 part 是否为 text 或 reasoning 类型 */
export const isTextOrReasoningPart = (p: AppUIMessagePart): boolean =>
  p.type === 'text' || p.type === 'reasoning';

/** 判断 part 是否处于 streaming 状态 */
export const isStreamingPart = (p: AppUIMessagePart): boolean =>
  isTextOrReasoningPart(p) && (p as { state: string }).state === 'streaming';

/** 将所有 streaming 的 part 标记为 done */
export const markStreamingAsDone = (parts: AppUIMessagePart[]): void => {
  parts.forEach(p => {
    if (isStreamingPart(p)) {
      (p as { state: string }).state = 'done';
    }
  });
};

/** 将所有 streaming 的 part 标记为 abort */
export const markStreamingAsAbort = (parts: AppUIMessagePart[]): void => {
  parts.forEach(p => {
    if (isStreamingPart(p)) {
      (p as { state: string }).state = 'abort';
    }
  });
};

/** 获取消息列表中最后一条 assistant 消息 */
export const getLastAssistantMessage = (messages: AppUIMessage[]): AppUIMessage | null => {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') return messages[i];
  }
  return null;
};

/**
 * 把一条内核用户消息转成 App 层消息，文本与图片按内核里的顺序落到 parts。
 * @param id 流式消息 id；历史记录传入日志 id，缺省时生成随机 id
 */
export function userMessageToAppMessage(
  message: UserMessage,
  id: string = crypto.randomUUID()
): AppUIMessage {
  const parts: AppUIMessagePart[] = [];

  if (typeof message.content === 'string') {
    parts.push({ type: 'text', text: message.content });
  } else {
    for (const block of message.content) {
      if (block.type === 'text') {
        parts.push({ type: 'text', text: block.text });
      } else {
        parts.push({ type: 'image', attachmentId: block.attachmentId });
      }
    }
  }

  return {
    id,
    role: 'user',
    parts,
  };
}

/**
 * 把助手消息的 content 转换为 App 层 part 列表。
 */
export function assistantContentToParts(message: AssistantMessage): AppUIMessagePart[] {
  return message.content.map(part => {
    if (part.type === 'text') {
      return {
        type: 'text',
        text: (part as TextContent).text,
        state: 'done',
      } satisfies AppTextPart;
    }
    if (part.type === 'thinking') {
      return {
        type: 'reasoning',
        text: (part as ThinkingContent).thinking,
        state: 'done',
      } satisfies AppReasoningPart;
    }
    const toolCall = part as ToolCall;
    return {
      type: 'tool-call',
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      input: JSON.stringify(toolCall.arguments ?? {}),
    } satisfies AppToolCallPart;
  });
}

/** 把工具结果消息的 content 压平成一段文本 */
export function toolResultToText(message: ToolResultMessage): string {
  return message.content
    .filter((part): part is TextContent => part.type === 'text')
    .map(part => part.text)
    .join('');
}
