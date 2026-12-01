import { type ComponentType, type ReactNode, memo } from 'react';
import type { ForkBranchTarget } from '@shared/api/chat-api';
import type { ChatTrace, UIMessage, UIMessageToolResult, UIMessageUser } from '@/types/chat-view';
import {
  findTraceAnswer,
  forkEntryIdOfTrace,
  getAssistantText,
  getTextOfParts,
  splitAssistantParts,
  toolResultsByCallId,
  traceAssistantMessages,
  traceToolResults,
} from '@/utils/chat-view-util';
import { AssistantParts, ToolResultOnlyRow } from './AssistantParts';
import { ContextMessage } from './ContextMessage';
import { FlashcardChangesBlock } from './FlashcardChangesBlock';
import { MessageToolbar, formatTimestamp } from './MessageToolbar';
import { TraceNotice } from './TraceNotice';
import { TraceProcess } from './TraceProcess';
import { TraceUsage } from './TraceUsage';

export type TraceItemProps = {
  trace: ChatTrace;
  isLastTrace: boolean;
  isStreaming: boolean;
  activeCopyId: string | null;
  isRaw: boolean;
  processOpen: boolean;
  onToggleProcess: (traceId: string, open: boolean) => void;
  onCopy: (id: string) => void;
  onToggleRaw: (traceId: string) => void;
  onFork: ((entryId: string, target: ForkBranchTarget) => void) | undefined;
  UserMessageComponent: ComponentType<{
    message: UIMessageUser;
    className?: string;
    enableImagePreview?: boolean;
  }>;
  enableImagePreview: boolean;
  userClassName?: string;
};

function usedToolCallIds(trace: ChatTrace): Set<string> {
  const ids = new Set<string>();
  for (const message of traceAssistantMessages(trace)) {
    for (const part of message.parts) {
      if (part.type === 'tool-call') ids.add(part.toolCallId);
    }
  }
  return ids;
}

function renderProcessItem(
  item: UIMessage,
  toolResults: ReadonlyMap<string, UIMessageToolResult>,
  usedCalls: Set<string>,
  rawTargetId: string | undefined,
  isRaw: boolean
): ReactNode {
  if (item.kind === 'assistant') {
    return (
      <AssistantParts
        key={item.id}
        message={item}
        toolResults={toolResults}
        raw={isRaw && item.id === rawTargetId}
      />
    );
  }
  if (item.kind === 'tool-result') {
    // 有对应 tool-call 的结果已经由 AssistantParts 合并渲染
    if (usedCalls.has(item.toolCallId)) return null;
    return <ToolResultOnlyRow key={item.id} result={item} />;
  }
  if (item.kind === 'context') {
    return <ContextMessage key={item.id} message={item} />;
  }
  if (item.kind === 'notice') {
    return <TraceNotice key={item.id} notice={item} />;
  }
  return null;
}

