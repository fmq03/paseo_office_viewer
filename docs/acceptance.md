# 双格式原型验收 · 2026-12-23

> **后续发现：长 DOCX 可能出现空白页。** 在 Chromium 隔离阅读器中补测逐页带唯一末尾标记的自制中文报告。6 页样本正常，10、20、100 页样本虽显示正确总页数，但只有前 5 页含正文。跳到末页后仍为空白，查找末页标记也没有结果。原有 3 页和 5 页样本未覆盖这一情况。修复前请用原始 Word 或导出的 PDF 复核长文。
>
> EigenPal 会延迟绘制视口之外的页面。[当前实现](../reader/docx.tsx) 在首批页面出现后复制 DOM 并卸载引擎，空白占位页因此无法继续加载。下轮先修复长文显示，并对中间页、末页、跨页查找和复制进行回归。

**建议继续采用 EigenPal 只读页面和 PDF.js 文字层。** 普通中文报告、双栏论文和扫描件的主路径已在 Paseo 0.22.2 Web 和官方 Linux 桌面客户端中运行。原型无后端入口，没有安装 LibreOffice，未启用在线字体或转换服务。适合作为试读和校对工具，复杂排版定稿仍应核对源文档或导出的 PDF。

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

## 阅读与更新

- 查找“检查”在 DOCX 命中 4 处，在 PDF 命中 6 处。两端用 Ctrl+F 调出查找框，Enter 和 Shift+Enter 可以在中英文结果间前后定位。鼠标拖选标题，Ctrl+C 后粘贴到查找框并比对原文。未在真实聊天框粘贴，未验证双栏跨列复制顺序或 macOS 快捷键。
- 适合宽度模式下将面板缩到 626 像素后，DOCX 为 73%，PDF 为 77%，都保留在第 3 页。[并排预览](../evidence/web-split.png)和[深色界面](../evidence/web-dark.png)另在 Web 实测。
- 6,109,397 字节扫描件分成 12 块传输，提示当前页没有可选文字。长文档跳到第 120 页后只有 4 个画布。Web 在执行中没有检测到阅读框发起的外部 HTTP 请求。离线资源在构建时打包，主机连接仍须可用。
- 打开正常样本前后的 SHA-256 相同。另对 PDF 副本执行清空、连续替换、删除、重建。空文件时旧预览仍可见，最终显示最后写入的版本并保留第 2 页和 100% 缩放。加密、截断文档能提示原因和重试。
- 初版模块 Worker 在受限框架中启动失败。改成经典 Blob Worker 后正常。PDF.js 会在索引新关键词时带回旧计数，现已在等待阶段清空计数。

## 证据和下一步

[Web 实测步骤](web.md) · [Web 原始记录](../evidence/web-results.json) · [桌面实测步骤](desktop.md) · [桌面原始记录](../evidence/desktop-results.json)

| 本次实测 | Web | Linux 桌面 |
| --- | ---: | ---: |
| 通过的自动化检查 | 25 / 25 | 21 / 21 |
| 普通报告首屏 | 1313 ms | 1602 ms |
| 双栏论文首屏 | 745 ms | 944 ms |
| 复杂报告首屏 | 597 ms | 642 ms |
| 扫描件首屏 | 752 ms | 1217 ms |
| 120 页 PDF 首屏 | 572 ms | 943 ms |
| 连续替换至最后版本可见 | 583 ms | 633 ms |
| 整个宿主页面 JS 堆采样峰值 | 341 MiB | 349 MiB |

时间为单次采样，从操作文件树到阅读区可见，包含宿主开销。堆峰值包含 Paseo，未覆盖所有 Worker、原生内存或 GPU。Web 比桌面多验证了深色模式、并排预览、关闭 PDF 标签后 Worker 数量由 1 降为 0，以及文档框架的 HTTP 请求计数。

构建生成的阅读器在压缩并 Base64 编码后，DOCX 约 0.86 MB，PDF 约 2.95 MB。消息限制与阅读器静态代码体积独立。文件名、路径和文档字节均不写入标签状态。单文件上限 64 MiB，ZIP 解压上限 96 MiB。这两个值是原型保护阈值，未经大规模压力测试。

下一步应优先核对日常使用字体、真实报告的自动分页和大 DOCX 内存，再比较维护中的 EigenPal 包。不同设备上的长文档和远程传输速度还需实测。若复杂内容影响校对，可以先让作者提供本地导出的 PDF 进行对照。
