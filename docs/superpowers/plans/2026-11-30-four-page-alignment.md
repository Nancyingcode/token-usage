# 性能、成本优化、预算中心与设置页实施计划

四页采用已确认的[统一设计](../specs/2026-11-29-cross-page-visual-alignment-design.md)，各自从正常导航进入。示例值仅用于效果图，实际指标、告警、权限和按钮状态取自现有模型。

| 页面 | 定稿 | 实施与验收 |
| --- | --- | --- |
| 性能 | [首屏](../specs/assets/cross-page-visual-alignment/performance-v1.png) | 对齐日期、四项摘要和详情标签。核对缓存分母、每日趋势及键盘切换。 |
| 成本优化 | [首屏](../specs/assets/cross-page-visual-alignment/cost-optimization-v1.png) | 对齐项目选择、分析设置、六个标签、费用摘要及预测区间。核对未计价及数据不足场景。 |
| 预算中心 | [首屏](../specs/assets/cross-page-visual-alignment/budgets-v1.png) | 整合摘要、阈值、预算与未计价提醒，保留策略、价格及对应操作入口。 |
| 设置 | [首屏](../specs/assets/cross-page-visual-alignment/settings-v1.png) | 展示五种主题预览和生效主题，将会话目录、更新和扫描说明按用途分组。验证选择、保存、错误反馈和键盘操作。 |

先为新增行为编写回归用例，再接入页面。四页复用会话页的画布、页首与主题变量。使用合成数据在默认及紧凑窗口检查导航、排版和溢出，再运行类型检查、lint、测试和构建。

## 复查 Electron 实图

运行 `npm run test:layout -- --workspaces --screenshots dist/visual-checks/four-pages`。验收窗口从侧栏进入各页，分别保存 1280 × 820、1024 × 680 的中文薄荷浅色截图和 900 × 680 的英文深海蓝截图。脚本对照会话页测量标题与日期，逐项用方向键切换详情标签和主题，并检查横向溢出及导航文字对比度。数据目录、版本信息和分析结果均来自隔离的测试夹具。