/** 一条 trace：用户消息 + 可折叠过程 + 最终回答 + 回答后提示。 */
export const TraceItem = memo(function TraceItem({
  trace,
  isLastTrace,
  isStreaming,
  activeCopyId,
  isRaw,
  processOpen,
  onToggleProcess,
  onCopy,
  onToggleRaw,
  onFork,
  UserMessageComponent,
  enableImagePreview,
  userClassName,
}: TraceItemProps) {
  const isTraceStreaming = isStreaming && isLastTrace;
  const user = trace.user;
  const userText = user ? getTextOfParts(user.parts) : '';
  const userTimestamp = user ? formatTimestamp(new Date(user.timestamp)) : undefined;
  const userCopyKey = user ? `user-${user.id}` : '';
  const answer = findTraceAnswer(trace);
  const answerIndex = answer ? trace.items.indexOf(answer) : -1;
  const processItems = answerIndex >= 0 ? trace.items.slice(0, answerIndex) : trace.items;
  const postAnswerItems = answerIndex >= 0 ? trace.items.slice(answerIndex + 1) : [];
  const assistantMessages = traceAssistantMessages(trace);
  const allToolResults = traceToolResults(trace);
  const toolResults = toolResultsByCallId(trace);
  const usedCalls = usedToolCallIds(trace);
  const assistantText = getAssistantText(trace);
  const showAssistantToolbar = Boolean(assistantText.trim()) && !isTraceStreaming;
  const assistantCopyKey = user ? `assistant-${user.id}-all` : `assistant-${trace.id}-all`;
  const assistantCopyVisible = activeCopyId === assistantCopyKey;
  const forkEntryId = forkEntryIdOfTrace(trace);

  // 最终回答可能和思考、工具调用挤在同一条 assistant 消息里。
  // 按 part 边界拆开后，回答之前的思考 / 工具调用要一起进过程区，正文才留在外面。
  const answerParts = answer ? splitAssistantParts(answer.parts) : undefined;
  const processContent = processItems.map(item =>
    renderProcessItem(item, toolResults, usedCalls, answer?.id, isRaw)
  );
  if (answer && answerParts && answerParts.processParts.length > 0) {
    processContent.push(
      <AssistantParts
        key={`${answer.id}-process`}
        message={answer}
        parts={answerParts.processParts}
        toolResults={toolResults}
        raw={isRaw}
        // 过程片段不重复渲染 trace 级的中止 / 错误提示
        showStatus={false}
      />
    );
  }
  const postContent = postAnswerItems.map(item =>
    renderProcessItem(item, toolResults, usedCalls, answer?.id, false)
  );

  return (
    <div className="mx-auto max-w-3xl px-4 pt-3 pb-6 space-y-2">
      {user && (
        <div className="group/user-message">
          <UserMessageComponent
            message={user}
            className={userClassName}
            enableImagePreview={enableImagePreview}
          />
          {userText && (
            <MessageToolbar
              text={userText}
              timestamp={userTimestamp}
              heightClass="h-[28px]"
              hoverClass="group-hover/user-message:opacity-100 group-hover/user-message:pointer-events-auto"
              isVisible={activeCopyId === userCopyKey}
              alignClass="justify-end"
              onCopied={() => onCopy(userCopyKey)}
            />
          )}
        </div>
      )}

      <div className="group/assistant-trace">
        <div className="flex flex-col gap-3">
          <TraceProcess
            trace={trace}
            hasProcess={processItems.length > 0 || Boolean(answerParts?.processParts.length)}
            open={processOpen}
            onOpenChange={open => onToggleProcess(trace.id, open)}
          >
            {processContent}
          </TraceProcess>

          {answer && answerParts && answerParts.answerParts.length > 0 && (
            <AssistantParts
              message={answer}
              parts={answerParts.answerParts}
              toolResults={toolResults}
              raw={isRaw}
            />
          )}

          {postContent}
        </div>

        {!isTraceStreaming && (
          <div className="mt-2">
            <FlashcardChangesBlock results={allToolResults} />
          </div>
        )}

        <div className="mt-2 flex items-center gap-1.5">
          {!isTraceStreaming &&
          (showAssistantToolbar || assistantCopyVisible || forkEntryId !== undefined) ? (
            <MessageToolbar
              text={assistantText}
              heightClass="h-7"
              hoverClass="group-hover/assistant-trace:opacity-100 group-hover/assistant-trace:pointer-events-auto"
              isVisible={showAssistantToolbar ? assistantCopyVisible : true}
              alignClass="justify-start"
              onCopied={() => onCopy(assistantCopyKey)}
              rawMode={isRaw}
              onToggleRaw={assistantText.trim() ? () => onToggleRaw(trace.id) : undefined}
              onFork={
                onFork !== undefined && forkEntryId !== undefined
                  ? target => onFork(forkEntryId, target)
                  : undefined
              }
            />
          ) : null}
          {!isTraceStreaming && (
            <div className="ml-auto">
              <TraceUsage messages={assistantMessages} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
