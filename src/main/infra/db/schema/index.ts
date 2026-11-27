import {
  resourceTable,
  resourceSQL,
  resourceParentIndexSQL,
  resourceParentNameIndexSQL,
} from './resource';
import { attachmentTable, attachmentSQL } from './attachment';
import {
  cardGroupTable,
  cardGroupSQL,
  cardTable,
  cardSQL,
  cardGroupIdIndexSQL,
  cardDueIndexSQL,
} from './flashcard';
import {
  agentSessionTable,
  agentSessionSQL,
  agentSessionUpdatedAtIndexSQL,
  agentSessionTipIndexSQL,
} from './agent-session';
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

export {
  cardGroupTable,
  cardTable,
  agentSessionTable,
  sessionEventTable,
  embedIndexTable,
  attachmentTable,
  resourceTable,
  taskTable,
  resourceOcrPageTable,
  resourceChunkTable,
};
export type { ResourceRow, InsertResourceRow } from './resource';
export type { AttachmentRow, InsertAttachmentRow } from './attachment';
export type { CardGroupRow, InsertCardGroupRow, CardRow, InsertCardRow } from './flashcard';
export type { AgentSessionRow, InsertAgentSessionRow } from './agent-session';
export type { SessionLogEntryRow, InsertSessionLogEntryRow } from './session-event';
export type { EmbedIndexRow, InsertEmbedIndexRow } from './embed-index';
export type { TaskRow, InsertTaskRow } from './task';
export type { ResourceOcrPageRow, InsertResourceOcrPageRow } from './resource-ocr-page';
export type { ResourceChunkRow, InsertResourceChunkRow } from './resource-chunk';

export const tableSQLs = [
  attachmentSQL,
  cardGroupSQL,
  cardSQL,
  cardGroupIdIndexSQL,
  cardDueIndexSQL,
  agentSessionSQL,
  agentSessionUpdatedAtIndexSQL,
  agentSessionTipIndexSQL,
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
];
