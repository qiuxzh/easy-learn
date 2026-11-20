import type { EpubSectionMeta, EpubTocItem } from '@shared/types/library';

/** 拆出 href 的 fragment；没有 fragment 时返回 null。 */
export function splitEpubHref(href: string): { base: string; fragment: string | null } {
  const hashIndex = href.indexOf('#');
  if (hashIndex === -1) return { base: href, fragment: null };
  return {
    base: href.slice(0, hashIndex),
    fragment: href.slice(hashIndex + 1) || null,
  };
}

/** 统一文档内路径：解码、消掉 ./ 与 ../，用于 toc 与 sections 的 href 对齐。 */
export function normalizeEpubHref(href: string): string {
  const { base } = splitEpubHref(href);
  let decoded = base;
  try {
    decoded = decodeURIComponent(base);
  } catch {
    // 非法编码保持原串；不能因为一个目录项丢掉整棵目录
  }

  const parts: string[] = [];
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

/**
 * 解析目录项指向的 section 下标。
 *
 * 后端补的 sectionIndex 优先；没有时用 href 与 sections.href 做归一化匹配。
 * 匹配不到返回 null，调用方应禁用跳转而不是猜。
 */
export function resolveEpubSectionIndex(
  item: EpubTocItem,
  sections: readonly EpubSectionMeta[] | null
): number | null {
  const sectionIndex = item.sectionIndex;
  if (typeof sectionIndex === 'number' && Number.isInteger(sectionIndex) && sectionIndex >= 0) {
    return sectionIndex;
  }
  if (!item.href || !sections || sections.length === 0) return null;

  const target = normalizeEpubHref(item.href);
  const match = sections.find(section => normalizeEpubHref(section.href) === target);
  return match?.index ?? null;
}
