export type {
  AnchorPoint,
  ChunkDraft,
  ChunkOptions,
  ChunkRange,
  DocumentSource,
  SegmentInfo,
  TextUnit,
} from './types';
export {
  DEFAULT_CHUNK_OPTIONS,
  buildChunkContent,
  findRangeAnchors,
  splitTextUnits,
} from './splitter';
export { LocatorScheme, type LocatorCodec } from './locator';
export { chunkDocument } from './chunk-document';
export { createPdfSource, type PdfSegment } from './pdf-source';
