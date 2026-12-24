import { useEffect, useState, type FormEvent } from 'react';
import { Check, Plus, Star, X } from 'lucide-react';
import type {
  CreateQuestionRequest,
  QuestionChoiceOptionDto,
  QuestionDifficultyDto,
  QuestionDto,
  QuestionSetSummaryDto,
  QuestionTypeDto,
} from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SegmentedToggle } from '@/components/ui/segmented-toggle';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownEditor } from '@/components/MarkdownEditor';
import { cn } from '@/lib/utils';
import {
  DIFFICULTY_OPTIONS,
  QUESTION_TYPE_OPTIONS,
  parseTagInput,
} from '@/utils/question-bank-util';

const OPTION_KEYS = 'ABCDEFGH';
const DIFFICULTY_CHOICES: { value: QuestionDifficultyDto | 'none'; label: string }[] = [
  { value: 'none', label: '未标注' },
  ...DIFFICULTY_OPTIONS,
];
const TRUE_FALSE_OPTIONS = [
  { value: 'true', label: '正确' },
  { value: 'false', label: '错误' },
] as const;

interface SourceResource {
  id: string;
  label: string;
}

interface QuestionEditorDialogProps {
  open: boolean;
  sets: QuestionSetSummaryDto[];
  defaultSetId: string | null;
  /** 传入时编辑该题目；不传时新建题目。 */
  question?: QuestionDto | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (question: QuestionDto) => void;
}

function initialOptions(): QuestionChoiceOptionDto[] {
  return Array.from({ length: 4 }, (_, index) => ({
    key: OPTION_KEYS[index],
    text: '',
    correct: false,
  }));
}

interface QuestionEditorInitialValues {
  setId: string;
  type: QuestionTypeDto;
  stem: string;
  explanation: string;
  tags: string;
  difficulty: QuestionDifficultyDto | 'none';
  starred: boolean;
  options: QuestionChoiceOptionDto[];
  answerBool: boolean;
  blanksText: string;
  referenceAnswer: string;
  sourceId: string;
  sourceLocator: string;
}

function initialEditorValues(
  question: QuestionDto | null | undefined,
  sets: QuestionSetSummaryDto[],
  defaultSetId: string | null
): QuestionEditorInitialValues {
  let options = initialOptions();
  let answerBool = true;
  let blanksText = '';
  let referenceAnswer = '';
  if (question) {
    switch (question.type) {
      case 'single_choice':
      case 'multiple_choice':
        options = question.payload.options.map(option => ({ ...option }));
        break;
      case 'true_false':
        answerBool = question.payload.answerBool;
        break;
      case 'fill_blank':
        blanksText = question.payload.blanks.join('\n');
        break;
      case 'short_answer':
        referenceAnswer = question.payload.referenceAnswer;
        break;
    }
  }
  const firstSource = question?.sources[0];
  return {
    setId: question
      ? question.setId
      : defaultSetId && sets.some(set => set.id === defaultSetId)
        ? defaultSetId
        : (sets[0]?.id ?? ''),
    type: question?.type ?? 'single_choice',
    stem: question?.stem ?? '',
    explanation: question?.explanation ?? '',
    tags: question?.tags.join(', ') ?? '',
    difficulty: question?.difficulty ?? 'none',
    starred: question?.starred ?? false,
    options,
    answerBool,
    blanksText,
    referenceAnswer,
    sourceId: firstSource?.resourceId ?? 'none',
    sourceLocator: firstSource?.locator ?? '',
  };
}

async function listLibraryFiles(): Promise<SourceResource[]> {
  const files: SourceResource[] = [];
  async function walk(parentId: string | null, prefix: string): Promise<void> {
    const items = await window.api.library.listChildren({ parentId });
    for (const item of items) {
      if (item.kind === 'folder') {
        await walk(item.id, `${prefix}${item.name} / `);
      } else {
        files.push({ id: item.id, label: `${prefix}${item.name}` });
      }
    }
  }
  await walk(null, '');
  return files;
}

