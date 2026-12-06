# Round 52 · 顶端居中频道导航 + 细节修复

## 改动清单

1. **频道轨平移到顶端居中**：新增 `components/layout/b2/B2TopChannels.tsx`（01–07 频道 + 08 帮助 + 09 设置 + DAY/NITE，中文标签 + `title` 提示）；`B2StatusBar` 增加 `.b2-topchn-slot` 绝对居中槽；`app/layout.tsx` 移除 `B2ChannelRail`；`app/b-console.css` 删除 `margin-left:76px` 与旧固定定位。≥1600 显示完整中英标签和 DAY·NITE 文字；1280–1599 隐藏中段 ON AIR/日期/时间三个状态格并仅显示编号（英文标签隐藏），避免与右侧操作组重叠；<1600 日夜开关显示两个 7px 色块。
   - 假设：当前代码没有「点击频道展开的二级子边栏」；本次把整条频道轨（含 08/09/DAY·NITE）整体平移到顶端。若你指的是另一个具体界面，请指出后我补上。
2. **左上角两字换图标**：状态栏左组改为现有 `public/images/brand-icon-v3.webp`（BrandMark 22px）+ `THE STAND` + `CONTROL`；原「看台」两字随旧频道轨品牌块移除。
3. **REL/EDGE 溢出修复**：根因是旧频道轨的 `:where(.b2-rail){width:76px;position:fixed}` 同时命中了右栏，导致 288px 网格列被压到 76px、头部标题竖排；已删除该固定样式，头部改 flex（`b`/`i` 不收缩、标题单行省略），FIFA、新闻、文章阅读、球队、球员等全部右栏生效。
4. **删除首页 PGM 今日焦点**：`components/home/HomeClient.tsx` 移除 `FocusCard` 引用与 `focusPick/focusStage/pvw` 派生；首页顺序变为 日期条 → 筛选工具条 → RUN 分组，无空洞、无报错。
5. **全站走查**：1440/390 × 12 个页面零横向溢出；390 首页内部日期条横向滚动属预期（容器内滚动，不产生页面级溢出）。

## 验证结果

- 构建：`NODE_OPTIONS=--max-old-space-size=3000 next build`
- 部署：BUILD_ID **`oOaH0omaxCGgsktojTjxN`**、commit **`122eeea`**（前一版 `186b245` 因 1280 宽度导航与右侧操作组重叠 63px，把标签断点从 1280 收回到 1440 后重建重发）
- 本地门禁：**38/38 PASS（180.8s）**
- 线上门禁：**38/38 PASS（186.8s）**
- 顶端导航与右侧操作组的实测间距：1280 → 59px；1366 → 102px；1440 → 19px（均不重叠）
- 截图：`docs/round-52/shots/`（prod-home-1440、prod-fifa-1440、prod-news-1440、prod-home-390、prod-fifa-390）
