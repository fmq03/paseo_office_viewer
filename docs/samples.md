# 样本与 Office Viewer 对照

所有样本均使用虚构的绿道观察数据，在本机生成。直接打开 [samples](../samples/) 目录中的文件即可。读写恢复实验请使用副本。

| 文件 | 核对方法 |
| --- | --- |
| [report.docx](../samples/report.docx) | A4，共 3 页。第二、三页用段前分页，页脚由 `PAGE` 和 `NUMPAGES` 域计算。逐页核对“第 1 页 / 共 3 页”至“第 3 页 / 共 3 页”。首页图表为嵌入 PNG，四行数据依次是 86、124、92、68，下方有四列表格。第二页有缩进和项目符号。第三页末有 END OF REPORT。查找“检查”共 4 处。 |
| [paper.pdf](../samples/paper.pdf) | A4，共 3 页，中英文双栏。含嵌入的中文子集字体、矢量条形图和算式。查找“检查”共 6 处，查找 Pedestrian 共 3 处。试选连续两列并检查复制顺序。 |
| [briefing.pptx](../samples/briefing.pptx) | 16∶9，共 3 张幻灯片。首页深蓝背景、青绿色示意图由矩形和圆形组成。第 2 页嵌入报告中的 1200 × 370 像素 PNG。第 3 页为 5 行 4 列的原生表格，南园一行应显示 124、13、待复核。查找“检查”和 FIELD NOTES 各有 3 处。 |
| [scan.pdf](../samples/scan.pdf) | 3 页模拟扫描件，6,109,397 字节。每页 12 行，末行编号 36。画面上有“检查”字样，文字层无匹配。 |
| [long.pdf](../samples/long.pdf) | 120 页，每页有“检查”，末页有 Station 120。用来检查长距离跳转、文字层和画布回收。 |
| [complex.docx](../samples/complex.docx) | 观察跨页表格、分节、页眉页脚、公式和脚注。表格 96 行数据，末行“96 / 西城 / 68 / 12”，分节后显示“分节后的最后一页”。自动分页差异单独记录。 |
| [encrypted.pdf](../samples/encrypted.pdf) | 需要密码，预期提示无法打开。 |
| [corrupt.pdf](../samples/corrupt.pdf)、[corrupt.docx](../samples/corrupt.docx)、[corrupt.pptx](../samples/corrupt.pptx) | 故意截断的文件，应能提示损坏并支持替换后恢复。 |

## 对照截图

另有一组 [Word 文字对比样本](review.md)。用 `node scripts/revised-sample.mjs` 从原报告生成 [revised.docx](../samples/revised.docx)。第 1 页标题和表格各改一处，第 3 页正文改一处，嵌入图片保持原样。

在 WSL2 Ubuntu 20.04.6 上，以 Chromium 130.0.6723.31 离线加载已安装的 Office Viewer 4.2.3 的 Word 和 PDF 阅读页面。脚本模拟 VS Code 的 `init` 与 `open` 消息，传入自制样本和只读标志。没有启动 VS Code，故截图只能用来对照扩展阅读页面。截图视口 1024 × 1280 CSS 像素，缩放 100%，Word 纸宽约 794 像素。PDF 关闭缩略图栏。Word 指定 Microsoft YaHei，PDF 使用 Noto Sans SC 子集和 Helvetica。

| 样本 | 实测分页 | 首页 | 末页 |
| --- | --- | --- | --- |
| 普通报告 | 3 页，逐页页脚断言通过 | [第 1 页](../evidence/baseline-report-1.png) | [第 3 页](../evidence/baseline-report-3.png) |
| 双栏论文 | 3 页 | [第 1 页](../evidence/baseline-paper-1.png) | [第 3 页](../evidence/baseline-paper-3.png) |
| 复杂报告 | 5 页，首页表格到 22 行，页脚上方显示脚注 | [第 1 页](../evidence/baseline-complex-1.png) | [第 5 页](../evidence/baseline-complex-5.png) |

