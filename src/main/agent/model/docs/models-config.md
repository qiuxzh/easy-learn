# 模型配置（config.json.models）

模型配置保存在用户数据目录下的 `data/config.json` 的 `models` 字段，定义可用的 AI 服务商和模型。Agent 运行时按配置选择模型，并支持切换。

## 配置结构

一个 provider 由提供商标识（`providers` 的键名）定位，包含接口地址、可选的密钥和显示名称、协议类型，以及至少一个模型定义。模型定义包含模型 id，并可声明显示名称、是否支持思考、输入类型、上下文/输出上限及思考级别映射。

`default` 可选，用来指定启动时默认的 provider 和模型。未显式指定时使用配置默认值。

## 协议与思考级别

- 当前接入 `openai-completions` 兼容协议，由模型适配层委托 pi-ai 实现；provider 可指定协议，模型可覆盖。
- 内核只使用 `off`、`medium`、`max` 三个思考级别；`thinkingLevelMap` 将这三个级别映射到具体模型接口接受的取值。
- 映射表可以只写部分键，未写的级别使用模型适配层的默认值；写错键会让模型配置不合法。
- 模型不支持思考时省略映射表；未声明图片输入的模型收到图片时降级为占位文本，不使请求失败。
- 配置格式由本项目的 schema 定义，不采用 pi-ai 的运行时模型结构；密钥按 provider 保存，在请求时交给模型适配层。

## 加载与校验

- 启动时读取配置并为缺失字段补全默认值；模型配置的字段、默认值和合法性以 [配置 schema](../../../../shared/config/schema/models-config-schema.ts) 和 [默认值定义](../../../../shared/config/config-defaults.ts) 为准。
- `contextWindow`、`maxTokens` 必须是大于 0 的数值。
- JSON 损坏时原文件会改名为 `config.old.json`，应用使用安全默认配置继续启动。
- 未知字段不参与当前 schema 校验，并在后续保存时保留。
- 校验后的模型列表和错误信息由 ModelRuntime 提供给调用方；具体加载实现见模块代码。
