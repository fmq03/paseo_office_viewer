# Office Viewer 验收 · 2026-12-25

## Word 长文档加载

运行 `npm run build` 和 `npm run test:long` 可复现[长文档检查](../tests/long-docx.mjs)。样本由仓库中的中文报告生成，每页使用独立标记、手动分页和动态页脚。此次验证覆盖 Chromium 和本地 Paseo Web。未在 Windows 或独立桌面客户端复测。

- 首次打开 100 页 DOCX 时，先显示开头预览，暂时隐藏页眉和页脚。确认后台排版成功，正式页面替换预览后保留滚动位置。
- 对 6、8、10、20、100 页文档逐页检查标记和页脚。100 页样本在 850 × 900 的阅读框中跳到末页时挂载了 4 页正文。回到中间页可重新显示原文，跨格式查找能高亮开头及末页，末页支持选中复制。
- 后台排版中切换文件版本后仍能查看正文。从差异清单跳到第 37 页并保存批注，页码和引文正确。禁用 OffscreenCanvas 后检查了主线程分页和末页跳转。
- 传输按 512 KiB 分块确认，进度显示由阅读器确认的字节比例。Word 文件仍需完整读取。DOCX 的解压和解析在主线程进行，后台排版与预览仅用于较长 DOCX。旧版 DOC 仍要先测量全部正文，翻页时复用已生成的内容。

Paseo Web 回归覆盖三页报告的分页、图片和表格，五页复杂样本的公式、脚注与末节，以及自动换版、手选旧稿、批注、分栏和离线预览。合成样本仅核对功能，未测算真实长报告的耗时与内存上限。

## 0.4.0 旧版 Office 和 Excel

