import { IpcChannel } from '@shared/ipc-channels';
import type {
  CreateFolderInput,
  DeleteFileInput,
  DeleteFolderRecursiveInput,
  DeleteResourcesInput,
  EmbeddingStartInput,
  ImportFilesInput,
  ImportFilesResult,
  ListChildrenInput,
  ListStarredResourcesInput,
  MoveResourcesInput,
  GetResourcePathInput,
  RenameResourceInput,
  ReparentResourceInput,
  SetStarredInput,
} from '@shared/types/library';
import type { OcrStartInput } from '@shared/types/ocr';
import type { ProcessingAttemptActionInput } from '@shared/types/processing-status';
import type { LibraryService } from '@main/service/library/library-service';
import type { ProcessingStatusService } from '@main/service/library/processing-status-service';
import { pickLibraryFiles } from './dialogs';
import { registerDirectHandler } from './register-handler';

/**
 * 注册资料库与正文处理相关通道。
 *
 * 业务失败以领域错误抛给渲染层；导入是唯一的批量入口，单条失败通过结果里的 `rejected` 返回。
 *
 * @param library 装配根持有的资料库服务
 * @param processingStatus 装配根持有的资料综合状态中心
 */
export function registerLibraryHandlers(
  library: LibraryService,
  processingStatus: ProcessingStatusService
): void {
  // 列出某目录的直接子项
  registerDirectHandler(IpcChannel.Library_ListChildren, (request: ListChildrenInput) =>
    library.listChildren(request.parentId, request)
  );

  // 新建文件夹
  registerDirectHandler(IpcChannel.Library_CreateFolder, (request: CreateFolderInput) =>
    library.createFolder(request.parentId, request.name)
  );

  // 弹框选文件并导入到目标目录
  registerDirectHandler(
    IpcChannel.Library_ImportFiles,
    async (request: ImportFilesInput): Promise<ImportFilesResult> => {
      const filePaths = await pickLibraryFiles();
      if (!filePaths) return { canceled: true, imported: [], rejected: [] };
      return library.importFiles(request.parentId, filePaths);
    }
  );

  // 重命名单个文件或文件夹
  registerDirectHandler(IpcChannel.Library_RenameResource, (request: RenameResourceInput) =>
    library.renameResource(request.id, request.name)
  );

  // 把文件或文件夹移到新父目录
  registerDirectHandler(IpcChannel.Library_ReparentResource, (request: ReparentResourceInput) =>
    library.reparentResource(request.id, request.newParentId)
  );

  // 删除单个文件，含库内源文件
  registerDirectHandler(IpcChannel.Library_DeleteFile, (request: DeleteFileInput) => {
    library.deleteFile(request.id);
  });

  // 递归删除文件夹及其全部子项
  registerDirectHandler(
    IpcChannel.Library_DeleteFolderRecursive,
    (request: DeleteFolderRecursiveInput) => {
      library.deleteFolderRecursive(request.id);
    }
  );

  // 批量删除，文件与文件夹可混选；逐项返回成功与失败
  registerDirectHandler(IpcChannel.Library_DeleteResources, (request: DeleteResourcesInput) =>
    library.deleteResources(request.ids)
  );

  // 批量移动，逐项校验并返回成功与失败
  registerDirectHandler(IpcChannel.Library_MoveResources, (request: MoveResourcesInput) =>
    library.moveResources(request.ids, request.newParentId)
  );

  // 列出收藏的条目
  registerDirectHandler(
    IpcChannel.Library_ListStarredResources,
    (request: ListStarredResourcesInput) => library.listStarredResources(request)
  );

  // 资料库占用的磁盘空间
  registerDirectHandler(IpcChannel.Library_GetStorageUsage, () => library.getStorageUsage());

  // 设置收藏状态
  registerDirectHandler(IpcChannel.Library_SetStarred, (request: SetStarredInput) =>
    library.setStarred(request.id, request.starred)
  );

  // 预览页激活时记录最近打开时间
  registerDirectHandler(IpcChannel.Library_MarkOpened, (id: string) => library.markOpened(id));

  // 取目录到根的路径，用于面包屑
  registerDirectHandler(IpcChannel.Library_GetResourcePath, (request: GetResourcePathInput) =>
    library.getResourcePath(request.id)
  );

  // 预览页打开资料：取详情；EPUB 缺结构元数据时先补解析
  registerDirectHandler(IpcChannel.Library_GetResource, (id: string) => library.getResource(id));

  // 综合处理状态：单份读取与列表
  registerDirectHandler(IpcChannel.Library_ProcessingStatus_Get, (id: string) =>
    processingStatus.getResourceStatus(id)
  );
  registerDirectHandler(IpcChannel.Library_ProcessingStatus_Capabilities, () =>
    processingStatus.getCapabilities()
  );
  registerDirectHandler(IpcChannel.Library_ProcessingStatus_List, (resourceIds?: string[]) =>
    processingStatus.listResourceStatuses(resourceIds)
  );

  // 处理操作统一从状态中心进入，调用方只给资料和阶段
  registerDirectHandler(IpcChannel.Library_ProcessingStatus_StartOcr, (request: OcrStartInput) =>
    processingStatus.startOcr(request.resourceId, request.restart)
  );
  registerDirectHandler(
    IpcChannel.Library_ProcessingStatus_StartEmbedding,
    (request: EmbeddingStartInput) =>
      processingStatus.startEmbedding(request.resourceId, request.force)
  );
  registerDirectHandler(IpcChannel.Library_ProcessingStatus_Chunk, (id: string) =>
    processingStatus.chunkResource(id)
  );
  registerDirectHandler(
    IpcChannel.Library_ProcessingStatus_Act,
    (request: ProcessingAttemptActionInput) =>
      processingStatus.actAttempt(request.resourceId, request.stage, request.action)
  );
}
