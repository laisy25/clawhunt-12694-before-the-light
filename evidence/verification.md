# 验证记录

**运行日期**：2026-12-25（Asia/Shanghai）  
**工作区**：`project/`（本仓库）  
**结论**：静态检查 13/13、浏览器检查 19/19 通过；2.2 秒 WebM 片段与 3 分 24 秒全片 WebM 均实际录制完成并核验了流。没有把计划写成结果。

## 1. 环境

| 项 | 值 |
| --- | --- |
| OS | Windows（`win32`，x64） |
| Node.js | 24.14.0 |
| Playwright | 1.66.1（devDependency） |
| Chrome | 159.0.8154.113（系统安装的 Google Chrome，经 Playwright 启动） |
| ffmpeg / ffprobe | 8.0.1-full_build-www.gyan.dev |
| 视口 | 桌面 1440×900；移动 390×844；测试 `prefers-reduced-motion` 的浏览器上下文 |
| 网络 | 页面加载/测试期间没有外部网络请求；应用只读本地静态资源 |

> 本机还打印过 Playwright 自带的 Chrome for Testing 版本（161.x）作为“可用浏览器”检查；测试实际启动的是系统 Chrome 159.0.8154.113，`evidence/ui-report.json` 里的 `browser` 字段为 159.0.8154.113。

## 2. 复跑命令

```bash
npm ci
npx playwright install chromium   # 可选；系统有 Chrome/Edge 时测试会优先用系统浏览器
npm run verify                    # 静态 + 浏览器检查
npm run capture                   # 可选：重拍 1920×1080 静帧与页面截图
```

- `npm run verify` 会依次运行 `tests/run-tests.mjs` 和 `tests/ui-tests.mjs`；浏览器测试自己启动一个随机端口的静态服务器，结束时关闭。
- 应用运行时不需要 `npm install`；`npm start` 只用 Node 内置模块。
- 全片录制检查（可选、耗时约 3.5 分钟、写约 56 MB WebM 到系统临时目录）：`npm run test:full`。它不包含在 `npm run verify` 中。

### 2.1 断网/无 node_modules 的启动检查

在删除 `node_modules/` 之后，仍用 Node 24.14.0 执行 `PORT=4190 npm start`，请求：

- `GET /app/` → 200
- `GET /app/data/dialogue.json` → 200，`application/json; charset=utf-8`
- `GET /app/src/main.js` → 200，`text/javascript; charset=utf-8`

这说明应用的运行时不依赖已安装的开发包。`npm ci` 只用于重新安装测试用的 Playwright；该安装命令需要访问 npm 包仓库，运行时应用本身不需要联网。项目最低 Node 版本已对齐为 24；当前环境为 Node 24.14.0，Edge 未执行浏览器套件。

## 3. 静态检查（13/13）

原始报告：`evidence/static-report.json`。

覆盖：

1. `dialogue.json` 29 句、ID/编号唯一、时间合法、文本非空。
2. 7 章连续覆盖 0–204 秒。
3. 恰好两名说话人，且都被使用。
4. 两处重叠：t=28.9 的活动句为 L04/L05，t=98.6 为 L16/L17；无 Braille/空档漏检；156.6–177.9 无活动台词；t=178 主句为 L27。
5. 02:17:28 数据：t=150 倒计时 28；t=160 为 18；t=177.99 为 1；t=178 为 0；t=178 的灯功率 1；t=181 灯功率约 0；时钟映射 02:14:30 / 02:17:00 / 02:17:28 / 02:17:54。
6. 章节叙事映射与关键视觉事件（boat reveal 139.5、lamp off 178、end card 199.5）。
7. `task/inputs/dialogue.json` 与 `app/data/dialogue.json` 字节一致（SHA-256 相同）。
8. 无运行时依赖、无内联脚本；应用 HTML 的启动方式为模块脚本。
9. 参考应用载荷 139,341 字节 / 136.1 KiB，低于 250 KiB 阈值（仅计算 `app/` 下 HTML/CSS/JS/JSON）。
10. 运行时 HTML/CSS/JS 没有硬编码外部网络 URL（数据 URI 的 favicon 除外；无远程 src/href/url）。
11. 三张参考图、原始需求、分镜、视觉语言、README、rubric、许可文件存在。
12. 许可覆盖 MIT + CC BY 4.0，且允许训练与改写。
13. 应用/文档指定文件无 `TODO`/`FIXME`/`TBD`/`lorem ipsum`。

