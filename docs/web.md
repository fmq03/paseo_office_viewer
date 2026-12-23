# Paseo Web 文件面板验收

2026-12-23 在 WSL2 Ubuntu 20.04.6 上，用 Paseo CLI 和自带 Web 客户端 0.22.2、Node 24.15.0、Playwright 1.48.2 及无头 Chromium 130.0.6723.31 验证。浏览器连接本机回环地址。文档在工作区文件树中打开，走真实的插件加载、读取、文件监听、HtmlFrame 和消息传输流程。

## 复测

需要 Bash、Node、npm、Paseo CLI、可用的 Chromium 及中文字体。项目已带[自制样本](samples.md)。在根目录执行以下命令，若已有 Chromium，可跳过下载并设置 `CHROME` 为浏览器可执行文件路径。

```bash
npm ci --ignore-scripts
node node_modules/playwright-core/cli.js install chromium
bash scripts/web.sh
npm run test:long
npm run test:draft
```

[入口脚本](../scripts/web.sh) 会构建并检查类型，在临时目录创建隔离的 Paseo 主机及工作区，关闭中继，复制样本，按路径安装插件。浏览器使用全新配置，只在插件名和本次临时主机 ID 匹配时接受运行授权。测试结束关闭实例并清理临时目录。测试会覆盖 `evidence/web-*` 的旧结果。桌面端复测见[独立说明](desktop.md)。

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
