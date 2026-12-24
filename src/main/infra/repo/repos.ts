import type { DbHandle } from '@main/infra/db/connection';
import type { AttachmentRepo } from '@main/contracts/attachment-repo';
import type { CardGroupRepo, CardRepo } from '@main/contracts/card-repo';
import type { BranchRepo, SessionLogEntryRepo } from '@main/contracts/session-repo';
import type { ChatRepo } from '@main/contracts/chat-repo';
import type { EmbedIndexRepo, EmbedVectorRepo } from '@main/contracts/embed-repo';
import { createAttachmentRepo } from './create-attachment-repo';
import { createCardGroupRepo } from './create-card-group-repo';
import { createCardRepo } from './create-card-repo';
import { createChatRepo } from './create-chat-repo';
import { createEmbedIndexRepo } from './create-embed-index-repo';
import { createEmbedVectorRepo } from './create-embed-vector-repo';
import { createSessionLogEntryRepo } from './create-session-event-repo';
import { createBranchRepo } from './create-branch-repo';
import { createResourceRepo } from './create-resource-repo';
import type { ResourceRepo } from '@main/contracts/resource-repo';
import { createTaskRepo } from './create-task-repo';
import type { TaskRepo } from '@main/contracts/task-repo';
import { createResourceOcrPageRepo } from './create-resource-ocr-page-repo';
import { createResourceChunkRepo } from './create-resource-chunk-repo';
import type { ResourceOcrPageRepo, ResourceChunkRepo } from '@main/contracts/resource-ocr-repo';
import type { ResourceProcessingStatusRepo } from '@main/contracts/resource-processing-status';
import { createResourceProcessingStatusRepo } from './create-resource-processing-status-repo';
import type {
  QuestionRelationRepo,
  QuestionRepo,
  QuestionSetRepo,
} from '@main/contracts/question-bank-repo';
import { createQuestionRelationRepo } from './create-question-relation-repo';
import { createQuestionRepo } from './create-question-repo';
import { createQuestionSetRepo } from './create-question-set-repo';

/** 全应用的仓储集合，由装配根一次创建后传给各模块。 */
export interface Repos {
  attachmentRepo: AttachmentRepo;
  cardRepo: CardRepo;
  cardGroupRepo: CardGroupRepo;
  chatRepo: ChatRepo;
  branchRepo: BranchRepo;
  sessionLogEntryRepo: SessionLogEntryRepo;
  embedIndexRepo: EmbedIndexRepo;
  embedVectorRepo: EmbedVectorRepo;
  resourceRepo: ResourceRepo;
  taskRepo: TaskRepo;
  resourceOcrPageRepo: ResourceOcrPageRepo;
  resourceChunkRepo: ResourceChunkRepo;
  resourceProcessingStatusRepo: ResourceProcessingStatusRepo;
  questionSetRepo: QuestionSetRepo;
  questionRepo: QuestionRepo;
  questionRelationRepo: QuestionRelationRepo;
}

/**
 * 创建全应用的仓储。
 *
 * 所有仓储在这里一次建好；模块只接收 `Repos`，不再自己建仓储。
 *
 * @param db 数据库句柄，由装配根持有
 */
export function createRepos(db: DbHandle): Repos {
  const embedIndexRepo = createEmbedIndexRepo(db);
  const embedVectorRepo = createEmbedVectorRepo(db);

  return {
    attachmentRepo: createAttachmentRepo(db),
    cardRepo: createCardRepo(db),
    cardGroupRepo: createCardGroupRepo(db),
    chatRepo: createChatRepo(db),
    branchRepo: createBranchRepo(db),
    sessionLogEntryRepo: createSessionLogEntryRepo(db),
    embedIndexRepo,
    embedVectorRepo,
    resourceRepo: createResourceRepo(db),
    taskRepo: createTaskRepo(db),
    resourceOcrPageRepo: createResourceOcrPageRepo(db),
    resourceChunkRepo: createResourceChunkRepo(db),
    resourceProcessingStatusRepo: createResourceProcessingStatusRepo(db),
    questionSetRepo: createQuestionSetRepo(db),
    questionRepo: createQuestionRepo(db),
    questionRelationRepo: createQuestionRelationRepo(db),
  };
}
