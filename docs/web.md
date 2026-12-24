# Paseo Web 文件面板验收

2026-12-23 在 WSL2 Ubuntu 20.04.6 上，用 Paseo CLI 和自带 Web 客户端 0.22.2、Node 24.15.0、Playwright 1.48.2 及无头 Chromium 130.0.6723.31 验证。浏览器连接本机回环地址。文档在工作区文件树中打开，走真实的插件加载、读取、文件监听、HtmlFrame 和消息传输流程。

## 复测

需要 Bash、Node、npm、Paseo CLI、可用的 Chromium 及中文字体。项目已带[自制样本](samples.md)。在根目录执行以下命令，若已有 Chromium，可跳过下载并设置 `CHROME` 为浏览器可执行文件路径。

```bash
npm ci --ignore-scripts
node node_modules/playwright-core/cli.js install chromium
bash scripts/web.sh
npm run test:width
npm run test:long
npm run test:draft
npm run test:turn
```

[入口脚本](../scripts/web.sh) 会构建并检查类型，在临时目录创建隔离的 Paseo 主机及工作区，关闭中继，复制样本，按路径安装插件。浏览器使用全新配置，只在插件名和本次临时主机 ID 匹配时接受运行授权。测试结束关闭实例并清理临时目录。测试会覆盖 `evidence/web-*` 的旧结果。桌面端复测见[独立说明](desktop.md)。

## 默认阅读宽度

2026-12-24 在 Paseo Web 的 1440 像素窗格内检查 [Word](../evidence/web-report-auto.png) 和 [PDF](../evidence/web-paper-auto.png)。两者居中显示，纸张占去除滚动条后约一半宽度。工具栏中的百分比表示相对纸张原始尺寸的缩放率。

[宽度测试](../tests/width.mjs) 测量 DOCX、PDF、PPTX 的页面边界，覆盖 1440 像素宽窗格、620 像素分栏，以及 390 和 844 像素的模拟触屏。验证了宽度模式切换、手动恢复 100%、调整窗格和重新加载。手机使用 Chromium 模拟，未在实体手机上验证。

## 文件树与悬浮路径

Paseo 0.22.2 没有注册原生文件树图标的插件接口。[Web 适配](../client/web.ts)在客户端观察文件树的挂载和卸载，在树内根据已显示的文件名识别 DOCX、PPTX 和 PDF，仅替换通用文件图标的外观。无需读取文档、请求额外的文件列表或改写宿主文件。适配仅在 Web 环境启用，影响该客户端内匹配的文件树。若宿主更新后元素结构不再匹配，将沿用原图标。

[浅色](../evidence/web-file-tree.png)和[深色](../evidence/web-file-tree-dark.png)测试覆盖三种图标、大小写扩展名以及名称以 `.docx` 结尾的文件夹。刷新后，改名为 TXT 的 PDF 恢复普通文字文件图标。停用插件后，原有的默认图标可见。

鼠标停在卡片的文件行上时，浏览器显示以 `./` 开头的完整相对路径。对话正文中可识别的 Markdown 文件链接由 Paseo 自己显示路径提示。包含空格的链接可写成 `[查看文档](./中文目录/Office%20Viewer.docx)`。

## 本轮文档变更

0.3.0 使用 [Paseo 内置模拟 Agent](../tests/agent-draft.mjs) 与[独立浏览器用例](../tests/turn-browser.mjs) 验证。无变化的第一轮没有卡片。第二轮流式输出时，脚本更新了 Word，向中文子目录加入 PPTX 和 PDF，并写入隐藏文件、Office 临时锁文件和普通文本。结束后只有一张卡片，三份文档的状态、大小和目录均正确。见[常规窗口](../evidence/web-turn.png)和[窄窗口深色主题](../evidence/web-turn-dark.png)。

三种格式在常规窗口中使用 32 像素的彩色图标。浏览器缩至 390 像素宽并切换到深色主题后，卡片宽 358 像素，图标缩至 24 像素，三行均无横向溢出。

点击“并排”后，Word 修订稿在对话旁打开，点击蓝色 W 图标复用已有标签。点击子目录内的 PPTX 文件名后，原生文件标签显示幻灯片。并排打开 PDF 后原对话仍可见。第三轮加入六份 PDF，独立卡片默认显示四份，其余两份可展开和收起。原有 33 项 Web 检查、模拟对话草稿交接和 16 项单元测试通过。

按以下边界理解结果。

