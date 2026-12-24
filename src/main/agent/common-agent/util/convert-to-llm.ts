import type {
  AgentMessage,
  ImageContent,
  Message,
  TextContent,
  UserMessage,
} from '@shared/types/chat';
import type { ContextMessage } from '@shared/types/chat/context';

/** 模型不支持图片时顶替图片块的文本 */
const UNSUPPORTED_PLACEHOLDER = '(image omitted: current model does not support images)';

/** 附件读取失败时顶替图片块的文本 */
const MISSING_PLACEHOLDER = '(image omitted: attachment no longer exists)';

/** 上下文正文的信封；只有这个闭合标签能让注入内容提前结束外壳 */
const ENVELOPE_OPEN = '<system-reminder>';
const ENVELOPE_CLOSE = '</system-reminder>';
/** 闭合标签的大小写与空白变体都要覆盖 */
const ENVELOPE_CLOSE_PATTERN = /<\/system-reminder\s*>/gi;

/** 创建 convertToLlm 的选项。 */
export interface ConvertToLlmOptions {
  /** 读取当前请求所用模型是否支持图片；模型可能在会话存续期间切换。 */
  supportsImage: () => boolean;
  /**
   * 按附件 id 读取 base64 与 MIME；由调用方注入。
   *
   * 未提供时图片一律降级为占位文本，内核不直接读盘、也不知道附件目录。
   */
  readAttachment?: (attachmentId: string) => { data: string; mimeType: string } | undefined;
}

/** 消息内容是否含图片块 */
function hasImageContent(message: Message): boolean {
  if (message.role !== 'user' && message.role !== 'toolResult') return false;
  return Array.isArray(message.content) && message.content.some(block => block.type === 'image');
}

/** 把内容块里的图片引用读成带 base64 的块，没有图片时原样返回入参数组 */
function hydrateContent(
  content: (TextContent | ImageContent)[],
  options: ConvertToLlmOptions
): (TextContent | ImageContent)[] {
  if (!content.some(block => block.type === 'image')) return content;

  const result: (TextContent | ImageContent)[] = [];
  // 相邻的占位文本只保留一个
  let previousWasPlaceholder = false;

  for (const block of content) {
    if (block.type !== 'image') {
      result.push(block);
      previousWasPlaceholder = false;
      continue;
    }

    if (!options.supportsImage()) {
      if (!previousWasPlaceholder) result.push({ type: 'text', text: UNSUPPORTED_PLACEHOLDER });
      previousWasPlaceholder = true;
      continue;
    }

    let attachment: { data: string; mimeType: string } | undefined;
    try {
      attachment = options.readAttachment?.(block.attachmentId);
    } catch (error) {
      console.error('[imageHydrator] 附件读取异常:', block.attachmentId, error);
    }

    if (!attachment) {
      console.warn(`[imageHydrator] 附件读取失败，已降级为占位文本: ${block.attachmentId}`);
      if (!previousWasPlaceholder) result.push({ type: 'text', text: MISSING_PLACEHOLDER });
      previousWasPlaceholder = true;
      continue;
    }

    result.push({ ...block, mimeType: attachment.mimeType, data: attachment.data });
    previousWasPlaceholder = false;
  }

  return result;
}

/** 把消息里的图片引用读成 base64；没有图片时原样返回入参数组 */
function hydrateImages(messages: Message[], options: ConvertToLlmOptions): Message[] {
  if (!messages.some(message => hasImageContent(message))) {
    return messages;
  }

  const result: Message[] = [];
  for (const message of messages) {
    if (message.role === 'user' && Array.isArray(message.content)) {
      const content = hydrateContent(message.content, options);
      result.push(content === message.content ? message : { ...message, content });
      continue;
    }
    if (message.role === 'toolResult') {
      const content = hydrateContent(message.content, options);
      result.push(content === message.content ? message : { ...message, content });
      continue;
    }
    result.push(message);
  }

  return result;
}

/** 转义信封的闭合标签；name 与正文都过一遍，内层标签逃不出信封。 */
function escapeEnvelope(text: string): string {
  return text.replace(ENVELOPE_CLOSE_PATTERN, '<\\/system-reminder>');
}

/** 用户消息发往模型前重建：去掉只属于业务层的 refs。 */
function projectUser(message: UserMessage): UserMessage {
  return { role: 'user', content: message.content, timestamp: message.timestamp };
}

/** 上下文消息投影成 user 消息：外层信封 + 内层命名块。 */
function projectContext(message: ContextMessage): UserMessage {
  const name = escapeEnvelope(message.name);
  return {
    role: 'user',
    content: [
      ENVELOPE_OPEN,
      `<${name}>`,
      escapeEnvelope(message.content),
      `</${name}>`,
      ENVELOPE_CLOSE,
    ].join('\n'),
    timestamp: message.timestamp,
  };
}

/**
 * 产出 convertToLlm：上下文消息先投影成带信封的 user 消息，再把图片引用读成 base64。
 *
 * 信封让模型区分"用户说的"与"系统注入的"；投影不做去重，旧上下文消息按原样保留在请求里。
 *
 * @param options 图片水合选项
 * @returns 内核每次请求前调用的投影函数
 */
export function createConvertToLlm(
  options: ConvertToLlmOptions
): (messages: AgentMessage[]) => Promise<Message[]> {
  return async messages => {
    const projected: Message[] = messages.map(message => {
      if (message.role === 'context') return projectContext(message);
      if (message.role === 'user') return projectUser(message);
      return message;
    });
    return hydrateImages(projected, options);
  };
}