## 4. 浏览器检查（19/19）

原始报告：`evidence/ui-report.json`；浏览器版本、生成时间、每项耗时在该 JSON 内。

| # | 检查 | 结果 |
| --- | --- | --- |
| 1 | 初始停在 00:00、暂停；29 句/7 章；Canvas 1920×1080；可录制；AudioContext 尚未创建 | 通过 |
| 2 | 页面加载无外部请求/失败资源 | 通过 |
| 3 | 首帧渲染非空（网格采样 12+ 量化颜色、亮像素>25） | 通过 |
| 4 | 无自动播放；无用户手势时不创建 AudioContext | 通过 |
| 5 | 点击播放后时间前进、AudioContext running；暂停后时间冻结 | 通过 |
| 6 | 时间轴拖到 139.5、章跳到 128 生效；主句同步 | 通过 |
| 7 | 两处重叠的活动句/主句正确 | 通过 |
| 8 | 02:17:28、倒计时、灯亮/熄灭精确 | 通过 |
| 9 | 三视角改变数据层而不改时间/台词 | 通过 |
| 10 | Space/M/V/方向键/台词本等键盘操作 | 通过 |
| 11 | 台词本 29 句；点击 L14 从 82.5 秒播放 | 通过 |
| 12 | 手摇灯拖动、松手归位、不误触播放 | 通过 |
| 13 | PNG 导出 1920×1080，>100 KB | 通过 |
| 14 | WebM 导出：2.2 秒、1280×720、VP8+Opus、含音频；通过“保存视频”按钮下载 | 通过 |
| 15 | 桌面无横向溢出；所有按钮有可访问名称 | 通过 |
| 16 | `?t=151.2&view=lan` 恢复时刻/视角，仍暂停，主句 L26 | 通过 |
| 17 | 390×844：舞台宽度>300、无横向溢出、播放/暂停、台词本、对话框不超出视口 | 通过 |
| 18 | `prefers-reduced-motion` 上下文：状态与渲染仍成立 | 通过 |
| 19 | 无 console error、无 pageerror、无失败请求 | 通过 |

> 这是制作方自测，不是独立验收，也不等于视觉审美评审。

## 5. 实际导出的短片段

文件：`evidence/preview-2s.webm`  
录制起点：t=150.0（02:17:00 区间）；请求时长 2.2 秒  
结果元数据（`ui-report.json` 的 `previewExport`）：1280×720；类型 `video/webm;codecs=vp8,opus`；大小 **574,780 字节**；`hasAudio: true`；请求 2.2 秒。

`ffprobe` / `ffmpeg` 核验：

- 视频：VP8，1280×720，77 帧。
- 音频：Opus，48 kHz，2 声道，2.16 秒 PCM 解码。
- `ffmpeg 8.0.1` 在读取 Opus 边界时打印 1–2 条 `Error parsing Opus packet header` 的非致命 warning；音频仍成功解码。**不要把这句 warning 当作“无音频轨”**——ffprobe 与 PCM 解码都确认有音频。
- Chrome 的视频元素加载：`videoWidth=1280`、`videoHeight=720`、`readyState=1`；`muted` 播放 600 ms 后 `currentTime=0.773786`、`paused=false`。WebM 容器没有写入 duration 元数据，Chrome 在 loadedmetadata 时报告 `duration=Infinity`；这是 MediaRecorder WebM 的已知限制，不是文件损坏。

ffprobe 详细输出与帧/包统计保存在：

- `evidence/preview-2s.webm`
- `evidence/preview-2s.ffprobe.json`（本次正文引用的流信息）
- `evidence/preview-2s-audio.wav`（PCM 解码检查；可从 WebM 重建）
- `evidence/preview-2s-summary.json`（录制/解码/播放摘要）

