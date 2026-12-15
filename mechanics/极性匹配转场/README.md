# 极性匹配转场（Match-Cut Pill Flood & Curtain Flip）

替代过时的百叶窗、棋盘格、噪点溶解等 PPT 式几何转场，提供 3 种现代产品片与讲解片最常用的无缝极性切换机制。

## 核心机制

1. **胶囊扩张铺屏（Pill Flood，浅 → 深）**：居中黑色胶囊直接用 `quartInOut` 同步扩张 `width` / `height` 并把 `border-radius` 收到 `0`，视觉上零硬切完成明暗反转。
2. **垂幕拉起（Curtain Wipe，深 → 浅）**：浅色顶层用 `clip-path: inset(top% 0 0 0)` 干脆利落向上拉起，紧接浅色内容错峰浮现。
3. **多卡收束胶囊（Bento Collapse → Dark Flood）**：4 张浅色卡片同时向中心收缩、圆角增大、背景色经 `lerpRgb` 转为深色叠放胶囊，再二次扩张进入暗场片尾。
