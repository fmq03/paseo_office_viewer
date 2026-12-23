# Paseo Office Viewer · 0.1.0

在 Paseo 文件标签里校对只读 DOCX 和 PDF。打开 [三页中文报告](samples/report.docx)，检查每页的页脚，搜索“检查”应有 4 处。换到 [双栏论文](samples/paper.pdf)，同一关键词应有 6 处。两份文件均为自制样本。

[使用说明](OVERVIEW.md) · [验收结论和截图](docs/acceptance.md) · [样本生成与基准](docs/samples.md)

## 第一次使用

1. 确认当前连接的是安装插件的 Paseo 主机。安装后若尚未看到入口，刷新客户端。在应用授权框核对 **Office Viewer (paseo-office-viewer)** 和主机，选择 **Allow**。
2. 从工作区文件树点开文件。在打开方式中选择 **Office Viewer — paseo-office-viewer** 并点 **Use**。已有默认打开方式时，用文件的打开方式菜单切换。可分别为两种扩展名记住选择。
3. 聚焦正文后用 Ctrl / ⌘ + F 搜索，滚动或输入页码跳转。点击百分比恢复 100%。文件写入中或损坏时，若有旧版画面请留意上方提示。文档更新成功后再继续核对。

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
npm run test:web
```

- `test:frame` 在限制网络的浏览器沙箱中依次切换样本，检查中英文查找、错误时保留预览与销毁 Worker。
- `test:web` 在回环地址启动独立 Paseo，使用临时工作区、全新浏览器配置和样本副本。自动化仅在测试实例中允许该插件运行。测试会使用复制粘贴，建议在独立图形会话中运行。实测结果写入 [evidence](evidence/)。
- [Web 记录](docs/web.md) 和 [Linux 桌面记录](docs/desktop.md) 说明实际环境、入口和复测方法。截图只包含自制文件。

## 结构与数据边界

- [入口](index.client.tsx) 注册两个文件面板。[面板](client/panel.tsx) 用 `file.watch` 和 `file.readBytes()` 读取所选文件，合并短时间内的变更。64 MiB 上限在读取前后检查。远程主机仍需完整传输文件。
- [消息协议](shared/transfer.ts) 等待 HtmlFrame 就绪后传送数据。原始块为 512 KiB，Base64 编码后逐块确认。版本号隔离过期消息。框架只接收展示颜色与字节，不接收路径、凭据或宿主命令。文件不写入标签状态。
- [构建](scripts/build.mjs) 将浏览器代码、样式、Worker、CMaps 和标准字体打入两个独立页面，压缩到 `client/generated/readers.ts`。插件按扩展名展开对应页面，未配置资源或连接域名。Paseo 负责框架隔离，插件本身在受信任的客户端运行。
- [DOCX](reader/docx.tsx) 在开包前检查目录，再流式计量实际解压字节。限 4096 项、96 MiB 解压总量。EigenPal 以查看模式排版，禁用 Google Fonts。保留分页 DOM 供浏览器原生选择，卸载编辑器。查找通过跨文本节点的 Range 高亮。超长文档的一次性排版、DOM 快照和查找会消耗内存，限制不能保证任意异常文档都安全流畅。
- [PDF](reader/pdf.ts) 使用 PDF.js PDFViewer、文字层和查找控制器。使用独立经典 Blob Worker 及内存字体资源，关闭表单与批注交互、XFA 和动态求值，不配置文档脚本。每画布最多 1200 万像素，超大单张图像可能受 4800 万像素限制而不显示。
- [公共阅读界面](reader/shell.ts) 在新版本可显示时替换旧画面，按页和页内相对位置尝试恢复。重新打开已关闭的标签时不持久化位置。扫描件按页提示没有文字，暂不做 OCR。

## 依赖与后续选择

锁文件固定版本。EigenPal React / Core 1.9.0 与 PDF.js 4.10.38 均为 Apache-2.0，React 19.1.0、fflate 0.8.2、base64-js 1.5.1 为 MIT。npm 已将旧的 EigenPal 包标为 deprecated。当前选择便于对照已安装的 Office Viewer。发布前需重新评估维护中的包名、版本、只读行为和许可证，并重新跑同一组样本。构建依赖见 [package-lock.json](package-lock.json)，随包的 PDF 资源许可见 [third-party](third-party/)。