## 6. 全片 3:24 录制（实测）

命令：本次使用 `node scripts/full-export-check.mjs`（当时输出到仓库外的一次性路径 `../full-check.webm`，核验后删除）。当前仓库里的等价入口是 `npm run test:full`，默认写系统临时目录，不污染工作区。  
起点：t=0。请求时长：204 秒。实际耗时：约 **206 秒**。  
结果元数据：

- 文件名：`before-the-light-full.webm`
- 大小：**58,342,792 字节**
- 类型：`video/webm;codecs=vp8,opus`
- 视频：VP8，1280×720，**6,972 帧**（204 秒约 34.2 fps 平均，VFR）
- 音频：Opus，48 kHz，2 声道，3,400 个数据包
- `hasAudio: true`，`width: 1280`，`height: 720`
- SHA-256：`44b1a244fc579319f0f9b1c38a7788e8464a631d5af1e1fbe05e5e06fff18d98`

导出的大文件在核验后删除，未纳入仓库；元数据见：

- `evidence/full-export-streams.json`
- `evidence/full-export-frames.txt`
- `evidence/full-export-sha256.txt`

说明：

- 全片同样有 2 条左右的 Opus 边界 warning；`ffprobe` 能读取 3,400 个音频包。
- WebM 容器未带 duration 元数据；ffprobe 的 `format.duration` 为空。录制结果的逻辑时长为 204 秒，视频帧数/音频包数与之相符。
- 这不是离线逐帧编码；帧率会随设备/浏览器变化。参考环境实际平均约 34 fps，接近 30 fps 目标。
- `scripts/full-export-check.mjs` 的运行行为已由本次实测覆盖；仓库内保留该脚本与 `npm run test:full`，默认输出到系统临时目录，避免把 56 MB 成片写进工作区。
- 版本记录：全片实跑之后，应用只加入了“导出对话框在预热/录制期间不可关闭”的并发防护（关闭按钮/Escape/backdrop）以及输出路径脚本调整；录制、编码、保存管线未改。最终版本的 `npm run verify` 已复跑 19/19。全片哈希对应本次实跑版本。

## 7. 截图

- `evidence/frame-00-title.png`、`frame-141-egret.png`、`frame-151-countdown.png`、`frame-151-shen.png`、`frame-170-silence.png`、`frame-181-lamp-off.png`、`frame-201-end.png`：1920×1080 成片帧。
- `evidence/ui-01-title.png`、`ui-02-countdown-lan.png`、`ui-03-deeplink.png`、`ui-04-export-result.png`：1440×900 页面截图。
- `evidence/mobile-390.png`、`mobile-390-script.png`：390×844 移动端截图。
- 参考输入图：`task/inputs/reference/look-01-opening.png`、`look-02-target.png`、`look-03-extension.png`，由参考实现生成。

## 8. 未核实 / 已知限制（必须与上面的结果一起读）

- 只在 **Chrome 159 / Windows** 上跑过浏览器测试；没有 Firefox、Safari、Edge、移动真机或真实触屏设备测试。Node 24.14.0 实跑；Node 22 及更早版本未验证。
- 没有外部专业视觉/前端评审，没有用户研究，没有专业配音。
- 视频导出是实时 MediaRecorder WebM 预览（网页是主交付，WebM 不是离线成片母版）：分辨率 1280×720，帧率随设备变化；容器不写入 duration；ffmpeg 对 Opus 边界有非致命 warning。没有逐帧离线导出，也没有 MP4/H.264 输出。
- 全片录制约 206 秒、约 56 MB；低端设备可能更慢或文件更大。默认验证只跑 2.2 秒片段；全片必须显式运行 `npm run test:full`。
- 字形来自系统字体，不同系统可能行宽/断行略异；主台词安全区和意群断行已固定，减少移植差异。
- 这是原创虚构题，不是真实客户委托，也不是人类设计师/工程师项目；不满足“真实委托”或“人类从业者”这两个特定来源分支，不应被写成满足。
- 没有人类专家签审 rubric；不声称通过任何外部质量认证。
