import { BookOpen, Check, Eye, EyeOff } from 'lucide-react';
import type { QuestionDto } from '@shared/api/question-bank-api';
import { Markdown } from '@/components/chat/markdown/Markdown';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { displayStem, sourceName } from '@/utils/question-bank-util';
import { QuestionDifficulty, QuestionTypeBadge } from './QuestionMeta';
import { QuestionSimilarSection } from './QuestionSimilarSection';

interface QuestionDetailProps {
  question: QuestionDto;
  revealed: boolean;
  sourceNames: Record<string, string>;
  allQuestions: QuestionDto[];
  starPendingId: string | null;
  onToggleAnswer: () => void;
  onViewQuestion: (questionId: string) => void;
  onToggleStar: (question: QuestionDto) => void;
}

function ChoiceOptions({ question, revealed }: { question: QuestionDto; revealed: boolean }) {
  if (question.type !== 'single_choice' && question.type !== 'multiple_choice') return null;

  return (
    <ul className="flex flex-col gap-2" aria-label="选项">
      {question.payload.options.map(option => {
        const correct = revealed && option.correct;
        return (
          <li
            key={option.key}
            className={cn(
              'flex items-start gap-3 rounded-lg border px-4 py-3 text-body',
              correct
                ? 'border-success-border bg-success-surface text-success-ink'
                : 'border-stroke-3 bg-card text-foreground'
            )}
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                correct
                  ? 'bg-success-ink text-primary-foreground'
                  : 'bg-surface-2 text-ink-secondary'
              )}
              aria-hidden="true"
            >
              {option.key}
            </span>
            <div className="min-w-0 flex-1 [&_.chat-markdown]:text-inherit">
              <Markdown content={option.text} />
            </div>
            {correct && (
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium">
                <Check className="size-3.5" aria-hidden="true" />
                正确答案
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AnswerContent({ question }: { question: QuestionDto }) {
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice': {
      const correct = question.payload.options.filter(option => option.correct);
      return (
        <div className="flex flex-col gap-1.5">
          <div className="text-sm font-medium">
            正确答案：{correct.map(option => option.key).join('、') || '未设置'}
          </div>
          {correct.map(option => (
            <div key={option.key} className="text-body text-ink-secondary">
              <span className="font-medium text-foreground">{option.key}.</span> {option.text}
            </div>
          ))}
        </div>
      );
    }
    case 'true_false':
      return (
        <div className="text-sm font-medium">
          正确答案：{question.payload.answerBool ? '正确' : '错误'}
        </div>
      );
    case 'fill_blank':
      return (
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-body">
          {question.payload.blanks.map((blank, index) => (
            <li key={index}>{blank}</li>
          ))}
        </ol>
      );
    case 'short_answer':
      return <Markdown content={question.payload.referenceAnswer} />;
  }
}

/** 题目详情：默认只展示题面；答案和解析展开后才出现，切换题目由父组件重置。 */
export function QuestionDetail({
  question,
  revealed,
  sourceNames,
  allQuestions,
  starPendingId,
  onToggleAnswer,
  onViewQuestion,
  onToggleStar,
}: QuestionDetailProps) {
  return (
    <article className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <QuestionTypeBadge type={question.type} />
        <QuestionDifficulty difficulty={question.difficulty} />
        {question.tags.length > 0 && (
          <>
            <span className="mx-1 h-4 w-px bg-stroke-3" aria-hidden="true" />
            {question.tags.map(tag => (
              <span
                key={tag}
                className="rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-ink-secondary"
                title={tag}
              >
                #{tag}
              </span>
            ))}
          </>
        )}
      </div>

      <div className="rounded-xl border border-stroke-3 bg-card px-6 py-5">
        <Markdown content={displayStem(question)} />
      </div>

      <ChoiceOptions question={question} revealed={revealed} />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant={revealed ? 'outline' : 'solid'}
          onClick={onToggleAnswer}
          aria-expanded={revealed}
        >
          {revealed ? <EyeOff /> : <Eye />}
          {revealed ? '收起答案与解析' : '查看答案与解析'}
        </Button>
      </div>

      {revealed && (
        <div className="flex flex-col gap-5 rounded-xl border border-stroke-3 bg-surface-1 p-5">
          <section aria-label="正确答案">
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-tertiary">正确答案</h2>
            <AnswerContent question={question} />
          </section>
          <section aria-label="解析" className="border-t border-stroke-2 pt-4">
            <h2 className="mb-2 text-xs font-semibold tracking-wide text-ink-tertiary">解析</h2>
            {question.explanation ? (
              <Markdown content={question.explanation} />
            ) : (
              <p className="text-body text-ink-tertiary">这道题还没有解析。</p>
            )}
          </section>
        </div>
      )}

      <footer className="flex flex-wrap items-start justify-between gap-3 border-t border-stroke-2 pt-4 text-xs text-ink-tertiary">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <BookOpen className="size-3.5" aria-hidden="true" />
            来源资料
          </span>
          {question.sources.length > 0 ? (
            question.sources.map((source, index) => (
              <span key={`${source.resourceId}-${index}`} className="text-ink-secondary">
                {sourceName(source.resourceId, sourceNames)}
                {source.locator ? (
                  <span className="text-ink-tertiary"> · {source.locator}</span>
                ) : null}
              </span>
            ))
          ) : (
            <span>未关联来源资料</span>
          )}
        </div>
        <span className="shrink-0">
          更新于 {new Date(question.updatedAt).toLocaleDateString('zh-CN')}
        </span>
      </footer>

      <QuestionSimilarSection
        key={question.id}
        question={question}
        allQuestions={allQuestions}
        starPendingId={starPendingId}
        onViewQuestion={onViewQuestion}
        onToggleStar={onToggleStar}
      />
    </article>
  );
}
