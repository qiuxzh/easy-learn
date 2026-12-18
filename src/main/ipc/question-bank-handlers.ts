import type {
  CreateQuestionRequest,
  CreateQuestionSetRequest,
  DeleteQuestionRequest,
  QuestionDto,
  QuestionSetDto,
  QuestionSetSummaryDto,
  QuestionTagCountDto,
  SetQuestionStarredRequest,
} from '@shared/api/question-bank-api';
import { IpcChannel } from '@shared/ipc-channels';
import type { QuestionEntity, QuestionSetSummary } from '@main/contracts/question-bank';
import type { QuestionBankService } from '@main/service/question-bank-service';
import { registerHandler } from './register-handler';

function toQuestionDto(question: QuestionEntity): QuestionDto {
  return question;
}

function toSetDto(set: ReturnType<QuestionBankService['createQuestionSet']>): QuestionSetDto {
  return set;
}

function toSetSummaryDto(set: QuestionSetSummary): QuestionSetSummaryDto {
  return set;
}

function toTagCountDto(tag: { name: string; count: number }): QuestionTagCountDto {
  return tag;
}

/**
 * 注册题库相关的 IPC 处理器。
 *
 * 只做请求转发与响应组装，业务规则在 `QuestionBankService`。
 *
 * @param questionBankService 题库服务，由装配根创建并注入
 */
export function registerQuestionBankHandlers(questionBankService: QuestionBankService): void {
  registerHandler(IpcChannel.QuestionBank_ListSets, () => ({
    sets: questionBankService.listQuestionSets().map(toSetSummaryDto),
  }));

  registerHandler<CreateQuestionSetRequest>(IpcChannel.QuestionBank_CreateSet, request => ({
    set: toSetDto(questionBankService.createQuestionSet(request)),
  }));

  registerHandler<string>(IpcChannel.QuestionBank_ListQuestions, setId => ({
    questions: questionBankService.listQuestions(setId).map(toQuestionDto),
  }));

  registerHandler<string>(IpcChannel.QuestionBank_GetQuestion, id => ({
    question: toQuestionDto(questionBankService.getQuestion(id)),
  }));

  registerHandler<CreateQuestionRequest>(IpcChannel.QuestionBank_CreateQuestion, request => ({
    question: toQuestionDto(questionBankService.createQuestion(request)),
  }));

  registerHandler<string>(IpcChannel.QuestionBank_ListTags, setId => ({
    tags: questionBankService.listQuestionSetTags(setId).map(toTagCountDto),
  }));

  registerHandler<SetQuestionStarredRequest>(
    IpcChannel.QuestionBank_SetQuestionStarred,
    request => ({
      question: toQuestionDto(
        questionBankService.setQuestionStarred(request.id, request.starred)
      ),
    })
  );

  registerHandler<DeleteQuestionRequest>(IpcChannel.QuestionBank_DeleteQuestion, request => {
    questionBankService.deleteQuestion(request.id);
    return {};
  });
}
