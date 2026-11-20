export type {
  EmbedCallOptions,
  EmbedClientConfig,
  EmbedFailure,
  EmbedResult,
  EmbedSuccess,
} from './types';
export { embedTexts } from './embedding-client';
export { readActiveEntry, resolveActiveModel } from './embedding-model';
export type { ActiveEntry, EmbedIndexRef, ResolvedModel } from './embedding-model';
