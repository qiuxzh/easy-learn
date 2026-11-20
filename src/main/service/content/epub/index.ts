/**
 * EPUB 能力出口。
 *
 * 解析（ZIP/OPF/spine/目录）、结构元数据、xhtml → 文本单元都从这里取，
 * 其它模块不再各自实现一份。
 */
export { EpubArchive } from './archive';
export { readEpubDocMeta } from './doc-meta';
export { createEpubSource, type EpubSegment } from './source';
export {
  BLOCK_TAGS,
  TEXTLESS_TAGS,
  collectPlainText,
  collectTextUnits,
  type DomAnchor,
  type PictureUnitLookup,
} from './text';
