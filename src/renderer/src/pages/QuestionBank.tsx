import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import type {
  QuestionDto,
  QuestionSetDto,
  QuestionSetSummaryDto,
} from '@shared/api/question-bank-api';
import { Button } from '@/components/ui/button';
import { QuestionSetEditorDialog } from '@/components/question-bank/QuestionSetEditorDialog';
import { QuestionDeleteDialog } from '@/components/question-bank/QuestionDeleteDialog';
import { QuestionSetDeleteDialog } from '@/components/question-bank/QuestionSetDeleteDialog';
import { QuestionEditorDialog } from '@/components/question-bank/QuestionEditorDialog';
import { QuestionGrid } from '@/components/question-bank/QuestionGrid';
import { QuestionGraphView } from '@/components/question-bank/QuestionGraphView';
import { QuestionSetSidebar } from '@/components/question-bank/QuestionSetSidebar';
import { QuestionSplitView } from '@/components/question-bank/QuestionSplitView';
import {
  EMPTY_QUESTION_FILTERS,
  buildTagTree,
  filterQuestions,
  type QuestionFilters,
} from '@/utils/question-bank-util';

const SIDEBAR_STORAGE_KEY = 'question-bank-sidebar-collapsed';

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** 题库首期页面：题目集导航、当前题目集网格、筛选和双栏查阅。 */
export function QuestionBank() {
  const [sets, setSets] = useState<QuestionSetSummaryDto[]>([]);
  const [setsLoading, setSetsLoading] = useState(true);
  const [setsError, setSetsError] = useState<string | null>(null);
  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuestionDto[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [filters, setFilters] = useState<QuestionFilters>({ ...EMPTY_QUESTION_FILTERS });
  const [view, setView] = useState<'grid' | 'detail' | 'graph'>('grid');
  const [graphReturnView, setGraphReturnView] = useState<'grid' | 'detail'>('grid');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [createSetOpen, setCreateSetOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<QuestionSetSummaryDto | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<QuestionDto | null>(null);
  const [sourceNames, setSourceNames] = useState<Record<string, string>>({});
  const [starPendingId, setStarPendingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QuestionDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteSetTarget, setDeleteSetTarget] = useState<QuestionSetSummaryDto | null>(null);
  const [deletingSet, setDeletingSet] = useState(false);

  const loadSets = useCallback(async (): Promise<void> => {
    setSetsLoading(true);
    setSetsError(null);
    try {
      const result = await window.api.questionBank.listSets();
      if (!result.success || !result.sets) {
        setSetsError(result.error ?? '加载题目集失败');
        setSetsLoading(false);
        return;
      }
      setSets(result.sets);
      setSetsLoading(false);
      setReloadNonce(previous => previous + 1);
      setActiveSetId(previous => {
        if (previous && result.sets!.some(set => set.id === previous)) return previous;
        return result.sets![0]?.id ?? null;
      });
    } catch (error) {
      setSetsError(error instanceof Error ? error.message : '加载题目集失败');
      setSetsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSets(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSets]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setQuestionsError(null);
      if (!activeSetId) {
        setQuestions([]);
        setQuestionsLoading(false);
        return;
      }
      setQuestionsLoading(true);
      void window.api.questionBank
        .listQuestions(activeSetId)
        .then(result => {
          if (cancelled) return;
          if (!result.success || !result.questions) {
            setQuestions([]);
            setQuestionsError(result.error ?? '加载题目失败');
            setQuestionsLoading(false);
            return;
          }
          setQuestions(result.questions);
          setQuestionsLoading(false);
        })
        .catch(error => {
          if (cancelled) return;
          setQuestions([]);
          setQuestionsError(error instanceof Error ? error.message : '加载题目失败');
          setQuestionsLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeSetId, reloadNonce]);

  useEffect(() => {
    const ids = [
      ...new Set(questions.flatMap(question => question.sources.map(source => source.resourceId))),
    ];
    if (ids.length === 0) return;
    let cancelled = false;
    void Promise.all(
      ids.map(async id => {
        try {
          const resource = await window.api.library.getResource(id);
          return { id, name: resource.resource.name };
        } catch {
          return { id, name: '来源资料已失效' };
        }
      })
    ).then(entries => {
      if (cancelled) return;
      setSourceNames(Object.fromEntries(entries.map(entry => [entry.id, entry.name])));
    });
    return () => {
      cancelled = true;
    };
  }, [questions]);

  const activeSet = sets.find(set => set.id === activeSetId) ?? null;
  const tagTree = useMemo(() => buildTagTree(questions), [questions]);
  const filteredQuestions = useMemo(
    () => filterQuestions(questions, filters),
    [questions, filters]
  );
  const selectedQuestion = filteredQuestions.find(question => question.id === selectedId) ?? null;

  function toggleSidebar(): void {
    setSidebarCollapsed(previous => {
      const next = !previous;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // localStorage 不可用时只在当前会话生效。
      }
      return next;
    });
  }

  function resetViewState(): void {
    setFilters({ ...EMPTY_QUESTION_FILTERS });
    setView('grid');
    setSelectedId(null);
    setRevealedId(null);
  }

  function selectSet(setId: string): void {
    if (setId === activeSetId) {
      if (view !== 'grid') {
        setView('grid');
        setRevealedId(null);
      }
      return;
    }
    setActiveSetId(setId);
    setQuestions([]);
    setQuestionsLoading(true);
    resetViewState();
  }

  function handleSetCreated(set: QuestionSetDto): void {
    setSets(previous => [...previous, { ...set, questionCount: 0 }]);
    setActiveSetId(set.id);
    setQuestions([]);
    setQuestionsLoading(true);
    setReloadNonce(previous => previous + 1);
    resetViewState();
    toast.success('题目集已创建');
  }

  function handleSetUpdated(updatedSet: QuestionSetDto): void {
    setSets(previous =>
      previous.map(set => (set.id === updatedSet.id ? { ...set, ...updatedSet } : set))
    );
    toast.success('题目集已更新');
  }

  function requestDeleteSet(set: QuestionSetSummaryDto): void {
    if (set.questionCount > 0) {
      toast.error('题目集内还有题目，请先清空题目。');
      return;
    }
    if (!deletingSet) setDeleteSetTarget(set);
  }

  async function handleConfirmDeleteSet(): Promise<void> {
    if (!deleteSetTarget || deletingSet) return;
    setDeletingSet(true);
    try {
      const result = await window.api.questionBank.deleteSet({ id: deleteSetTarget.id });
      if (!result.success) {
        toast.error(result.error ?? '删除题目集失败');
        return;
      }
      const deleted = deleteSetTarget;
      const remaining = sets.filter(set => set.id !== deleted.id);
      setSets(remaining);
      if (activeSetId === deleted.id) {
        setActiveSetId(remaining[0]?.id ?? null);
        setQuestions([]);
        setQuestionsLoading(true);
        resetViewState();
      }
      setDeleteSetTarget(null);
      toast.success('题目集已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除题目集失败');
    } finally {
      setDeletingSet(false);
    }
  }

  function openQuestion(questionId: string): void {
    setSelectedId(questionId);
    setRevealedId(null);
    setView('detail');
  }

  function openGraph(from: 'grid' | 'detail'): void {
    setGraphReturnView(from);
    setView('graph');
  }

  function handleBackFromGraph(): void {
    setView(graphReturnView);
  }

  function handleOpenQuestionFromGraph(questionId: string): void {
    if (!questions.some(question => question.id === questionId)) return;
    if (!filteredQuestions.some(question => question.id === questionId)) {
      setFilters({ ...EMPTY_QUESTION_FILTERS });
    }
    if (questionId !== selectedId) setRevealedId(null);
    setSelectedId(questionId);
    setView('detail');
  }

  function updateFilters(patch: Partial<QuestionFilters>): void {
    const next = { ...filters, ...patch };
    setFilters(next);
    if (view === 'detail') {
      const nextList = filterQuestions(questions, next);
      if (!nextList.some(question => question.id === selectedId)) {
        setSelectedId(nextList[0]?.id ?? null);
        setRevealedId(null);
      }
    }
  }

  function clearFilters(): void {
    updateFilters({ ...EMPTY_QUESTION_FILTERS });
  }

  function openCreateQuestionEditor(): void {
    setEditingQuestion(null);
    setEditorOpen(true);
  }

  function openEditQuestionEditor(question: QuestionDto): void {
    setEditingQuestion(question);
    setEditorOpen(true);
  }

  function handleQuestionCreated(question: QuestionDto): void {
    setSets(previous =>
      previous.map(set =>
        set.id === question.setId ? { ...set, questionCount: set.questionCount + 1 } : set
      )
    );
    setFilters({ ...EMPTY_QUESTION_FILTERS });
    setRevealedId(null);
    setSelectedId(question.id);
    setView('detail');
    if (question.setId === activeSetId) {
      setQuestions(previous =>
        [...previous, question].sort(
          (left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id)
        )
      );
    } else {
      setActiveSetId(question.setId);
      setQuestions([]);
      setQuestionsLoading(true);
      setView('grid');
      setSelectedId(null);
    }
    const setName = sets.find(set => set.id === question.setId)?.name ?? '题目集';
    toast.success(`题目已保存到「${setName}」`);
  }

  function handleQuestionUpdated(question: QuestionDto): void {
    const nextQuestions = questions.map(item => (item.id === question.id ? question : item));
    setQuestions(nextQuestions);
    if (view === 'detail' && selectedId === question.id) {
      const nextFiltered = filterQuestions(nextQuestions, filters);
      if (!nextFiltered.some(item => item.id === question.id)) {
        setSelectedId(nextFiltered[0]?.id ?? null);
        setRevealedId(null);
      }
    }
    toast.success('题目已更新');
  }

  function handleQuestionEditorSaved(question: QuestionDto): void {
    if (editingQuestion) {
      handleQuestionUpdated(question);
      return;
    }
    handleQuestionCreated(question);
  }

  function handleSelectQuestion(questionId: string): void {
    if (questionId !== selectedId) setRevealedId(null);
    setSelectedId(questionId);
  }

  function handleViewSimilarQuestion(questionId: string): void {
    if (!questions.some(question => question.id === questionId)) return;
    if (!filteredQuestions.some(question => question.id === questionId)) {
      setFilters({ ...EMPTY_QUESTION_FILTERS });
    }
    if (questionId !== selectedId) setRevealedId(null);
    setSelectedId(questionId);
  }

  function handleToggleAnswer(): void {
    if (!selectedId) return;
    setRevealedId(previous => (previous === selectedId ? null : selectedId));
  }

  function handleBack(): void {
    setView('grid');
    setRevealedId(null);
    setSelectedId(null);
  }

  async function handleToggleStar(question: QuestionDto): Promise<void> {
    if (starPendingId) return;
    setStarPendingId(question.id);
    try {
      const result = await window.api.questionBank.setQuestionStarred({
        id: question.id,
        starred: !question.starred,
      });
      if (!result.success || !result.question) {
        toast.error(result.error ?? '切换星标失败');
        return;
      }
      const updated = result.question;
      const nextQuestions = questions.map(item => (item.id === updated.id ? updated : item));
      setQuestions(nextQuestions);
      if (view === 'detail' && selectedId === updated.id) {
        const nextFiltered = filterQuestions(nextQuestions, filters);
        if (!nextFiltered.some(item => item.id === updated.id)) {
          setSelectedId(nextFiltered[0]?.id ?? null);
          setRevealedId(null);
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '切换星标失败');
    } finally {
      setStarPendingId(null);
    }
  }

  function requestDeleteQuestion(question: QuestionDto): void {
    if (!deleting) setDeleteTarget(question);
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const result = await window.api.questionBank.deleteQuestion({ id: deleteTarget.id });
      if (!result.success) {
        toast.error(result.error ?? '删除题目失败');
        return;
      }
      const deleted = deleteTarget;
      const nextQuestions = questions.filter(question => question.id !== deleted.id);
      setQuestions(nextQuestions);
      setSets(previous =>
        previous.map(set =>
          set.id === deleted.setId
            ? { ...set, questionCount: Math.max(0, set.questionCount - 1) }
            : set
        )
      );
      if (view === 'detail' && selectedId === deleted.id) {
        const deletedIndex = filteredQuestions.findIndex(question => question.id === deleted.id);
        const nextFiltered = filterQuestions(nextQuestions, filters);
        const nextSelected =
          nextFiltered[deletedIndex] ?? nextFiltered[deletedIndex - 1] ?? nextFiltered[0] ?? null;
        setSelectedId(nextSelected?.id ?? null);
        setRevealedId(null);
        if (!nextSelected) setView('grid');
      }
      setDeleteTarget(null);
      toast.success('题目已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除题目失败');
    } finally {
      setDeleting(false);
    }
  }

  let workspaceContent;

  if (setsLoading) {
    workspaceContent = (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border-stroke-3 bg-background text-sm text-ink-tertiary hairline">
        正在加载题库…
      </div>
    );
  } else if (setsError) {
    workspaceContent = (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-xl border-stroke-3 bg-background p-6 text-center hairline">
        <p className="text-sm text-danger-ink">{setsError}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadSets()}>
          <RefreshCw />
          重试
        </Button>
      </div>
    );
  } else if (!activeSet) {
    workspaceContent = (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-xl border-stroke-3 bg-background p-6 text-center hairline">
        <span className="flex size-11 items-center justify-center rounded-full bg-primary-surface text-primary">
          <BookOpen className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-body-lg font-medium">题库里还没有题目集</h1>
        <Button type="button" onClick={() => setCreateSetOpen(true)}>
          新建题目集
        </Button>
      </div>
    );
  } else if (view === 'graph') {
    workspaceContent = (
      <QuestionGraphView
        setId={activeSet.id}
        setName={activeSet.name}
        initialSelectedId={graphReturnView === 'detail' ? selectedId : null}
        onBack={handleBackFromGraph}
        onOpenQuestion={handleOpenQuestionFromGraph}
      />
    );
  } else if (view === 'grid') {
    workspaceContent = (
      <QuestionGrid
        set={activeSet}
        allQuestions={questions}
        filteredQuestions={filteredQuestions}
        tagTree={tagTree}
        filters={filters}
        loading={questionsLoading}
        error={questionsError}
        starPendingId={starPendingId}
        deleting={deleting}
        onFiltersChange={updateFilters}
        onClearFilters={clearFilters}
        onOpenQuestion={openQuestion}
        onToggleStar={question => void handleToggleStar(question)}
        onEditQuestion={openEditQuestionEditor}
        onDeleteQuestion={requestDeleteQuestion}
        onCreateQuestion={openCreateQuestionEditor}
        onOpenGraph={() => openGraph('grid')}
        onRetry={() => setReloadNonce(previous => previous + 1)}
      />
    );
  } else {
    workspaceContent = (
      <QuestionSplitView
        set={activeSet}
        questions={filteredQuestions}
        allQuestions={questions}
        selectedQuestion={selectedQuestion}
        revealed={revealedId === selectedQuestion?.id}
        tagTree={tagTree}
        filters={filters}
        sourceNames={sourceNames}
        starPendingId={starPendingId}
        deleting={deleting}
        onFiltersChange={updateFilters}
        onClearFilters={clearFilters}
        onSelectQuestion={handleSelectQuestion}
        onViewQuestion={handleViewSimilarQuestion}
        onToggleStar={question => void handleToggleStar(question)}
        onEditQuestion={openEditQuestionEditor}
        onDeleteQuestion={requestDeleteQuestion}
        onToggleAnswer={handleToggleAnswer}
        onBack={handleBack}
        onCreateQuestion={openCreateQuestionEditor}
        onOpenGraph={() => openGraph('detail')}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 gap-1 bg-accent p-1">
      <QuestionSetSidebar
        sets={sets}
        activeSetId={activeSetId}
        collapsed={sidebarCollapsed}
        loading={setsLoading}
        onSelect={selectSet}
        onCreate={() => setCreateSetOpen(true)}
        onEdit={setEditingSet}
        onDelete={requestDeleteSet}
        onToggleCollapse={toggleSidebar}
      />
      {workspaceContent}
      {createSetOpen && (
        <QuestionSetEditorDialog open onOpenChange={setCreateSetOpen} onSaved={handleSetCreated} />
      )}
      {editingSet && (
        <QuestionSetEditorDialog
          open
          set={editingSet}
          onOpenChange={nextOpen => {
            if (!nextOpen) setEditingSet(null);
          }}
          onSaved={handleSetUpdated}
        />
      )}
      {editorOpen && (
        <QuestionEditorDialog
          open
          sets={sets}
          defaultSetId={activeSetId}
          question={editingQuestion}
          onOpenChange={nextOpen => {
            setEditorOpen(nextOpen);
            if (!nextOpen) setEditingQuestion(null);
          }}
          onSaved={handleQuestionEditorSaved}
        />
      )}
      <QuestionSetDeleteDialog
        set={deleteSetTarget}
        deleting={deletingSet}
        onClose={() => {
          if (!deletingSet) setDeleteSetTarget(null);
        }}
        onConfirm={() => void handleConfirmDeleteSet()}
      />
      <QuestionDeleteDialog
        question={deleteTarget}
        deleting={deleting}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
