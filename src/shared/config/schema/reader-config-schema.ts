import { type Static, Type } from 'typebox';

/** 阅读器排版配置。 */
export const ReaderConfigSchema = Type.Object({
  /** 正文栏数：流式文档（EPUB）的单栏 / 双栏 */
  layout: Type.Optional(Type.Union([Type.Literal('single'), Type.Literal('double')])),
  /** 翻页方式：左右翻页 / 上下滚动，流式文档（EPUB）专用 */
  mode: Type.Optional(Type.Union([Type.Literal('paginated'), Type.Literal('scrolled')])),
});

/** 由 ReaderConfigSchema 推导出的阅读器配置类型。 */
export type ReaderConfig = Static<typeof ReaderConfigSchema>;

/** 正文栏数。 */
export type ReaderLayout = NonNullable<ReaderConfig['layout']>;

/** 翻页方式。 */
export type ReaderMode = NonNullable<ReaderConfig['mode']>;
