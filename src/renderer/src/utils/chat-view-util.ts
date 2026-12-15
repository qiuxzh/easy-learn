import type {
  ChatTrace,
  UIMessageAssistant,
  UIMessageToolResult,
  UIImagePart,
  UIPart,
  UIReasoningPart,
  UITextPart,
  UIToolCallPart,
} from '@/types/chat-view';

/** assistant 消息按 part 拆出的过程片段与最终回答片段。 */
export interface SplitAssistantParts {
  /** 最后一个非 text part 之前的全部 part，属于 trace 过程。 */
  processParts: UIPart[];
  /** 最后一个非 text part 之后的连续 text part，属于最终回答。 */
  answerParts: UIPart[];
}

export function isTextPart(part: UIPart | undefined | null): part is UITextPart {
  return part?.type === 'text';
}

export function isReasoningPart(part: UIPart | undefined | null): part is UIReasoningPart {
  return part?.type === 'reasoning';
}

export function isToolCallPart(part: UIPart | undefined | null): part is UIToolCallPart {
  return part?.type === 'tool-call';
}

export function isImagePart(part: UIPart | undefined | null): part is UIImagePart {
  return part?.type === 'image';
}

/** 拼装一组 part 的文本。 */
export function getTextOfParts(parts: UIPart[]): string {
  return parts
    .filter(isTextPart)
    .map(part => part.text)
    .join('');
}

/** 取出 trace 内的助手消息。 */
export function traceAssistantMessages(trace: ChatTrace): UIMessageAssistant[] {
  return trace.items.filter((item): item is UIMessageAssistant => item.kind === 'assistant');
}

/** 取出 trace 内的工具结果。 */
export function traceToolResults(trace: ChatTrace): UIMessageToolResult[] {
  return trace.items.filter((item): item is UIMessageToolResult => item.kind === 'tool-result');
}

/** trace 内助手消息的正文。 */
export function getAssistantText(trace: ChatTrace): string {
  return traceAssistantMessages(trace)
    .map(message => getTextOfParts(message.parts))
    .filter(Boolean)
    .join('\n\n');
}

/**
 * 把 assistant 消息拆成过程与最终回答。
 *
 * 最后一个非 text part 是边界：它之前的 part（思考、工具调用、工具调用前的过渡文本）
 * 都属于过程；它之后如果还有 text，才是这一轮的最终回答。没有非 text part 时整条消息
 * 都是回答；最后一个非 text part 之后没有 text 时整条消息都是过程，避免把工具调用前的
 * 过渡文本误当成最终答案。
 *
 * @param parts assistant 消息的展示块，按发生顺序排列
 * @returns 过程片段与回答片段；两个片段都保持原 part 顺序
 */
export function splitAssistantParts(parts: UIPart[]): SplitAssistantParts {
  let answerStart = -1;
  let hasNonText = false;

  for (let index = parts.length - 1; index >= 0; index -= 1) {
    if (parts[index].type === 'text') continue;

    hasNonText = true;
    for (let next = index + 1; next < parts.length; next += 1) {
      if (parts[next].type === 'text') {
        answerStart = next;
        break;
      }
    }
    break;
  }

  if (answerStart < 0) {
    return hasNonText
      ? { processParts: parts, answerParts: [] }
      : { processParts: [], answerParts: parts };
  }

  return {
    processParts: parts.slice(0, answerStart),
    answerParts: parts.slice(answerStart),
  };
}

/** trace 内最后一条带最终回答正文的助手消息。 */
export function findTraceAnswer(trace: ChatTrace): UIMessageAssistant | undefined {
  const assistants = traceAssistantMessages(trace);
  for (let index = assistants.length - 1; index >= 0; index -= 1) {
    if (splitAssistantParts(assistants[index].parts).answerParts.length > 0) {
      return assistants[index];
    }
  }
  return undefined;
}

/** trace 里是否有可渲染内容。 */
export function traceHasContent(trace: ChatTrace): boolean {
  if (trace.user && trace.user.parts.length > 0) return true;
  return trace.items.some(item => {
    if (item.kind === 'notice') return true;
    if (item.kind === 'tool-result') return true;
    return item.parts.length > 0;
  });
}

/** trace 的工具调用对应的结果。 */
export function toolResultsByCallId(trace: ChatTrace): Map<string, UIMessageToolResult> {
  return new Map(traceToolResults(trace).map(result => [result.toolCallId, result]));
}

/**
 * trace 的 fork run id。
 *
 * 只有已经落了 run_end 的非运行 trace 才能作为 fork 源；没有 run_end 的旧日志不可 fork。
 */
export function forkRunIdOfTrace(trace: ChatTrace): string | undefined {
  if (trace.status === 'running') return undefined;
  if (!trace.forkEventId) return undefined;
  return trace.id;
}

/** 最新可 fork 的 run id：从后往前跳过运行中 / 没有 run_end 的 trace。 */
export function latestForkRunId(traces: ChatTrace[]): string | undefined {
  for (let i = traces.length - 1; i >= 0; i--) {
    const runId = forkRunIdOfTrace(traces[i]);
    if (runId) return runId;
  }
  return undefined;
}

/** 该 trace 的耗时（毫秒）。 */
export function traceDurationMs(trace: ChatTrace): number | undefined {
  if (trace.startedAt === undefined || trace.endedAt === undefined) return undefined;
  return Math.max(0, trace.endedAt - trace.startedAt);
}

/** 把毫秒格式化成秒；不足一秒按一秒计。 */
export function formatSeconds(durationMs: number): string {
  return `${Math.max(1, Math.round(durationMs / 1000))} 秒`;
}

/** 把已完成 trace 的耗时格式化成秒。 */
export function formatTraceDuration(trace: ChatTrace): string | undefined {
  const duration = traceDurationMs(trace);
  return duration === undefined ? undefined : formatSeconds(duration);
}
