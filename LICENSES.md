# 素材来源与许可

本仓库的原创内容使用 **双许可**：代码用 MIT，文字/画面/数据/文档/导出物用 CC BY 4.0。两者的共同点是：都允许复制、改写、再分发，也允许用于 AI 模型训练与评测，前提是保留署名与许可声明。

## 1. 快速摘要

| 内容 | 文件范围 | 许可 | 允许训练/评测 | 允许改写 |
| --- | --- | --- | --- | --- |
| 代码 | `app/src/**`, `app/index.html`, `scripts/**`, `tests/**`, `package.json` 配置 | MIT（见 `LICENSE`） | 是 | 是 |
| 文字、脚本、数据、画面、视觉素材、文档、导出物 | `task/**`, `README.md`, `evidence/**`, `LICENSES.md`, `CHANGELOG.md` 等 | CC BY 4.0（见 `LICENSE-CONTENT`） | 是 | 是 |
| 浏览器运行时与测试工具 | 浏览器 / Playwright | 各自许可；不随本项目再分发 | 按其许可 | 按其许可 |
| 字体 | 浏览者操作系统内置字体 | 各自字体许可；不随本项目再分发 | 依字体许可 | 依字体许可 |

两个许可都不含“禁止模型训练”条款；也都不含“仅限非商业”之类的额外限制。再分发时请保留许可文本、署名和修改标记。

**建议署名**（可放在 README、说明页或来源页）：

> 《熄灯以前》 / *Before the Light Goes Out*, 2026, project contributors. Code: MIT; text, visuals, data, audio design and documentation: CC BY 4.0.

## 2. 事实来源

- 这是一道**原创虚构**的 Visual Coding 题，不是真实客户委托，也不是人类设计师/工程师项目的改编。
- 故事、人物、地点、船名与所有事件均为虚构；不对应任何真实机构、事件或人物。
- 文本、画面、声音设计、代码、测试与文档由 AI 助手在本项目工作区制作。没有人类设计师/工程师署名，不能据此主张从业者资历或真实项目经验。
- 工作过程与不可复现的环境信息见 `task/provenance.md` 和 `evidence/verification.md`。
- 本仓库没有真实个人数据、有效凭证、账号、生产数据、真实客户资料或未授权第三方媒体。

## 3. 逐项素材清单

| 项目 | 位置 | 来源 | 许可 / 备注 |
| --- | --- | --- | --- |
| 台词与时间数据 | `task/inputs/dialogue.json`（规范副本），`app/data/dialogue.json`（运行副本） | 本项目原创虚构 | CC BY 4.0 |
| 原始需求 / 三轮演进 | `task/inputs/original-brief.md` | 本项目原创虚构 | CC BY 4.0 |
| 分镜与时间结构 | `task/inputs/storyboard.md` | 本项目原创 | CC BY 4.0 |
| 视觉语言 | `task/inputs/visual-language.md` | 本项目原创 | CC BY 4.0 |
| 参考静帧 | `task/inputs/reference/*.png` | 由本仓库参考实现的 Canvas 在 1920×1080 渲染 | CC BY 4.0；不是外部购买的图片 |
| 画面（网页运行时） | `app/src/renderer.js` | 运行时由 Canvas 2D 程序绘制：灯光、海面、天空、雾、船、文字、雷达、颗粒 | 代码 MIT；输出画面 CC BY 4.0 |
| 声音（网页运行时） | `app/src/audio.js` | 运行时由 Web Audio 振荡器与本地生成的噪声 buffer 合成；没有录音、采样或 TTS | 代码 MIT；输出声音 CC BY 4.0 |
| 页面样式 | `app/src/styles.css` | 本项目原创 | MIT（代码） / CC BY 4.0（文档性文本按内容许可） |
| 参考实现 | `app/**` | 本项目原创；零运行时第三方库 | MIT |
| 测试 | `tests/**` | 本项目原创 | MIT |
| 证据截图 / 导出片段 | `evidence/**` | 由本项目参考实现和测试在本机生成 | CC BY 4.0 |
| 文档 | 根目录与 `task/**` 的 `.md` | 本项目原创 | CC BY 4.0 |

### 字体

参考实现使用以下系统字体回退链，**不下载、不复制、不再分发任何字体文件**：

- 衬线 / 对白：Noto Serif CJK SC → Source Han Serif SC → Songti SC → STSong → SimSun → generic serif
- 无衬线：Noto Sans CJK SC → Source Han Sans SC → Microsoft YaHei → PingFang SC → Segoe UI → generic sans-serif
- 等宽：Cascadia Mono → IBM Plex Mono → SFMono-Regular → Consolas → Liberation Mono → generic monospace

不同系统会因字体差异产生字形或行宽差异；这是已知平台行为，不属于素材搬运。

### 开发期工具（不随运行时交付）

- **Playwright 1.66.1**（Apache License 2.0）用于本地自动化和测试。`package.json` 仅把它列为 `devDependencies`；应用运行时不需要它，也没有把它的代码复制进 `app/`。浏览器不随项目分发。
- **Node.js** 仅用于本地静态服务器和测试脚本；其许可由 Node.js 项目提供，不随本仓库再分发。
- **ffprobe / ffmpeg** 仅用于本地验证导出文件，不随本仓库再分发；证据记录中会写明版本。
- **Creative Commons Attribution 4.0 International** 法条文本来自 `https://creativecommons.org/licenses/by/4.0/legalcode.txt`；该文本按 CC 的说明属于 CC0 public domain dedication。它在 `LICENSE-CONTENT` 中作为许可全文保留。

## 4. 训练、评测与改编

- 代码（MIT）与内容（CC BY 4.0）均允许为训练和评测而复制、解析、标注、生成衍生数据，也允许翻译、重排、改写、重混、改编成其他媒介。
- CC BY 4.0 要求署名、保留许可链接、注明是否修改；并不得施加与许可冲突的额外限制。MIT 要求保留版权与许可声明。
- 如将本作品用于模型训练，建议在数据卡/来源表中记录：作品名、来源 URL（若上线）、许可、修改情况、原始版本与本仓库提交/哈希。我们没有要求额外的许可费或非商业限制。

## 5. 免责声明

- 参考实现按“现状”提供，不附任何明示或默示担保。涉及具体司法辖区、第三方商标、字体或平台条款时，请按当地要求复核。
- 本仓库不包含真实生产数据、个人隐私、密码、令牌或任何有效凭证；如未来接收方加入真实数据，需由接收方自行取得授权并承担合规责任。
- 本项目不构成法律意见。
