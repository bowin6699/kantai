# Round 54 · 删除顶端频道导航里重复的 DAY/NITE 明暗切换

## 范围
只删顶端居中频道导航里的 DAY/NITE 切换，并顺手收拾它留下的样式/状态；右侧操作组的月亮/太阳图标是唯一明暗入口，位置、行为、i18n 不动。

## 实际渲染确认
删除前顶端导航末尾确实有一个 `.b2-topchn-theme` 按钮（DAY/NITE 两段文字 + 两个 7px 状态块，>1600 显示文字、以下显示色块），即附件截图里叠在一起的那块。删除它后，明暗改动只剩右侧操作组的图标按钮。

## 改动
1. `components/layout/b2/B2TopChannels.tsx`：删掉 `useTheme` 引用、`theme/toggleTheme` 与整个 `<button.b2-topchn-theme>`；注释更新为「明暗统一到右侧图标」。
2. `app/b-console.css`：删除 `.b2-topchn-theme*` 规则（含 1600 文字/色块两档）；删除已无引用的旧左侧频道轨残留样式（`.b2-rail-brand/-ch/-mini/-theme/-foot`）。
3. 删除已无任何 import 的 `components/layout/b2/B2ChannelRail.tsx`（旧左侧轨组件，含第二份 DAY/NITE 按钮）。
4. `components/layout/b2/B2StatusBar.tsx`：删掉状态栏里重复的日期格（`date` 变量与 `<span>`，日期与周几在日期条已有）；把时间格移到左侧 ON AIR 之后、弹性占位之前，1600+ 显示时不再被推到中间导航下面。
5. `app/b-console.css`：`.b2-status-mid` 的隐藏断点改回 1600（1440 不显示 ON AIR/时间，避免与居中导航重叠）。

## 结果
- DOM 中不再有 `.b2-topchn-theme`、不再出现 DAY/NITE 文本；无残留组件/文案/样式类。
- 1440：导航 401px、居中（中心 712，页面中心 720）、距右侧操作组 56px；390：导航隐藏，底部频道条不变；1600：导航 595px、左侧时间结束 419px，无重叠。
- 构建 BUILD_ID **`FANUrVutw1GtuHA4BVLyw`**、commit **`c59536d`**
- 本地门禁 **38/38 PASS（142.7s）**；线上门禁 **38/38 PASS（166.5s）**
- 真实 Chrome（线上）：1440/390/1600 三档均 `themeBtn=false`、正文无 DAY/NITE 文本、0 console error、页面无横向溢出（1440 内容宽 1425）
- 截图：`docs/round-54/shots/`（home-1440、home-1600、home-390）