- 检查范围是本轮所在的工作区，包含脚本和手动写入。并发修改也可能出现。依据文件元数据判断，时间戳变化可能触发更新，无法确定实际作者。极短时间内的写入与异步检查可能有先后偏差。
- 跳过后台助手、隐藏路径、符号链接、锁文件和常用依赖目录。删除的文件不列入卡片。检查不会定时轮询。关闭设置后不再生成新卡片，已有卡片仍可用。没有记录开头的回合不会补卡。
- 每次检查最多访问 5 万个目录项，每个目录最多 8000 项，最多 5000 份文档、20 层子目录，按 5 秒时间预算停止。达到上限或部分目录不可读时，有结果的卡片会提示检查不完整。最多列出 80 份文档，按编码后的字节数进一步限制，余项显示数量。
- 历史卡片打开当前路径的最新文件，无法还原当时的内容。若多个插件都支持该扩展名，由 Paseo 决定文件打开方式。卡片不会自动发送对话消息。

## 核对结果

| 项目 | 实测与证据 |
| --- | --- |
| 普通 DOCX | 手动分页对应三个标题。页脚依次显示第 1、2、3 页和总页数 3。检查首页嵌入图片、表格数据和末页。见[首页](../evidence/web-report-1.png)、[末页](../evidence/web-report-3.png)、[窄栏](../evidence/web-report-narrow.png)。 |
| PDF | 双栏论文 3 页。查找“检查”命中 6 处。文档切到 120% 后能恢复 100%。见[首页](../evidence/web-paper-1.png)、[末页](../evidence/web-paper-3.png)、[窄栏](../evidence/web-paper-narrow.png)、[深色主题](../evidence/web-dark.png)。 |
| PPTX | [第 1 张](../evidence/web-briefing-1.png) 检查中文标题、形状和查找。[第 2 张](../evidence/web-briefing-2.png) 验证嵌入图像尺寸。[第 3 张](../evidence/web-briefing-3.png) 核对原生表格的列数与南园一行。 |
| 查找与复制 | 三种格式都实测 Ctrl+F、中英文查询、Enter 与 Shift+Enter。鼠标拖选标题，用 Ctrl+C 复制、Ctrl+V 粘贴到查找框并逐字核对。双栏跨列选取顺序待核对。 |
| [审阅](../evidence/web-review.png) | PPTX 标题选文、跨页框选图表、清单预览、重开恢复。Word 批注编辑、解决、重新打开和删除。PDF 整页批注与换版待复核。不同文件互相隔离，换版后旧批注不可交接。 |
| [Word 文字对比](../evidence/web-changes.png) | 同路径改写与手选本机旧稿均识别三处改动，覆盖标题、表格、正文。点击结果可跳到第 3 页。手选损坏旧稿时当前预览仍可用。 |
| 长 Word | 独立沙箱逐页核对 6、8、10、20、100 页样本的标记与页脚，测试跨格式查找和第 100 页复制。 |
| 交接 | [独立模拟对话](../tests/agent-draft.mjs) 中草稿的已有中文和表情保留，后面追加两个换行与完整预览，输入框获得焦点。模拟 Agent 保持空闲，最后收到用户消息的时间未变。 |
| 复杂 DOCX | 5 页。检查公式、脚注和末节文字可检出，未核对所有单元格和数学排版。见[首张](../evidence/web-complex-1.png)、[末张](../evidence/web-complex-last.png)。 |
| 页面和传输 | 6,109,397 字节的[扫描 PDF](../evidence/web-scan.png) 经过 12 块传输，显示无文字提示。长 PDF 可跳至第 120 页，稳定后仅保留少量画布。 |
| 错误和更新 | 损坏文档及加密 PDF 显示原因和重试。对副本清空后保留原预览，连续四次替换后显示最后版本并保留第 2 页及 100% 缩放。删除后提示，重建后恢复。 |
| 标签与分栏 | 文件树连续点击会复用当前预览标签。快速切换三次后，最后显示的文档与文件名一致。选择右键菜单的 `Open to the side` 可让 [PDF 和 DOCX 同时显示](../evidence/web-split.png)，两边可独立翻页。关闭 PDF 标签会释放 Worker。 |

[机器记录](../evidence/web-results.json) 中的 `readyMs` 从点击文件开始计时，至预览可见并读到页数。每个文件保留第一次采样。网络延迟、字体和缓存会影响结果。`peakHostJsHeapMiB` 为每 100 毫秒采样的宿主页面 JavaScript 堆峰值，包含 Paseo 本身，无法反映浏览器总内存。浏览器测试阻断外部 HTTP 请求并记录文档帧的请求次数。未测断网后启动、跨机器中继或 Windows 字体。
