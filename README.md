# Paseo Office Viewer · 0.3.0

在 Paseo 文件标签里阅读 DOCX、PDF、PPTX，标注修改位置，将意见交给 Agent。打开 [三页中文报告](samples/report.docx)、[双栏论文](samples/paper.pdf) 或 [演示文稿](samples/briefing.pptx)，搜索“检查”应分别有 4、6、3 处。自制的 [Word 修订稿](samples/revised.docx) 可以和原报告做文字对比。

[使用说明](OVERVIEW.md) · [审阅、对比与交接](docs/review.md) · [验收结论和截图](docs/acceptance.md) · [样本生成与基准](docs/samples.md)

**在对话里直接打开本轮改过的文档。** 蓝色 W 代表 Word，橙色投影幕代表 PPT，红色纸页代表 PDF。点图标或文件名进入 Paseo 文件标签，点“并排”在对话旁边打开。没有变更时不显示卡片。没有独立的 Documents 面板。

![本轮文档变更，包含新增的 PDF 和 PPTX 以及更新的 DOCX](evidence/web-turn.png)

在 Web 中，将鼠标停在回复里的文件链接或变更卡片的文件行上，可查看工作区相对路径。链接仍显示原来的文字，路径提示以 `./` 开头，例如 `./报告.docx` 或 `./资料/报告.docx`。Paseo 自带的文件树也会显示三种格式的彩色图标。链接和文件树适配已在 Web 0.22.2 验证，依赖宿主页面结构。详见[适配范围与截图](docs/web.md#文件树与悬浮路径)。

## 在 Paseo 中从来源安装

1. 在 GitHub 仓库页点 **Code → HTTPS**，复制以 `.git` 结尾的地址。也可用 `github:所有者/仓库名`，保留 `github:` 前缀。
2. 在 Paseo 选择目标主机，打开 **设置 → 插件 → ⋯ → 从来源安装**，粘贴地址。确认主机和来源可信后点 **安装**。主机需要启用插件。
3. 等待 **Office Viewer** 显示运行中。首次连接时按提示允许客户端运行插件。更新时可在主机运行 `paseo plugin update paseo-office-viewer`，核对版本后确认。

安装和更新由 **Paseo 主机** 完成。主机需有 Paseo 0.22.2 或更高版本、Git、Node.js 和 npm，并可访问 GitHub 与 npm 包源。已用 Node.js 24 和 npm 11 验证。插件会按锁文件下载构建和运行所需的依赖，自动生成三种阅读器。浏览器所在的电脑无需另装开发工具。预览时无需联网转换文档。

插件和构建脚本会以主机用户的权限运行，客户端代码在 Paseo 内运行。请只安装你信任的来源。参见 [Paseo 插件来源说明](https://paseo.sh/docs/reference/plugins#plugin-sources)。

## 第一次使用

1. 确认当前连接的是安装插件的 Paseo 主机。安装后若尚未看到入口，刷新客户端。在应用授权框核对 **Office Viewer (paseo-office-viewer)** 和主机，选择 **Allow**。
2. 从工作区文件树点开文件。在打开方式中选择 **Office Viewer — paseo-office-viewer** 并点 **Use**。已有默认打开方式时，用文件的打开方式菜单切换。可分别为三种扩展名记住选择。
3. 宽窗格默认居中显示，页面约占一半宽度。中等宽度下尽量保留 576 像素的阅读宽度，手机和窄分栏适合可用宽度。点双向箭头可在适合宽度与自动宽度之间切换，点击百分比恢复 100%。聚焦正文后用 Ctrl / ⌘ + F 搜索，滚动或输入页码跳转。若文件写入中或损坏，请留意旧画面上方的提示。
4. 拖选文字添加批注，或点“审阅”框选图表和评论整页。“交给 Agent”可预览并追加到草稿。批注和引用以明文保存在当前浏览器站点或桌面配置中，清除站点数据会丢失。原文件保持只读。
5. 在插件设置中选择 Office Viewer，可关闭“每轮结束后列出变更的文档”。开关对同一主机上的工作区生效。多个文档插件同时开启时可能各自生成卡片，打开文件时沿用 Paseo 的文件关联。

## 本地构建与安装

以 Node.js 24、npm 11 和 Paseo 0.22.2 验证。命令在插件目录运行。使用目录安装时请保留这个目录及其依赖。插件属于受信任代码，请先审查源码并确认主机已启用插件。

```sh
npm ci --ignore-scripts
npm run build
npm run typecheck
npm test
paseo plugin install "$PWD"
paseo plugin ls
```

同一 ID 已安装时，改动源码后执行 `npm run build && npm run typecheck && paseo plugin reload paseo-office-viewer`。无需修改其他插件的安装目录。要移除本地注册，可执行 `paseo plugin remove paseo-office-viewer`。

## 复测

```sh
# 已缓存配套 Chromium 时跳过此下载，也可通过 CHROME 指定可执行文件
node node_modules/playwright-core/cli.js install chromium
npm run test:frame
npm run test:width
npm run test:long
npm run test:web
npm run test:draft
npm run test:turn
npm run test:source
```

- `test:frame` 在限制网络的浏览器沙箱中依次切换样本，检查中英文查找、错误时保留预览与销毁 Worker。
- `test:width` 测量三种格式在宽窗格、窄分栏和模拟触屏下的页面宽度和居中位置，验证宽度切换、手动缩放及重载。
- `test:long` 自制 6、8、10、20、100 页的 Word 文件，逐页检查正文和页脚，验证跨格式搜索、跳页和末页复制。
- `test:draft` 在 Linux 或 WSL 上启动独立 Paseo，检查 Web 文件树图标、改名刷新、停用还原及审阅草稿交接，确认不自动发送。
- `test:turn` 使用独立主机与模拟 Agent，在流式对话期间修改临时样本，检查卡片过滤、文件标签复用、并排阅读与多轮文件列表。
- `test:source` 在隔离主机的 Web 安装框中填写当前仓库的 Git 地址，验证已提交版本的自动构建、文件卡片和三种预览。默认从本地 Git 克隆，需能下载 npm 包。也可用 `npm run test:source -- github:所有者/仓库名` 检查已发布的同一提交。仅对可信仓库运行。
- `test:web` 在回环地址启动独立 Paseo，使用临时工作区、全新浏览器配置和样本副本。自动化仅在测试实例中允许该插件运行。测试会使用复制粘贴，建议在独立图形会话中运行。实测结果写入 [evidence](evidence/)。
- [Web 记录](docs/web.md) 和 [Linux 桌面记录](docs/desktop.md) 说明实际环境、入口和复测方法。截图只包含自制文件。

## 结构与数据边界

- [主机入口](index.server.ts) 仅对有工作区的前台对话启用[文件信息检查](server/documents.ts)。每轮开始和结束各检查一次，读取目录项、时间戳和大小等元数据。卡片向当前对话提供相对路径、大小和新增或更新状态。不会将文档正文、批注或绝对路径写入卡片。脚本生成和未加入 Git 的文档同样可见。具体限制见[回合卡片验收](docs/web.md#本轮文档变更)。
- [卡片](client/turn-card.tsx) 调用 Paseo 的 `paseo/file` 面板。它显示点击时的现有文件，不保留历史文件副本。
- [入口](index.client.tsx) 注册三个文件面板。[面板](client/panel.tsx) 用 `file.watch` 和 `file.readBytes()` 读取所选文件，合并短时间内的变更。64 MiB 上限在读取前后检查。远程主机仍需完整传输文件。
- [消息协议](shared/transfer.ts) 等待 HtmlFrame 就绪后传送数据。原始块为 512 KiB，Base64 编码后逐块确认。版本号隔离过期消息。框架接收颜色、字节、版本摘要和当前文件的审阅数据。宿主处理持久化、路径和对话草稿。文件不写入标签状态。
- [构建](scripts/build.mjs) 将浏览器代码、样式、Worker、CMaps 和标准字体打入三个独立页面，压缩到 `client/generated/readers.ts`。插件按扩展名展开对应页面，未配置资源或连接域名。Paseo 负责框架隔离，插件本身在受信任的客户端运行。
- [DOCX](reader/docx.tsx) 在开包前检查目录，再流式计量实际解压字节。限 4096 项、96 MiB 解压总量。EigenPal 以查看模式排版，禁用 Google Fonts。保留分页 DOM 供浏览器原生选择，卸载编辑器。查找通过跨文本节点的 Range 高亮。超长文档的一次性排版、DOM 快照和查找会消耗内存，限制不能保证任意异常文档都安全流畅。
- [PDF](reader/pdf.ts) 使用 PDF.js PDFViewer、文字层和查找控制器。使用独立经典 Blob Worker 及内存字体资源，关闭表单与批注交互、XFA 和动态求值，不配置文档脚本。每画布最多 1200 万像素，超大单张图像可能受 4800 万像素限制而不显示。
- [PPTX](reader/pptx.ts) 使用 @file-viewer/pptx 3.4.2 和本地 Worker，和 DOCX 共用解压检查。连续排列全部幻灯片，禁用外链、媒体、动画、自动切换。部分内嵌图表可能缺失。
- [审阅](reader/review.ts) 使用独立的百分比定位层。[本机存储](client/reviews.ts) 对每份文件按主机、工作区、路径隔离，使用 @noble/hashes 2.4.0 计算版本。[交接](client/handoff.tsx) 只写入用户明确选择的草稿。[Word 对比](reader/compare.ts) 按渲染段落做[限量文字对齐](shared/changes.ts)，结果只留在当前预览。
- [公共阅读界面](reader/shell.ts) 在新版本可显示时替换旧画面，按页和页内相对位置尝试恢复。重新打开已关闭的标签时不持久化位置。扫描件按页提示没有文字，暂不做 OCR。

## 依赖与后续选择

锁文件固定版本。EigenPal React / Core 1.9.0 与 PDF.js 4.10.38 均为 Apache-2.0，React 19.1.0、fflate 0.8.2、base64-js 1.5.1 为 MIT。npm 已将旧的 EigenPal 包标为 deprecated。当前选择便于对照已安装的 Office Viewer。发布前需重新评估维护中的包名、版本、只读行为和许可证，并重新跑同一组样本。构建依赖见 [package-lock.json](package-lock.json)，随包的 PDF 资源许可见 [third-party](third-party/)。