[Web 验收记录与截图](web.md#旧版-office-和-excel) 覆盖 DOC、PPT、XLS、XLSX 的文件树、变更卡片与预览，以及 Excel 单元格批注、模拟 Agent 草稿和变更复核。四个新增格式只验证了 Chromium 和 Paseo Web，桌面记录仍为原版三种格式。旧版 DOC 重新分页，PPT 只查看静态内容。工作簿以单元格为主，显示已存公式结果，未对原文件做重算或回写。

## 0.3.0 对话卡片

[Web 实测](web.md#本轮文档变更) 验证了多轮流式对话、变更过滤、文件标签复用和并排打开。卡片由新增的主机端钩子生成，下面保留 0.2.0 的阅读和审阅基线。0.3.0 的卡片未单独在桌面客户端实测。

## 0.2.0 阅读与审阅基线

DOCX、PDF、PPTX 三种格式均在 Paseo 0.22.2 Web 与官方 Linux 桌面客户端中验证。审阅面板随文件标签打开。批注保存在浏览器站点或桌面配置中，不修改原文件。插件无后端入口，未启用在线字体或转换服务。复杂排版定稿仍应核对源文档或导出的 PDF。

**0.1 版长 Word 的空白页问题已修复。** 旧版在 EigenPal 尚未绘制全部页面时复制 DOM，10、20 和 100 页样本只有前 5 页有正文。0.2 版先让 EigenPal 绘完所有页，再克隆和卸载。此方案已由按需绘制替代。[独立 Chromium 回归](../tests/long-docx.mjs) 对 6、8、10、20、100 页的分页样本逐页验证正文标记、当前页和总页数，核对中间页和末页跳转、跨格式搜索、末页选中和复制。同步更新搜索定位页也修复了关闭查找框时偶发跳回首页的问题。一次性排版会增加大型 DOCX 的首屏开销。

## 验收范围

- 共存测试中，CLI 确认 `paseo-office-viewer` 和 `paseo-doc-viewer` 均为 `running`。临时浏览器配置仅启用 Office Viewer，未改动已有文件关联。
- 完整测试在独立主机和临时工作区的样本副本上运行。Web 使用 Chromium 130，Linux 桌面版使用官方 Electron 44.12.2、Chromium 152 和 Xvfb。两者均在 WSL2 Ubuntu 20.04.6 通过回环地址访问测试主机。Windows 客户端未测试。
- 对照组使用本机 Office Viewer 4.2.3 阅读页面与模拟的 VS Code 消息。详见[基准复现](samples.md)。截图为 100% 缩放，普通阅读面板宽 1024 CSS 像素，包含不同高度的工具栏。Word 使用本机中文字体。未验证 Microsoft Word 的原生分页。

## 逐页对照

| 样本 | Office Viewer 4.2.3 | Paseo Web | Paseo Linux 桌面 |
| --- | --- | --- | --- |
| 普通报告首页 | [基准](../evidence/baseline-report-1.png) | [Web](../evidence/web-report-1.png) | [桌面](../evidence/desktop-report-1.png) |
| 普通报告末页 | [基准](../evidence/baseline-report-3.png) | [Web](../evidence/web-report-3.png) | [桌面](../evidence/desktop-report-3.png) |
| 双栏论文首页 | [基准](../evidence/baseline-paper-1.png) | [Web](../evidence/web-paper-1.png) | [桌面](../evidence/desktop-paper-1.png) |
| 双栏论文末页 | [基准](../evidence/baseline-paper-3.png) | [Web](../evidence/web-paper-3.png) | [桌面](../evidence/desktop-paper-3.png) |
| 复杂报告首页 | [基准](../evidence/baseline-complex-1.png) | [Web](../evidence/web-complex-1.png) | [桌面](../evidence/desktop-complex-1.png) |
| 复杂报告末页 | [基准](../evidence/baseline-complex-5.png) | [Web](../evidence/web-complex-last.png) | [桌面](../evidence/desktop-complex-last.png) |

普通报告的三处标题与手动分页一致，三个页脚按顺序显示第 1 至第 3 页，总页数为 3。首图清晰，表格为四列，东湖、南园、北站、西城的数量及状态在对应行中。三端的复杂样本都是 5 页，测试检查了公式、脚注和最后一节文字。未逐个核对 96 行跨页表格、公式位置或任意浮动对象。

## 审阅、对比与交接

| 操作 | Web | Linux 桌面 |
| --- | --- | --- |
| PPTX 中文、图形、嵌入图片、表格 | [首页](../evidence/web-briefing-1.png) · [图](../evidence/web-briefing-2.png) · [表](../evidence/web-briefing-3.png) | [首页](../evidence/desktop-briefing-1.png) · [图](../evidence/desktop-briefing-2.png) · [表](../evidence/desktop-briefing-3.png) |
| 选文和框选区域、交接预览 | [审阅](../evidence/web-review.png) | [审阅](../evidence/desktop-review.png) |
| Word 自动换版与手动选择旧稿 | [三处差异](../evidence/web-changes.png) | [三处差异](../evidence/desktop-changes.png) |

- 选中 PPTX 标题和框选图片后，在预览中核对版本摘要、原文、坐标和意见。切换文件没有串用批注，重新打开可以恢复。Word 测试了编辑、解决、重新打开、二次确认删除。PDF 测试了整页意见、换版待复核、禁止交接旧意见和手动标记已审阅。
- Word 对比识别了标题、表格数字和第 3 页正文的变化。先自动比较，再测试误选损坏文件、手选正确旧版和跳转到新版段落。未验证图像、格式、原生修订的差异。使用边界见[审阅说明](review.md)。
- 另在 Web 的[独立模拟对话](../tests/agent-draft.mjs) 验证已有草稿保留，追加内容与预览逐字相同，输入框获焦，模拟 Agent 空闲且最后收到消息的时间不变。未在真实对话中提交消息。

## 阅读与更新

- 查找“检查”在 DOCX 命中 4 处，在 PDF 命中 6 处，在 PPTX 命中 3 处。两端用 Ctrl+F 调出查找框，Enter 和 Shift+Enter 可以在中英文结果间前后定位。鼠标拖选标题，Ctrl+C 后粘贴到查找框并比对原文。未在真实聊天框粘贴，未验证双栏跨列复制顺序或 macOS 快捷键。
- 适合宽度模式下将面板缩到 626 像素后，DOCX 为 73%，PDF 为 77%，都保留在第 3 页。[并排预览](../evidence/web-split.png)和[深色界面](../evidence/web-dark.png)另在 Web 实测。
- 6,109,397 字节扫描件分成 12 块传输，提示当前页没有可选文字。长文档跳到第 120 页后只有 4 个画布。Web 在执行中没有检测到阅读框发起的外部 HTTP 请求。离线资源在构建时打包，主机连接仍须可用。
- 打开正常样本前后的 SHA-256 相同。另对 PDF 副本执行清空、连续替换、删除、重建。空文件时旧预览仍可见，最终显示最后写入的版本并保留第 2 页和 100% 缩放。加密、截断文档能提示原因和重试。
- 初版模块 Worker 在受限框架中启动失败。改成经典 Blob Worker 后正常。PDF.js 会在索引新关键词时带回旧计数，现已在等待阶段清空计数。

## 证据和下一步

[Web 实测步骤](web.md) · [Web 原始记录](../evidence/web-results.json) · [桌面实测步骤](desktop.md) · [桌面原始记录](../evidence/desktop-results.json)

| 本次实测 | Web | Linux 桌面 |
| --- | ---: | ---: |
| 通过的自动化检查 | 33 / 33 | 29 / 29 |
| 普通报告首屏 | 1368 ms | 1451 ms |
| 双栏论文首屏 | 708 ms | 943 ms |
| 三张幻灯片首屏 | 475 ms | 555 ms |
| 复杂报告首屏 | 613 ms | 622 ms |
| 扫描件首屏 | 1031 ms | 1213 ms |
| 120 页 PDF 首屏 | 563 ms | 897 ms |
| 连续替换至最后版本可见 | 587 ms | 580 ms |
| 整个宿主页面 JS 堆采样峰值 | 393 MiB | 310 MiB |

时间为单次采样，从操作文件树到阅读区可见，包含宿主开销。堆峰值包含 Paseo，未覆盖所有 Worker、原生内存或 GPU。Web 比桌面多验证了深色模式、并排预览、关闭 PDF 标签后 Worker 数量由 1 降为 0，以及文档框架的 HTTP 请求计数。

构建生成的阅读器在压缩并 Base64 编码后，本次更新后 DOCX 约 0.57 MB，PDF 约 2.96 MB，PPTX 约 0.59 MB。消息限制与阅读器静态代码体积独立。文件名、路径和文档字节均不写入标签状态。单文件上限 64 MiB，ZIP 解压上限 96 MiB。这两个值是原型保护阈值，未经大规模压力测试。

下一步应优先核对日常使用字体、真实报告的自动分页和大 DOCX 内存，再比较维护中的 EigenPal 包。不同设备上的长文档和远程传输速度还需实测。若复杂内容影响校对，可以先让作者提供本地导出的 PDF 进行对照。
