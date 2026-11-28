import { cn } from '@/lib/utils';
import { memo, useMemo, type ReactNode } from 'react';
import { Wrench } from 'lucide-react';
import { Markdown } from '@/components/chat/markdown/Markdown';
import { ToolRowBase } from '../tools/ToolRowBase';
import { FlashcardToolRow } from '@/components/chat/tools/FlashcardToolRow';
import { TOOL_PRESENTATION } from '@/components/chat/tools/tool-presentation';
import {
  isFlashcardWriteTool,
  parseFlashcardChange,
} from '@/components/chat/tools/FlashcardChangeView';
import { ReasoningBlock } from './ReasoningBlock';
import type {
  UIMessageAssistant,
  UIMessageToolResult,
  UIPart,
  UIToolCallPart,
} from '@/types/chat-view';
import { isReasoningPart, isTextPart, isToolCallPart } from '@/utils/chat-view-util';

const TOOL_RESULT_MAX_PREVIEW = 400;

/** 尝试将字符串解析为 JSON，失败返回 null */
function tryParseJson(input: string): unknown {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/** 等宽正文：能解析成 JSON 就格式化，否则原样 */
function toMonoText(raw: string): string {
  const parsed = tryParseJson(raw);
  return parsed === null ? raw : JSON.stringify(parsed, null, 2);
}

/** 行摘要的最大字符数，超长时截断避免撑爆单行。 */
const MAX_SUMMARY_LENGTH = 80;

/**
 * 读取入参里被显式声明的那个字段作为行摘要。
 * 字段缺失或不是字符串时返回 undefined——不做任何猜测，宁可没有摘要。
 */
function readSummaryField(raw: string, field: string): string | undefined {
  const parsed = tryParseJson(raw);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const value = (parsed as Record<string, unknown>)[field];
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > MAX_SUMMARY_LENGTH ? `${text.slice(0, MAX_SUMMARY_LENGTH)}…` : text;
}

/** 用户主动中止时显示的提示 */
function AbortNotice() {
  return (
    <div className="flex w-fit items-center gap-1.5 rounded-md border border-stroke-4 bg-surface-2 px-2.5 py-1 text-xs text-muted-foreground">
      <span>输出已停止</span>
    </div>
  );
}

/** 流式响应发生错误时显示的提示 */
function ErrorNotice({ errorText }: { errorText: string }) {
  return (
    <div className="w-fit max-w-full rounded-lg border border-danger-border bg-danger-surface px-4 py-2.5 text-sm whitespace-pre-wrap break-words text-destructive">
      {errorText}
    </div>
  );
}

/** 工具输出正文：超长截断，其余按 JSON 格式化 */
function toOutputText(result: UIMessageToolResult): string {
  if (result.output.length > TOOL_RESULT_MAX_PREVIEW) {
    return `${result.output.slice(0, TOOL_RESULT_MAX_PREVIEW)}\n…`;
  }
  return toMonoText(result.output);
}

/**
 * 工具调用 + 工具结果合并成一行：
 * 标题与摘要都取自渲染层的展示表，未登记的工具回退显示原始工具名；
 * 展开后是等宽正文（上为入参、下为输出）。
 */
function ToolCallRow({
  toolCall,
  toolResult,
}: {
  toolCall: UIToolCallPart;
  toolResult?: UIMessageToolResult;
}) {
  const isPending = !toolResult;
  const isError = toolResult ? !toolResult.success : false;
  const inputText = toMonoText(toolCall.input);
  // 标题与摘要都来自展示表；未登记的工具只显示原始工具名，不显示摘要
  const presentation = TOOL_PRESENTATION[toolCall.toolName];
  const label = presentation?.label ?? toolCall.toolName;
  const detail = presentation?.summaryFrom
    ? readSummaryField(toolCall.input, presentation.summaryFrom)
    : undefined;

  return (
    // min-w-0 避免 flex item 默认 min-width: auto 在父容器被压窄时把行撑成不可收缩
    <div className="min-w-0">
      <ToolRowBase
        icon={<Wrench className="size-3" />}
        shimmerLabel={label}
        completeLabel={label}
        isAnimating={isPending}
        detail={detail}
        trailingContent={
          isError ? <span className="shrink-0 text-destructive">error</span> : undefined
        }
        expandable
      >
        <div className="overflow-hidden rounded-md border border-stroke-3 bg-surface-2">
          {inputText && (
            <div className="border-b border-stroke-3 px-2.5 py-1.5">
              <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-[16px]">
                {inputText}
              </pre>
            </div>
          )}
          <div className="bg-background px-2.5 py-1.5">
            {isPending ? (
              <span className="font-mono text-xs leading-[16px] text-muted-foreground">
                等待工具输出…
              </span>
            ) : (
              <pre
                className={cn(
                  'max-h-40 overflow-x-auto overflow-y-auto whitespace-pre-wrap break-all font-mono text-xs leading-[16px]',
                  isError && 'text-destructive'
                )}
              >
                {isError ? toolResult.output : toOutputText(toolResult)}
              </pre>
            )}
          </div>
        </div>
      </ToolRowBase>
    </div>
  );
}

/**
 * 按工具类型选择渲染方式：闪卡写入工具用富内容展示改动，
 * 其余情况（含运行中、失败、以及旧日志里没有 details 的记录）走通用工具行。
 */
function renderToolRow(
  key: string,
  toolCall: UIToolCallPart,
  toolResult?: UIMessageToolResult
): ReactNode {
  const change =
    toolResult && isFlashcardWriteTool(toolCall.toolName)
      ? parseFlashcardChange(toolResult.details)
      : null;

  return change ? (
    <FlashcardToolRow key={key} change={change} />
  ) : (
    <ToolCallRow key={key} toolCall={toolCall} toolResult={toolResult} />
  );
}

/** 渲染一条没有对应 tool-call 的孤儿工具结果。 */
export function ToolResultOnlyRow({ result }: { result: UIMessageToolResult }) {
  return renderToolRow(
    result.id,
    {
      type: 'tool-call',
      toolCallId: result.toolCallId,
      toolName: result.toolName,
      input: '',
    },
    result
  );
}

/**
 * 渲染一条 assistant 消息的 parts 与终态提示。
 *
 * 调用方可以传入 parts 子集：trace 渲染会把同一消息拆成过程片段和回答片段，
 * 两个片段都必须保留 message.id，才能复用工具调用结果与稳定的 key。
 */
export const AssistantParts = memo(function AssistantParts({
  message,
  parts = message.parts,
  toolResults,
  raw = false,
  showStatus = true,
}: {
  message: UIMessageAssistant;
  /** 要渲染的 parts；省略时渲染整条消息，传入子集时由调用方保证顺序 */
  parts?: UIPart[];
  /** key = toolCallId */
  toolResults: ReadonlyMap<string, UIMessageToolResult>;
  /** 为 true 时 text part 按原始 Markdown 文本展示，工具调用与推理块不受影响 */
  raw?: boolean;
  /** 为 false 时不渲染 abort / error 终态提示；过程片段不应重复显示 trace 级状态 */
  showStatus?: boolean;
}) {
  const elements = useMemo(() => {
    const elems: ReactNode[] = [];
    parts.forEach((part, index) => {
      const key = `${message.id}-part-${index}`;

      if (isTextPart(part)) {
        if (!part.text) return;
        elems.push(
          <div key={key} className="group/assistant-text text-body-lg">
            <Markdown
              content={part.text}
              className="leading-relaxed [&_p]:leading-relaxed"
              isStreaming={part.state === 'streaming'}
              raw={raw}
            />
          </div>
        );
        return;
      }

      if (isReasoningPart(part)) {
        elems.push(<ReasoningBlock key={key} part={part} />);
        return;
      }

      if (isToolCallPart(part)) {
        elems.push(renderToolRow(key, part, toolResults.get(part.toolCallId)));
      }
    });

    if (showStatus && message.status === 'aborted') {
      elems.push(<AbortNotice key={`${message.id}-aborted`} />);
    } else if (showStatus && message.status === 'error') {
      elems.push(
        <ErrorNotice
          key={`${message.id}-error`}
          errorText={message.errorMessage || '模型调用失败'}
        />
      );
    }

    return elems;
  }, [message, parts, raw, showStatus, toolResults]);

  if (elements.length === 0) return null;

  return <div className="group/assistant-turn flex min-w-0 flex-col gap-3">{elements}</div>;
});
