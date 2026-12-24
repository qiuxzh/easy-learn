import {
  resourceTable,
  resourceSQL,
  resourceParentIndexSQL,
  resourceParentNameIndexSQL,
} from './resource';
import {
  attachmentTable,
  attachmentSQL,
  attachmentBlobIndexSQL,
  blobSQL,
  blobTable,
} from './attachment';
import {
  cardGroupTable,
  cardGroupSQL,
  cardTable,
  cardSQL,
  cardGroupIdIndexSQL,
  cardDueIndexSQL,
} from './flashcard';
import { chatTable, chatSQL, chatUpdatedAtIndexSQL } from './chat';
import {
  sessionBranchTable,
  sessionBranchSQL,
  sessionBranchUpdatedAtIndexSQL,
  sessionBranchTipIndexSQL,
  sessionBranchChatIndexSQL,
} from './session-branch';
import {
  sessionEventTable,
  sessionEventSQL,
  sessionEventParentIndexSQL,
  sessionEventKindIndexSQL,
} from './session-event';
import {
  embedIndexTable,
  embedIndexSQL,
  embedIndexFingerprintIndexSQL,
  embedIndexModelIndexSQL,
} from './embed-index';
import { taskTable, taskSQL, taskTypeStatusCreatedIndexSQL } from './task';
import { resourceOcrPageTable, resourceOcrPageSQL } from './resource-ocr-page';
import {
  resourceChunkTable,
  resourceChunkSQL,
  resourceChunkResourceIdxUniqueSQL,
} from './resource-chunk';
import {
  resourceProcessingStatusTable,
  resourceProcessingStatusSQL,
} from './resource-processing-status';
import {
  questionSetTable,
  questionSetSQL,
  questionTable,
  questionSQL,
  questionSetIdIndexSQL,
  questionTagTable,
  questionTagSQL,
  questionTagNameIndexSQL,
  questionRelationTable,
  questionRelationSQL,
  questionRelationQuestionBIndexSQL,
} from './question-bank';

export {
  cardGroupTable,
  cardTable,
  chatTable,
  sessionBranchTable,
  sessionEventTable,
  embedIndexTable,
  blobTable,
  attachmentTable,
  resourceTable,
  taskTable,
  resourceOcrPageTable,
  resourceChunkTable,
  resourceProcessingStatusTable,
  questionSetTable,
  questionTable,
  questionTagTable,
  questionRelationTable,
};
export type { ResourceRow, InsertResourceRow } from './resource';
export type { AttachmentRow, InsertAttachmentRow, BlobRow, InsertBlobRow } from './attachment';
export type { CardGroupRow, CardRow, InsertCardGroupRow, InsertCardRow } from './flashcard';
export type { ChatRow, InsertChatRow } from './chat';
export type { SessionBranchRow, InsertSessionBranchRow } from './session-branch';
export type { SessionLogEntryRow, InsertSessionLogEntryRow } from './session-event';
export type { EmbedIndexRow, InsertEmbedIndexRow } from './embed-index';
export type { TaskRow, InsertTaskRow } from './task';
export type { ResourceOcrPageRow, InsertResourceOcrPageRow } from './resource-ocr-page';
export type { ResourceChunkRow, InsertResourceChunkRow } from './resource-chunk';
export type {
  ResourceProcessingStatusRow,
  InsertResourceProcessingStatusRow,
} from './resource-processing-status';
export type {
  QuestionSetRow,
  InsertQuestionSetRow,
  QuestionRow,
  InsertQuestionRow,
  QuestionTagRow,
  InsertQuestionTagRow,
  QuestionRelationRow,
  InsertQuestionRelationRow,
} from './question-bank';

export const tableSQLs = [
  blobSQL,
  attachmentSQL,
  attachmentBlobIndexSQL,
  cardGroupSQL,
  cardSQL,
  cardGroupIdIndexSQL,
  cardDueIndexSQL,
  chatSQL,
  chatUpdatedAtIndexSQL,
  sessionBranchSQL,
  sessionBranchUpdatedAtIndexSQL,
  sessionBranchTipIndexSQL,
  sessionBranchChatIndexSQL,
  sessionEventSQL,
  sessionEventParentIndexSQL,
  sessionEventKindIndexSQL,
  embedIndexSQL,
  embedIndexFingerprintIndexSQL,
  embedIndexModelIndexSQL,
  resourceSQL,
  resourceParentIndexSQL,
  resourceParentNameIndexSQL,
  taskSQL,
  taskTypeStatusCreatedIndexSQL,
  resourceOcrPageSQL,
  resourceChunkSQL,
  resourceChunkResourceIdxUniqueSQL,
  resourceProcessingStatusSQL,
  questionSetSQL,
  questionSQL,
  questionSetIdIndexSQL,
  questionTagSQL,
  questionTagNameIndexSQL,
  questionRelationSQL,
  questionRelationQuestionBIndexSQL,
];
