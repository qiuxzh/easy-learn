使用百度的 PaddleOCR 官方 API，走官方 TypeScript SDK（`@paddleocr/api-sdk`）。

参考文档 https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/inference_deployment/serving/paddleocr_official_api/typescript.md

## 代码结构

- `etl/ocr/result.ts`：**与引擎无关**的结果（`OcrPageResult` / `OcrTextBlock` / `OcrImage`）与插图合并规则；
- `etl/ocr/paddle/client.ts`：请求侧，认识 SDK 与 job 状态；
- `etl/ocr/paddle/parser.ts`：响应侧，**唯一**认识 `prunedResult` / `markdownImages` / 服务端标签的地方；
- `service/library/library-ocr-task.ts`：编排（切块、并发、落库、附件、自动分片），不 import 任何 SDK 类型；
- `service/library/library-ocr-service.ts`：用例层，判断资料是否适用、启动任务、给界面读状态，不自己跑识别。

换识别服务时只改 `paddle/` 下的两个文件，业务代码只认 `OcrPageResult`。

## 为什么分块

接口是「一个 job 一个文件」，`pageRanges` 只限制处理范围、**不会少传文件**。所以按页段提交反而会把整份 PDF 重复上传 N 遍。

真正能分块的前提是本地切文件：用 pdf-lib 按页拷贝（文本层、矢量、字体原样保留，不重渲染），每块单独提交。

- 每块页数：`ocr.pageSize`；
- 同时提交块数：`ocr.concurrency`；
- 块文件放任务自己的临时目录（`ctx.workspaceDir`），任务结束或取消时由任务系统整目录删除。

## 流程

```
split → 并发提交 → 轮询 → 映射 → 下载插图并登记附件 → 逐块事务落页 → 自动分片
```

- **绝对页号 = 块起始页 + 结果下标**。接口不返回绝对页码，分块上传时必须自己换算。
- **进度**：块内用服务端的 `extractedPages`，整体用「已落库页数 / 总页数」。
- **断点**：每块一个事务；重新开始时跳过已经完整落库的块，续跑依据是 `resource_ocr_page` 里已有的页，不依赖任务行。
- **取消**：只在块边界生效，在飞的块跑完并落库；服务端任务本身停不掉。
- **失败**：整块重试（最多三次），鉴权 / 未配令牌 / 文件不存在不重试；失败原因由任务系统记录并展示。
- **自动分片**：全部页落库后用 OCR 出来的文本重新走一遍 PDF 切分，分片失败算任务失败，重试会跳过已识别的页。

## 块与图片

- 页眉（`header`）、页脚（`footer`）、页码（`number`）在映射阶段直接丢弃；
- 表格块保留 HTML，分片直接用 OCR 的结果，不在读取时改写；
- 插图来自 `markdownImages`，键名形如 `imgs/img_in_seal_box_352_336_497_541.jpg`，
  `_box_<x1>_<y1>_<x2>_<y2>` 就是它在页面上的位置；用它把图片块插回阅读顺序
  （优先插在包含它中心的块之后）；
- 图片当场下载（签名地址会过期），**原样**登记为附件（`storeImageOriginal`，不压缩），
  块里存 `attachmentId` 与 bbox，展示走 `app://attachment-resource/<id>`；
- 每个块都保留 `bbox`（`[x1, y1, x2, y2]`，服务端识别时的页面像素坐标），
  存在 `resource_ocr_page` 的 `blocks` JSON 里，供将来做版面还原或定位。
