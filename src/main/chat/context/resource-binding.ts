import type {
  ContextMessage,
  ResourceBindingDetails,
  ResourceBindingItem,
} from '@shared/types/chat/context';
import type { ResourceBrief } from '@main/service/library/library-service';

/** 投影时的内层标签名，也是界面分类。 */
const CONTEXT_NAME = 'resource-binding';

/** 正文里最多列几个文件夹子文件名；界面用 details 里的完整列表。 */
const MAX_PROMPT_CHILDREN = 3;

function toBindingItem(brief: ResourceBrief): ResourceBindingItem {
  return {
    id: brief.id,
    name: brief.name,
    kind: brief.kind,
    format: brief.format,
    path: brief.path,
    children: brief.children,
    moreChildren: brief.moreChildren,
  };
}

/** 一行资料：名称、id、格式、路径；文件夹追加第一层文件。 */
function describeLine(index: number, brief: ResourceBrief): string {
  const label = brief.kind === 'folder' ? `目录「${brief.name}」` : `《${brief.name}》`;
  const fields = [`id=${brief.id}`];
  if (brief.format) fields.push(`格式=${brief.format}`);
  fields.push(`路径=${brief.path}`);

  if (brief.kind === 'folder') {
    const children = brief.children ?? [];
    const total = children.length + (brief.moreChildren ?? 0);
    if (total === 0) {
      fields.push('第一层没有文件');
    } else {
      const names = children
        .slice(0, MAX_PROMPT_CHILDREN)
        .map(child => child.name)
        .join('、');
      fields.push(
        total > MAX_PROMPT_CHILDREN
          ? `第一层文件：${names}（共 ${total} 项）`
          : `第一层文件：${names}`
      );
    }
  }

  return `${index}. ${label}｜${fields.join('｜')}`;
}

/**
 * 把绑定的资料组装成一条上下文消息。
 *
 * @param briefs 资料简介，顺序即绑定顺序
 * @returns 没有资料时返回 undefined
 */
export function buildResourceBindingMessage(
  briefs: readonly ResourceBrief[]
): ContextMessage | undefined {
  if (briefs.length === 0) return undefined;

  const lines = briefs.map((brief, index) => describeLine(index + 1, brief));
  const details: ResourceBindingDetails = {
    kind: 'resource_binding',
    resources: briefs.map(toBindingItem),
  };

  return {
    role: 'context',
    name: CONTEXT_NAME,
    content: ['用户本条消息绑定了以下资料，回答时优先基于这些资料：', ...lines].join('\n'),
    details,
    timestamp: Date.now(),
  };
}
