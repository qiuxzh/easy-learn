import { Search, Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  DIFFICULTY_OPTIONS,
  QUESTION_TYPE_OPTIONS,
  hasActiveFilters,
  type QuestionFilters,
  type QuestionTagTreeNode,
} from '@/utils/question-bank-util';
import { TagFilter } from './TagFilter';

interface QuestionFilterBarProps {
  filters: QuestionFilters;
  tagTree: QuestionTagTreeNode[];
  compact?: boolean;
  onChange: (patch: Partial<QuestionFilters>) => void;
  onClear: () => void;
}

/** 当前题目集内的搜索、星标、题型、标签与难度筛选。 */
export function QuestionFilterBar({
  filters,
  tagTree,
  compact = false,
  onChange,
  onClear,
}: QuestionFilterBarProps) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2', compact && 'gap-y-1.5')}>
      <div className={cn('relative', compact ? 'w-full' : 'min-w-48 flex-1')}>
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-caption"
          aria-hidden="true"
        />
        <Input
          value={filters.search}
          onChange={event => onChange({ search: event.target.value })}
          aria-label="搜索题目、选项、标签或来源"
          placeholder="搜索题目、选项、标签或来源…"
          className="pl-8 pr-8"
        />
        {filters.search && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon
            aria-label="清空搜索"
            className="absolute top-1/2 right-0.5 -translate-y-1/2"
            onClick={() => onChange({ search: '' })}
          >
            <X />
          </Button>
        )}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        pressed={filters.starredOnly}
        onClick={() => onChange({ starredOnly: !filters.starredOnly })}
      >
        <Star />
        只看星标
      </Button>

      <TagFilter
        tree={tagTree}
        selectedTag={filters.tag}
        onSelect={tag => onChange({ tag })}
      />

      <Select
        value={filters.type}
        onValueChange={value => onChange({ type: value as QuestionFilters['type'] })}
      >
        <SelectTrigger className="h-7 w-28 text-xs" aria-label="按题型筛选">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          className="z-popover w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]"
        >
          <SelectItem value="all">全部题型</SelectItem>
          {QUESTION_TYPE_OPTIONS.map(option => (
            <SelectItem key={option.value} value={option.value} className="cursor-pointer">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={filters.difficulty}
        onValueChange={value => onChange({ difficulty: value as QuestionFilters['difficulty'] })}
      >
        <SelectTrigger className="h-7 w-28 text-xs" aria-label="按难度筛选">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          className="z-popover w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]"
        >
          <SelectItem value="all">全部难度</SelectItem>
          {DIFFICULTY_OPTIONS.map(option => (
            <SelectItem key={option.value} value={option.value} className="cursor-pointer">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasActiveFilters(filters) && (
        <Button type="button" variant="quiet" size="sm" onClick={onClear}>
          清除筛选
        </Button>
      )}
    </div>
  );
}
