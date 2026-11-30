# Inter 与思源黑体的桌面排印设计

排印设计已确认。Inter 显示英文、半角数字、货币符号及其覆盖的标点，思源黑体简中版显示汉字和中文全角标点。概览、会话、项目、分析和设置页面共用这一顺序。用户切换界面语言后，英文模型名和中文项目名仍按各自的字形渲染。[实施计划与验收记录](../plans/2026-11-30-inter-source-han-typography.md)

## 设计效果

![已选字体在紧凑概览和会话详情中的设计样稿](assets/inter-source-han-typography/layout-preview.png)

样稿使用生产组件、真实字体和合成数据在 Electron 中渲染。概览优先保住金额的整行读数，会话详情则把宽度留给需要逐字核对的模型标识。[1104px 概览整页](assets/inter-source-han-typography/overview-compact.png) · [1280px 概览整页](assets/inter-source-han-typography/overview-default.png) · [1280px 会话详情整页](assets/inter-source-han-typography/session-detail.png)

## 字号与阅读层级

以下像素值按默认根字号 16px 换算，样式使用项目现有的 rem 字号变量。侧栏分组与图表刻度各用自己的字号角色，可独立调整。主指标和列表数字按末位对齐的需要启用等宽数字。[字号变量](../../../src/renderer/styles/tokens.css) · [跨页面视觉约定](2026-11-29-cross-page-visual-alignment-design.md)

| 位置 | 设计值 | 阅读行为 |
| --- | --- | --- |
| 页标题 | 常规 34px、紧凑 30px，700，行高 1.2 | 中文使用自然字距。标题和右侧日期或操作之间保留换行空间 |
| 面板标题、列表名称 | 面板标题约 19–20px / 700，主名称 15px / 600 | 首先读到项目、会话或分组名称，再读摘要和时间 |
| 正文、表格、设置说明 | 正文 13px / 400，列内模型名 13px / 600，多行说明行高 1.5 | 段落按词与中文标点自然折行，表格行高跟随内容 |
| 侧栏分组、辅助说明 | 中文侧栏分组 12px / 600、自然字距，辅助说明通常 12px / 400 | 优先改善侧栏「洞察」「控制」的小字。英文侧栏可沿用大写标签的字距 |
| 概览主指标、会话表数值 | 主指标 28px / 700，会话列表总量 20px / 600 | 读数使用 Inter 等宽数字，同列右对齐；卡片中的标题、读数和说明保持左对齐 |
| 趋势坐标刻度 | 沿用图表的 10px 档 | 刻度与为纵轴留宽的隐藏测量文字同步使用同一字体、字号和数字特性 |

表单控件、菜单、提示和 SVG 文字继承界面字体。代码片段沿用等宽字体，罕见汉字、特殊符号和 emoji 交给操作系统补字。四套主题共用排印规则，文字颜色继续取主题变量。

## 三个关键场景

**概览金额与长数字。** 同一台 Windows 的合成样例中，宽 1104px 时四列卡片的数字区域只有 171px，Inter 的 `US$129.048` 需要约 172px。设计在这一宽度使用两列两行，1280px 的常规样例仍为一行四张；顺序始终为本地估算费用、总 Token、输出 Token、会话。换列按指标区域可用宽度判断，卡片内完整读数作为一个整体。较长金额如 `US$11,874.2664` 应先获得相邻卡片的可用余量，必要时减少列数。极端放大到一列仍放不下时，允许在该读数内用键盘横向查看完整值。保留用户选择的 Token 单位、金额精度、数字分组和计价说明。[概览](../../../src/renderer/components/Overview.tsx) · [Token 显示单位](2026-11-30-token-display-units-design.md)

**会话详情的模型列。** 宽 1280px 时，合成模型名 `codex-preview-2026-11-18` 在 13px / 600 的 Inter 下约需 189px；原有首列约 177px。给模型列约 200px 的内容宽度，优先从「强度」「回合数」等短字段分配空间，保留两列 Token 的右对齐和完整读数。更窄时沿用详情面板上下排列；更长的标识可在连字符等分隔处折行，连续长串最后允许按字符换行。完整模型名可读、可选择、可复制，保留行表头语义。项目长路径仍在已有展开详情中读全。[会话详情](../../../src/renderer/components/SessionExecutionDetails.tsx) · [表格布局](../../../src/renderer/styles/views.css)

