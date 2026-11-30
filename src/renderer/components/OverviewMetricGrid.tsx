/**
 * @file 概览指标布局
 * @description 按当前字体的固有宽度选择完整的四列、两列或一列，保持视觉顺序与阅读顺序一致。
 */
import React, { useLayoutEffect, useRef } from 'react';

const MULTI_COLUMN_COUNTS = ['4', '2'] as const;

const OverviewMetricGrid = ({ children }: { children: React.ReactNode }) => {
  const gridRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;

    const fitColumns = () => {
      // 让 Grid 按真实字体和卡片内边距分配空间，两列模式还需同时容纳上下两行的最长值。
      for (const columns of MULTI_COLUMN_COUNTS) {
        grid.dataset.columns = columns;
        if (grid.scrollWidth <= grid.clientWidth) return;
      }
      grid.dataset.columns = '1';
    };

    fitColumns();
    // 换列会反过来改变网格高度；在下一帧合并测量，避免在 ResizeObserver 通知中改写布局。
    let pendingFrame = 0;
    const observer = new ResizeObserver(() => {
      if (pendingFrame) return;
      pendingFrame = window.requestAnimationFrame(() => {
        pendingFrame = 0;
        fitColumns();
      });
    });
    observer.observe(grid);
    // 字体就绪会改变读数的自然宽度；数据更新还会替换用于数值动画的 strong 节点。
    grid.querySelectorAll('.metric-readout strong').forEach((value) => observer.observe(value));
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(pendingFrame);
    };
  }, [children]);

  return (
    <div ref={gridRef} className="metric-grid">
      {children}
    </div>
  );
};

export default OverviewMetricGrid;
