import type { Repos } from '@main/infra/repo/repos';
import { QuestionBankService } from './question-bank-service';

/** 题库模块对外暴露的服务。 */
export interface QuestionBankModule {
  questionBankService: QuestionBankService;
}

/**
 * 创建题库模块。
 *
 * 仓储由装配根统一创建后传入。
 *
 * @param deps 全应用仓储集合
 */
export function createQuestionBankModule(deps: { repos: Repos }): QuestionBankModule {
  return {
    questionBankService: new QuestionBankService({
      questionRepo: deps.repos.questionRepo,
      questionSetRepo: deps.repos.questionSetRepo,
      questionRelationRepo: deps.repos.questionRelationRepo,
    }),
  };
}