**设置说明和图表。** 实测设置页 13px 的「本地只读」说明包含 `JSONL` 和 `Codex`，换字体后整句从约 374px 增至 383px；正常 1024px 和 1280px 窗口均可一行显示。说明区域按实际行数增高。趋势图则为最长的格式化刻度留出足够空间，同时保留键盘聚焦数据点后读取完整值的入口。[设置页](../../../src/renderer/components/SettingsView.tsx) · [趋势图](../../../src/renderer/components/Overview.tsx)

## 本地字体与发行

| 上游原文件 | 可变字重 | 预览使用的文件大小 |
| --- | --- | ---: |
| [Inter v4.1 正体 WOFF2](https://github.com/rsms/inter/blob/v4.1/docs/font-files/InterVariable.woff2) | 100–900 | 352,240 字节 |
| [Adobe 思源黑体 CN VF 2.005 正体 WOFF2](https://github.com/adobe-fonts/source-han-sans/blob/release/Variable/WOFF2/OTF/Subset/SourceHanSansCN-VF.otf.woff2) | 250–900 | 7,995,716 字节 |

两份原文件共约 7.96 MiB，安装包增量以实际构建为准。为便于复现，样稿中 Inter 的 SHA-256 为 `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3`，思源黑体的 SHA-256 为 `7087698d52240614659957608d8c4ad446759aee3208409dc9f566412e7af8f4`。保留官方简中地区字库，项目名、会话名等动态输入也按同一字库覆盖。两款字体各自的版权声明及完整 OFL 1.1 许可证随应用提供，建议放在已安装应用可直接打开的 `resources/licenses/fonts/` 下。[Inter 许可证](https://raw.githubusercontent.com/rsms/inter/v4.1/LICENSE.txt) · [Adobe 许可证](https://raw.githubusercontent.com/adobe-fonts/source-han-sans/release/LICENSE.txt)

通过基础 CSS 的两条本地 `@font-face` 引用随包 WOFF2，让 Vite 生成离线资源地址。两种字体使用应用专属 CSS 家族别名，避免本机同名字体抢先命中。根字体栈依次为内置 Inter、内置思源黑体、Segoe UI、Microsoft YaHei UI 和系统无衬线字体。字体栈集中到共享变量，由后加载的旧视图样式继承。两条声明均使用 `font-display: swap`，全局保留 `font-synthesis: none`。字体按实际字符需要加载，首屏可先以系统字体绘制，应用启动和交互无需等待整个中文字体。沿用现有语言同步及 Renderer 样式入口。[基础样式](../../../src/renderer/styles/base.css) · [样式入口](../../../src/renderer/styles.css) · [语言同步](../../../src/renderer/main.tsx) · [安装包配置](../../../electron-builder.yml)

## 实施验收

| 场景 | 通过条件 |
| --- | --- |
| 离线首次启动 | 使用独立测试资料打开打包的 Renderer。核对英文与数字实际命中内置 Inter、中文命中内置思源；字体请求全部来自安装包。单独记录首次可交互与字体就绪时间，并与同机基线比较 |
| 1024 × 680、1104px、1280 × 820、1440px 窗口 | 在概览验证上述两笔金额、长 Token 数和两列/四列切换。在会话验证示例模型名、超长标识及数值表头。无数字孤行、遮挡、丢字或整页横向滚动 |
| 单列超长读数 | 仅在数值本身溢出时，Tab 可聚焦数值区，焦点可见，方向键能浏览至末位，继续 Tab 可离开。放得下的读数沿用现有焦点顺序 |
| 中英文、浅深主题、Windows 100% / 125% / 150% 缩放 | 英文界面输入带汉字的项目名，中文界面显示长英文名。键盘可访问表格详情与趋势点，焦点环完整；字号放大后说明文字可读、费用与单位可核对 |
| 图表与布局回归 | 复用布局 fixture，使临时 HTML 也能解析生产字体 URL、同步文档语言并等字体就绪后测量；核对纵轴最大刻度、窄窗列宽和字体加载前后的重排。至少在一个离线打包样例用 Chromium 的实际字体记录核验，避免系统回退造成误判 |

实施沿用现有 `npm run test:layout`、`npm run test:layout -- --workspaces` 与启动检查，并执行测试、类型检查、lint 和构建；安装包内另查字体与两份许可证。图中仅展示已制作的设计样稿，上表是生产实现的验收条件。[布局验证](../../../scripts/check-compressed-layout.cjs) · [字号与样式策略](../../../tests/uiStylePolicy.test.ts) · [项目命令](../../../package.json)