/** 新建或编辑题目对话框：按题型构造 payload，成功后交给父组件更新题目列表。 */
export function QuestionEditorDialog({
  open,
  sets,
  defaultSetId,
  question = null,
  onOpenChange,
  onSaved,
}: QuestionEditorDialogProps) {
  const initial = initialEditorValues(question, sets, defaultSetId);
  const [setId, setSetId] = useState(initial.setId);
  const [type, setType] = useState<QuestionTypeDto>(initial.type);
  const [stem, setStem] = useState(initial.stem);
  const [explanation, setExplanation] = useState(initial.explanation);
  const [tags, setTags] = useState(initial.tags);
  const [difficulty, setDifficulty] = useState<QuestionDifficultyDto | 'none'>(initial.difficulty);
  const [starred, setStarred] = useState(initial.starred);
  const [options, setOptions] = useState<QuestionChoiceOptionDto[]>(initial.options);
  const [answerBool, setAnswerBool] = useState(initial.answerBool);
  const [blanksText, setBlanksText] = useState(initial.blanksText);
  const [referenceAnswer, setReferenceAnswer] = useState(initial.referenceAnswer);
  const [sourceId, setSourceId] = useState(initial.sourceId);
  const [sourceLocator, setSourceLocator] = useState(initial.sourceLocator);
  const [sourceResources, setSourceResources] = useState<SourceResource[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listLibraryFiles()
      .then(files => {
        if (!cancelled) setSourceResources(files);
      })
      .catch(() => {
        if (!cancelled) setSourceResources([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  function changeType(next: QuestionTypeDto): void {
    setType(next);
    if (next === 'single_choice') {
      setOptions(previous => {
        let found = false;
        return previous.map(option => {
          if (!option.correct) return option;
          if (found) return { ...option, correct: false };
          found = true;
          return option;
        });
      });
    }
  }

  function markCorrect(index: number): void {
    setOptions(previous =>
      previous.map((option, optionIndex) => {
        if (type === 'single_choice') return { ...option, correct: optionIndex === index };
        return optionIndex === index ? { ...option, correct: !option.correct } : option;
      })
    );
  }

  function addOption(): void {
    setOptions(previous => {
      if (previous.length >= OPTION_KEYS.length) return previous;
      return [...previous, { key: OPTION_KEYS[previous.length], text: '', correct: false }];
    });
  }

  function removeOption(index: number): void {
    setOptions(previous => {
      if (previous.length <= 2) return previous;
      return previous
        .filter((_, optionIndex) => optionIndex !== index)
        .map((option, optionIndex) => ({ ...option, key: OPTION_KEYS[optionIndex] }));
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving) return;
    setSubmitError(null);
    if (!setId) {
      setSubmitError('请先选择题目集。');
      return;
    }

    const common = {
      setId,
      stem,
      explanation,
      difficulty: difficulty === 'none' ? null : difficulty,
      starred,
      tags: parseTagInput(tags),
      sources:
        sourceId !== 'none'
          ? [
              {
                resourceId: sourceId,
                ...(sourceLocator.trim() ? { locator: sourceLocator.trim() } : {}),
              },
            ]
          : [],
    };
    let request: CreateQuestionRequest;
    switch (type) {
      case 'single_choice':
      case 'multiple_choice':
        request = { ...common, type, payload: { options } };
        break;
      case 'true_false':
        request = { ...common, type, payload: { answerBool } };
        break;
      case 'fill_blank':
        request = {
          ...common,
          type,
          payload: {
            blanks: blanksText
              .split(/\r?\n/)
              .map(line => line.trim())
              .filter(Boolean),
          },
        };
        break;
      case 'short_answer':
        request = { ...common, type, payload: { referenceAnswer } };
        break;
    }

    setSaving(true);
    try {
      const result = question
        ? await window.api.questionBank.updateQuestion({ ...request, id: question.id })
        : await window.api.questionBank.createQuestion(request);
      if (!result.success || !result.question) {
        setSubmitError(result.error ?? '保存题目失败');
        return;
      }
      onSaved(result.question);
      onOpenChange(false);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '保存题目失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!saving) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex h-[calc(100%-4rem)] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={handleSubmit}
          onInput={() => {
            if (submitError) setSubmitError(null);
          }}
        >
          <DialogHeader className="shrink-0 border-b border-stroke-2 px-6 pt-5 pr-14 pb-4">
            <DialogTitle>{question ? '编辑题目' : '手动录入题目'}</DialogTitle>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 [scrollbar-gutter:stable]">
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  所属题目集
                  <Select value={setId} onValueChange={setSetId} disabled={question !== null}>
                    <SelectTrigger className="w-full" aria-label="所属题目集">
                      <SelectValue placeholder="选择题目集" />
                    </SelectTrigger>
                    <SelectContent
                      position="popper"
                      align="start"
                      className="z-popover w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]"
                    >
                      {sets.map(set => (
                        <SelectItem key={set.id} value={set.id} className="cursor-pointer">
                          {set.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  <span>题型</span>
                  <SegmentedToggle
                    value={type}
                    options={QUESTION_TYPE_OPTIONS}
                    onChange={changeType}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">
                  题干
                  <span className="ml-1.5 text-xs font-normal text-ink-tertiary">
                    支持 Markdown；填空题用 {'{{1}}'}、{'{{2}}'} 标记空位
                  </span>
                </span>
                <MarkdownEditor
                  value={stem}
                  onChange={setStem}
                  placeholder="输入题目内容…"
                  minHeightClassName="min-h-32"
                />
              </div>

              {(type === 'single_choice' || type === 'multiple_choice') && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1.5 text-sm font-medium">
                    选项与正确答案
                    <span className="ml-1.5 text-xs font-normal text-ink-tertiary">
                      {type === 'single_choice' ? '选择一个正确项' : '可选多个正确项'}
                    </span>
                  </legend>
                  {options.map((option, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        aria-label={`选项 ${index + 1} 标识`}
                        value={option.key}
                        onChange={event =>
                          setOptions(previous =>
                            previous.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, key: event.target.value } : item
                            )
                          )
                        }
                        className="w-12 shrink-0 text-center"
                      />
                      <Input
                        aria-label={`选项 ${option.key} 内容`}
                        value={option.text}
                        onChange={event =>
                          setOptions(previous =>
                            previous.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, text: event.target.value } : item
                            )
                          )
                        }
                        placeholder={`选项 ${option.key}`}
                      />
                      <Button
                        type="button"
                        variant={option.correct ? 'solid' : 'outline'}
                        size="md"
                        className="w-20 shrink-0"
                        aria-label={
                          option.correct
                            ? `取消选项 ${option.key} 的正确答案`
                            : `将选项 ${option.key} 设为正确答案`
                        }
                        aria-pressed={option.correct}
                        title={option.correct ? '正确答案' : '设为正确答案'}
                        onClick={() => markCorrect(index)}
                      >
                        {option.correct && <Check />}
                        {option.correct ? '正确' : '设为正确'}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="md"
                        icon
                        aria-label={`删除选项 ${option.key}`}
                        disabled={options.length <= 2}
                        onClick={() => removeOption(index)}
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={options.length >= OPTION_KEYS.length}
                      onClick={addOption}
                    >
                      <Plus />
                      添加选项
                    </Button>
                  </div>
                </fieldset>
              )}

              {type === 'true_false' && (
                <div className="flex flex-col gap-2 text-sm font-medium">
                  <span>正确答案</span>
                  <SegmentedToggle
                    value={answerBool ? 'true' : 'false'}
                    options={TRUE_FALSE_OPTIONS}
                    onChange={value => setAnswerBool(value === 'true')}
                  />
                </div>
              )}

              {type === 'fill_blank' && (
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  每个空位的答案
                  <span className="text-xs font-normal text-ink-tertiary">
                    每行一个答案，按题干中的空位顺序填写
                  </span>
                  <Textarea
                    value={blanksText}
                    onChange={event => setBlanksText(event.target.value)}
                    rows={3}
                    placeholder={'降低\n升高'}
                    className="bg-background"
                    aria-label="每个空位的答案"
                  />
                </div>
              )}

              {type === 'short_answer' && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">参考答案</span>
                  <MarkdownEditor
                    value={referenceAnswer}
                    onChange={setReferenceAnswer}
                    placeholder="输入简答题参考答案…"
                    minHeightClassName="min-h-32"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5 text-sm font-medium">
                解析
                <span className="text-xs font-normal text-ink-tertiary">可选，支持 Markdown</span>
                <Textarea
                  value={explanation}
                  onChange={event => setExplanation(event.target.value)}
                  rows={3}
                  placeholder="补充解题思路、易错点或知识依据…"
                  className="bg-background"
                  aria-label="解析"
                />
              </div>

              <div className="flex flex-col gap-1.5 text-sm font-medium">
                标签
                <span className="text-xs font-normal text-ink-tertiary">
                  用 :: 分层，逗号分隔多个完整路径
                </span>
                <Input
                  value={tags}
                  onChange={event => setTags(event.target.value)}
                  placeholder="模型评估::过拟合, 模型基础::正则化"
                  aria-label="标签"
                />
              </div>

              <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  <span>难度</span>
                  <SegmentedToggle
                    value={difficulty}
                    options={DIFFICULTY_CHOICES}
                    onChange={setDifficulty}
                  />
                </div>
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  <span>星标</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    pressed={starred}
                    aria-pressed={starred}
                    aria-label={starred ? '已加星标，点击取消' : '加星标'}
                    onClick={() => setStarred(previous => !previous)}
                  >
                    <Star className={cn(starred && 'fill-warn-ink text-warn-ink')} />
                    {starred ? '已加星标' : '加星标'}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  来源资料
                  <Select value={sourceId} onValueChange={setSourceId}>
                    <SelectTrigger className="w-full" aria-label="来源资料">
                      <SelectValue placeholder="不关联来源资料" />
                    </SelectTrigger>
                    <SelectContent
                      position="popper"
                      align="start"
                      className="z-popover w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]"
                    >
                      <SelectItem value="none" className="cursor-pointer">
                        不关联来源资料
                      </SelectItem>
                      {sourceResources.map(resource => (
                        <SelectItem
                          key={resource.id}
                          value={resource.id}
                          className="cursor-pointer"
                        >
                          {resource.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5 text-sm font-medium">
                  来源位置
                  <span className="text-xs font-normal text-ink-tertiary">可选，如章节或页码</span>
                  <Input
                    value={sourceLocator}
                    onChange={event => setSourceLocator(event.target.value)}
                    disabled={sourceId === 'none'}
                    placeholder="第 2 章 · 模型评估"
                    aria-label="来源位置"
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="shrink-0 border-t border-stroke-2 px-6 py-4">
            {submitError && (
              <p role="alert" className="mr-auto self-center text-sm text-danger-ink">
                {submitError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={saving || !setId}>
                {saving ? '正在保存…' : question ? '保存修改' : '保存题目'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
