# 概览页视觉升级实施计划

[统一风格设计](../specs/2026-11-29-cross-page-visual-alignment-design.md) · [概览整页](../specs/assets/cross-page-visual-alignment/overview-v1.png) · [活动日历定稿](../specs/assets/cross-page-visual-alignment/overview-activity-v2-states.png) · [交互原型](../specs/assets/cross-page-visual-alignment/overview-activity-v2.html)

1. 对齐会话页标题、日期和画布，呈现四项指标及按日或按区间聚合的趋势，保留本地计价口径、缺价提示及键盘详情。
2. 用回归测试固定所选日期行、展开按钮和强度图例。短范围直接显示逐日摘要，长范围保留完整日历及末七日摘要。展开增加 53 周上下文，范围外格使用斜纹。切换全局范围时重置展开状态。
3. 在 Electron 的默认窗与紧凑窗核对真实页面的排版、开合、焦点及溢出。运行测试、类型检查、lint 和构建后，在本地合并。