项目依赖安装后，执行 `node scripts/baseline.mjs` 更新截图。脚本默认读取 `~/.vscode-server/extensions/cweijan.vscode-office-4.2.3`，可通过 `OFFICE_VIEWER_DIR` 指向另一个本机安装位置。Chromium 默认使用 Playwright 缓存，可通过 `CHROME` 指定浏览器路径。扩展资源从本机读取，其他页面请求在 Playwright 中拦截。

## 重新生成样本

仅在需要更新样本时执行以下命令，会覆盖同名文件。建议使用独立的 Python 虚拟环境。生成器使用 Noto Sans SC 可变 TTF 字体，可通过环境变量 `NOTO_SC` 指定其路径。

```sh
python3 -m pip install python-docx==1.1.2 fonttools==4.57.0 reportlab==4.2.5 Pillow
NOTO_SC=/usr/local/share/fonts/WindowsFonts/NotoSansSC-VF.ttf python3 scripts/samples.py
```

本机生成时使用 Python 3.8 和 Pillow 7.0.0。不同字体、库版本或 DOCX 的归档时间可能使文件字节变化。做只读检查时请比较同一次生成的文件在打开前后的哈希。

演示文稿复用本项目 `samples/report.docx` 中的图表。保留该文件后，在项目根目录运行以下命令即可单独更新两份 PPTX 样本。

```sh
python3 -m pip install python-pptx==1.0.2 XlsxWriter==3.2.0
python3 scripts/slides-sample.py
```

## 旧版 Office 文件和 Excel 工作簿

这四份样本使用同一组虚构的绿道设施预算。DOC、PPT 和 XLS 均为 OLE 复合文档，XLSX 使用 OOXML。打开现有样本无需安装 Java 或办公软件。

| 文件 | 核对方法 |
| --- | --- |
| [legacy.doc](../samples/legacy.doc) | 标题为“城市绿道设施更新简报”。正文中“检查”出现两次。四行两列表格含表头，三个金额依次为 960、2000、2160。表后有一张嵌入的 PNG 条形图，图下还有一段正文。 |
| [legacy.ppt](../samples/legacy.ppt) | 两张 16∶9 幻灯片。首页标题为“三项设施共需 5,120 元”，三条矩形从上到下依次变长。第二页标题为“验收前的现场检查”，末项为“日落后逐盏检查照明范围。” |
| [budget.xls](../samples/budget.xls)、[budget.xlsx](../samples/budget.xlsx) | 两个工作簿数据相同。每个工作表的标题合并了 `A1:D1`。“项目预算”的 `D3:D5` 是数量乘以单价，`D6` 的公式为 `SUM(D3:D5)`，合计 5,120.00 元。“执行记录”的 `A3:A5` 是 2026 年 5 月 4 日至 6 日的日期，`D5` 为“待复核”。 |

测试范围批注时，在“项目预算”选中 `B3:D5` 并添加批注。切到“执行记录”后从批注返回，核对工作表名、选区和三笔金额。这两份工作簿都保存了公式结果，显示合计只能验证读取缓存值。样本未覆盖公式重算、复杂 Word 分页或幻灯片动画。

### 重新生成这四份样本

生成脚本 [legacy-samples.java](../scripts/legacy-samples.java) 需要 JDK 11 或更高版本，以及 Apache POI 5.4.1 的 `poi-scratchpad`、`poi-ooxml` 与它们的运行时依赖。以下命令在项目根目录运行，会覆盖上述四个同名文件。示例用 Coursier 的 `cs` 从 Maven 仓库获取依赖，首次运行需要联网。

```sh
classpath="$(cs fetch --classpath org.apache.poi:poi-scratchpad:5.4.1 org.apache.poi:poi-ooxml:5.4.1)"
java -Djava.awt.headless=true -cp "$classpath" scripts/legacy-samples.java
```

若已将所有依赖的 JAR 放在同一目录，可跳过下载，直接用 `java -Djava.awt.headless=true -cp '/path/to/jars/*' scripts/legacy-samples.java` 离线生成。脚本会回读 DOC 的正文、表格行数和图片数，并在写入工作簿前核对合计。不同系统的默认字体可能影响 DOC 内嵌图表的字形和文件哈希。
