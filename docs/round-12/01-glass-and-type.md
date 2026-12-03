# 第 12 轮：液态玻璃分层 + 字号上调 + 吸顶遮挡修复

来源：用户 2026-11-17 反馈（m07046）

1. 首页第一场比赛行被吸顶条切掉一截；
2. 日期条没有顶满方格；
3. 整体字号偏小（参考 AIHOT）；
4. 比赛列表里「哪一组、哪一组」底色纯白、没有分界，希望加液态玻璃质感。

用户拍板：「可以 开始改吧 注意细节」（m07109）。

## 1. 吸顶条压住第一行的真 bug

不是视觉问题，是 CSS 包含块问题。

首页比赛卡片原来写的是 `overflow-hidden`。`overflow` 不为 `visible` 的元素会成为其内部
`position: sticky` 元素的滚动容器，于是卡片里那个 `sticky top-[60px]` 不再相对视口吸顶，
而是相对**卡片**向下偏移 60px，永久压住第一场比赛行。

DOM 实测（1440×900 视口）：

| 序号 | sticky top/bottom | 第一行 top | 结果 |
| --- | --- | --- | --- |
| 修复前 | 142 / 279.25 | 261.25 | 重叠 18px，第一行上半截被切 |
| 修复后（`overflow: clip`） | 82 / 219.25 | 261.25 | 不再重叠 |

修法：首页卡片 `overflow-hidden` → `overflow-clip`。`clip` 不建立滚动容器，圆角裁剪效果不变。

同时把吸顶条从「纯色块」改成 `.fm-sticky-bar`：`color-mix(card 94%)` + `backdrop-filter: blur(16px)`，
滚动时用 `data-stuck="true"` 加一道投影（rAF 节流监听 `getBoundingClientRect().top <= 61`）。
94% 而不是 88%，是因为滚动内容会从下面透出来，浅色下尤其脏。

## 2. 日期条顶满

`components/match/DateStrip.tsx` 的日期按钮原来固定 `min-w-[58px]`。桌面端改为
`md:min-w-0 md:flex-1`，10 个日期等分卡片宽度，左右各留 `md:px-9` 给箭头按钮。
手机端保持 58px 横滑（变小反而看不清）。

字号同步：星期 11→12px、日号 15→17px、月份 10→11px；两侧渐隐遮罩原来写死 `var(--fm-card)`，
玻璃化之后会露出色块，改成 `color-mix(... 92%, transparent)`。

## 3. 液态玻璃（两层，不是三层）

用户要的是「组与组之间有分界」，所以只在会形成区块的两层加 `backdrop-filter`：

- **L1 `.fm-glass`**：整页卡片（首页三栏、联赛/球队/球员/比赛页容器、新闻/转会/搜索/设置等）。
  `blur(18px) saturate(160%)` + 1px 边 + `inset 0 1px 0` 白色内高光 + 大半径低透明度投影。
- **L2 `.fm-glass-soft`**：比赛列表的每一组（`LeagueSection` 的 `<section>`），
  `blur(12.6px)`（0.7 倍）+ 冷灰半透底 + 内高光 + 1px 投影，组间 `mb-2` 形成 8px 缝。
- 行级（`.fm-row`）**不加**：每行一个 `backdrop-filter` 会让移动端滚动掉帧，且视觉上会碎。

`backdrop-filter` 要有效果，底下必须有东西可折射。原来 `body` 是纯色 `#f5f5f5`，玻璃叠上去等于
什么都没做。现在 `body` 改成纯色 + 两团固定的极淡径向光（品牌绿 9% / 蓝 7%，`background-attachment: fixed`），
外层卡片透出的就是这层环境光。

明暗两套 token（`app/globals.css`）：

| token | 浅色 | 深色 |
| --- | --- | --- |
| `--fm-page` | `#eef0f3` | `#1a1a1a` |
| `--fm-glass` | `rgba(255,255,255,.82)` | `rgba(39,39,39,.72)` |
| `--fm-glass-2` | `rgba(236,240,245,.78)` | `rgba(255,255,255,.035)` |
| `--fm-glass-border` | `rgba(16,24,40,.07)` | `rgba(255,255,255,.08)` |
| `--fm-glass-hi` | `#fff` | `rgba(255,255,255,.07)` |

**浅色踩的坑**：一开始边框用 `rgba(255,255,255,.85)`，白卡片上白边等于没有，看起来就是一张白纸；
改成极淡墨色描边（7% 黑）之后「玻璃沿」才立起来。深色反之，必须用白色描边 + 顶部内高光，
否则整个面板糊成一团黑。

`@supports not (backdrop-filter)` 兜底退回实色，不会变成半透明灰块。

## 4. 字号整体上调一档

不缩放 `html { font-size }`（组件里大量写死 px，缩放不生效还会破坏图标对齐），逐处上调：

| 位置 | 改前 | 改后 |
| --- | --- | --- |
| 顶栏导航 | 13.5 | 14.5 |
| 比赛队名 | 14.5 | 15.5 |
| 比赛时间 | 12.5 | 13 |
| 比分 | 15 | 17 |
| 比赛页大比分 | 40 / 28 | 44 / 30 |
| 比赛页队名 | 15 / 13 | 16 / 14 |
| 联赛名（组头） | 14 | 15.5 |
| 二级 tab | 13 / 13.5 | 14 / 14.5 |
| 右栏新闻标题 | 12.5 | 13.5 |
| 新闻列表标题 | 14 | 15.5 |
| 积分榜表体 | 12 | 13 |
| 积分榜表头 | 10.5 | 11.5 |
| 时间线球员名 | 12.5 | 13.5 |
| 时间线分钟 | 10.5 | 11.5 |
| 转会费/球员名 | 11.5 / 12.5 | 12.5 / 13.5 |

行高 42 → 46（桌面比赛行）。

## 5. 截图工具的两处修补

- `--scroll=<px>`：截图前 `window.scrollTo`，用来验证吸顶效果。
- **坑**：`Page.captureScreenshot` 的 `clip` 是从**文档**左上角算的，滚动后仍传 `y: 0` 会截到错位画面
  （顶栏出现在视口底部）。修法：`clip.y = Math.round(scrollY)`；整页截图仍传 0。
- `--eval-file=<path>`：注入 JS 量 DOM 坐标，比截图更可靠地判断重叠。

## 6. 验证

- 生产构建 `build_exit=0`，首页 200。
- 截图（1440×900 视口 / 390×844 手机）：`docs/round-12/` 下 `light3.png`、`glass-dark.png`、
  `glass-scrolled-dark.png`、`mobile-dark.png`、`league-light.png`、`match-dark.png`。
- 吸顶实测：滚动 700px 后第一行 `完场 马来西亚 2-1 也门` 完整可见，不再被切。
- 门禁 38/38（见下条命令）。

## 7. 顺手挖出来的第二个 sticky bug：顶栏其实一直在滚走

改完卡片还是觉得「吸顶条怎么离顶栏有一条缝」，量了一下 DOM：

```
scrollY=900 → header.top = -89（sticky 变成了跟着页面走）
```

根因在 `app/globals.css`：

```css
html, body { height: 100%; }   /* ← body 只有一屏高 */
```

`position: sticky` 的吸顶范围是**父元素**的高度。`body` 被钉死成一屏（872px），
顶栏在 body 里走完 872px 就不再吸，直接跟着滚出去。所以之前比赛/联赛页的
`sticky top-[60px]` 其实是「浮在半空中的 60px 缝隙」，不是贴着顶栏。

改法：

```css
html { height: 100%; }
body { min-height: 100%; }   /* 保底一屏 + 允许内容撑高 */
```

修完 `scrollY=900 → header.top = 0`，日期条稳定停在 60。

**连带调整**：球员页 tab 原来写 `sticky top-0`——那是因为顶栏会滚走，tab 顶到 0 才看得见。
顶栏修好后 tab 会被压在顶栏下面，改为 `top-[60px]`，与比赛/联赛页一致。
门禁 B2 的基线随之从 `tabsTop ≤ 2` 改成 `≤ 62`，命中点从 `(300,10)` 改到 `(300,70)`，
理由写进了 `scripts/accept.mjs` 的注释里。

## 8. 手机端日期条

手机上原来固定 58px 宽横滑，一屏只能露 5 个半、首尾都被切一半。
改成「一屏正好 7 格」：

- 按钮 `basis-[calc((100%-1.5rem)/7)]`（1.5rem = 6 个 `gap-1`），7 格 + 6 缝正好等于内容宽；
- 容器 `scroll-snap-type: x mandatory`，格子 `scroll-snap-align: center`；
- 初始化时把「今天」定位到**第 4 格**（`scrollLeft = (index-3) * (w+4)`），
  左右各留 3 格，横滑永远停在格子上，不会切出半个日期；
- 两侧渐隐遮罩只在桌面显示（手机上格子本来就对齐，遮罩反而把首尾两格「糊掉」，
  看起来像被裁切）。

## 9. 截图工具的第三个坑：`captureBeyondViewport`

视口截图同时开了 `captureBeyondViewport: true` 时，Chromium 会把整篇文档铺开渲染，
sticky 元素不再吸顶，于是滚动位置的内容和吸顶图层叠在一起，截出来的图有「鬼影」
（顶栏出现在视口底部、吸顶条后面透出比赛行）。视口截图必须传
`captureBeyondViewport: !viewportOnly`。

## 未做 / 待定

- 组头吸顶（FotMob 滚动时组名会吸住）——需要 IntersectionObserver 逐组接管，收益小于复杂度，先不做。
- `components/lineup-builder/LineupBuilder.tsx:220` 的原生 `<select>` 保留：门禁探针要读原生 `value`。

## 10. 浅色对比度二次加强

第一版玻璃在深色下成立，浅色下几乎看不出（卡片 82% 白压 91% 白的底色）。
改成：

| token | 旧 | 新 |
| --- | --- | --- |
| `--fm-page`（浅色） | `#eef0f3` | `#e8ecf2` |
| `--fm-glass`（浅色） | `rgba(255,255,255,.82)` | `rgba(255,255,255,.72)` |
| `--fm-glass-border` | `rgba(16,24,40,.07)` | `rgba(16,24,40,.09)` |
| `--fm-shadow` | 两层 1px 微影 | `0 1px 2px` + `0 10px 26px -14px`（远影拉开层次） |
| 环境光 | 品牌绿 9% / 蓝 7% | 品牌绿 11% / 蓝 9% |

对比：`final-light.png`（改前，几乎纯白）→ `final-light5.png`（改后，卡片浮在淡蓝灰底上）。

## 11. 顺带清掉的 5 处英文

`/tmp/enscan.mjs` 扫出来的残留在这一轮全清：

| 位置 | 原来 | 现在 |
| --- | --- | --- |
| `components/player/StatsPanel.tsx` | `2026/2027 · Ligue 1` | `2026/2027 · 法甲`（`zhLeague`） |
| `components/match/LineupPanel.tsx:107` | `Marco Rose` | `马尔科·罗泽`（`zhPlayer`） |
| `components/match/StatsPanel.tsx` | `xG non-penalty` / `Sprinting distance` / `Keeper saves` / `Throws` | 非点球 xG / 冲刺距离 / 门将扑救 / 掷界外球 |
| `app/best-rated/page.tsx:166` | 正文里露出 `/api/toplists`、`/best-rated` | 改写成中文说明，不露接口路径 |
| `app/best-rated/page.tsx:257` | 页脚 `（data.fotmob.com）` | 去掉域名 |
| `lib/zhNames.ts` | `Santos FC`、`Atletico MG` 未收录 | 桑托斯 / 米内罗竞技 |

复扫 `/players/1071179/stats`、`/match/5795445/stats`、`/match/5795445/lineups`、`/rumours`、`/best-rated` 全部 clean。

## 12. 撤回液态玻璃，改「色调分层」（用户 2026-11-17 决定）

用户看过实机截图后判断玻璃效果不好，保留「分组卡 + 吸顶收进去」的分层，去掉模糊。改动：

- 删除全部 `--fm-glass*` token 与 `backdrop-filter`（`app/globals.css`、`components/layout/TopNav.tsx`、`components/match/DateStrip.tsx`）。
- 新增 `--fm-surface-2`：L2 分组层的底色，靠「比卡片深一档」而不是模糊来分层。
- `body` 去掉双色环境光渐变，回到纯色 `--fm-page`（浅色 `#f2f3f6` / 深色 `#101113`）。
- `.fm-glass` = 实色卡片 + 1px 描边 + 极轻投影；`.fm-group` = `--fm-surface-2` + 极细描边，无投影；`.fm-sticky-bar` 不变（实色 + 吸顶加投影，滚动时行「收进去」）。
- 深色 token 一并压平：`--fm-page #101113` / `--fm-card #17181b` / `--fm-surface-2 #1e2024`。

**左右栏字号再 +1 档**（`components/home/HomeRails.tsx`）：卡片标题 15→15.5、榜单/联赛行 14→15、新闻标题 13.5→14.5、新闻 meta 12→12.5、「查看全部」11→12、联赛 chips 12→13、迷你积分榜 13→14。

**配色三选一**（用 `--eval-file` 注入变量截的对比图，未改代码）：
- `flat-light.png`：A 中性灰白（已上线）`page #f2f3f6 / card #fff / surface #f7f8fa`
- `pal-warm.png`：B 暖米白 `page #f6f5f1 / surface #faf9f5 / line #e9e6dd`
- `pal-ink.png`：C 深色顶栏 `page #eef1f5 / nav #11161d`（内容仍是浅色）
- `pal-blue.png`：D 冷蓝灰（与 A 差别很小，仅作参考）

**截图工具的 `--eval-file` 原先会直接退出、不产图**：新增 `--eval-only` 开关，注入变量后仍会截图（`scripts/capture-main.cjs`）。

## 13. 比赛列表去掉分组卡片，改「浅底带 + 细线」（用户 m07745）

用户反馈：中间比赛区「哪个分组、哪个日期」的那块底色，看起来还是液态玻璃那个模块没换掉。
拆开看确实是另一个问题：分组仍然套了一层 `.fm-group` 卡片（`#f7f8fa` 底 + 1px 边 + 12px 圆角），
长列表里就变成一块块彼此独立的灰底方块，视觉上还是「浮起来的卡」。

改法对齐 FotMob / AIHOT 这类以长列表为主的产品：**列表是一整块连续面，分组只靠一条浅底带 + 细线分隔**。

- `components/match/LeagueSection.tsx`：`section` 去掉 `fm-group` / `rounded` / `mb`；组头改成
  42px 的浅底带（`background: var(--fm-surface-2)`、上下各 1px `var(--fm-line)`）；
  右侧场次数补「场」字；组体去掉 `borderTop` 与 `pb-1.5`。
- `components/match/MatchRow.tsx`：把「桌面行 + 手机行」包进一个 `div.border-b.last:border-0`，
  分隔线挂在行容器上。**原因**：桌面行是直接子元素、手机行在 `lg:hidden` 里，
  `last:border-0` 写在行本身上会让手机断点每一行都成「最后一个子元素」，分隔线全消失（之前踩过）。
- `app/globals.css`：删掉不再使用的 `.fm-group`，留一条注释说明分组现在怎么分隔。

**分层仍然成立**：页面底 `--fm-page` → 卡片 `--fm-card` → 组头带 `--fm-surface-2`，只是不再嵌套圆角卡片。

截图：`docs/round-12/list-light.png`（浅色）、`list-dark.png`（深色）、`list-mobile.png`（手机）。

**下一档可选（未做）**：组头带在滚动时吸附在日期条下方（FotMob App 的行为），
需要给日期条算一个稳定的 `top` 偏移，风险是遮挡行，先不做。

## 14. 手机端字号整体上调一档（用户 m07830）

用户要求「把手机上面显示的都扩大一号」。全站是一套响应式代码（不是两套界面），
大部分字号是共用值，只有少数元素分了断点，所以这次把「手机基准值」统一 +1px，
并把几处手机比电脑小的值拉平。

**尺寸变化（实测 computed font-size）**

| 元素 | 之前（手机） | 现在（手机） | 电脑 |
| --- | --- | --- | --- |
| 比赛队名 | 14.5px | **15.5px** | 15.5px |
| 开赛时间 / 分钟 | 13px | **14px** | 14px |
| 「完场」 | 12.5px | **13px** | 13px |
| 日期条 星期 / 日 / 月 | 12 / 17 / 11 | **13 / 18 / 12** | 同 |
| 比赛页比分 | 30px | **32px** | 44px |
| 比赛页队名 | 14px | **15px** | 17px |
| tab（赛况/阵容/…） | 14px | **15px** | 15px |
| 新闻卡片标题 | 15.5px | **16.5px** | 同 |
| 新闻 meta | 12px | **13px** | 同 |
| 底部导航标签 | 10px | **11px** | — |
| 联赛组头 | 15.5px | **16px** | 同 |

**顺带修掉 4 个手机端真 bug（放大后暴露出来的）**
1. **比赛页 tab 被切**：字号变大后 6 个 tab 超出 390px，`文字直播` 被裁成半个字 → 手机内边距 `px-3.5`→`px-3`，并且 `<380px` 再降一档；现在 6 个刚好放下。
2. **联赛积分榜数字叠在一起**：`table-fixed` + 百分比 `colgroup` 在 390px 下把 8 个数字列压到互相重叠（渲染成 `15–510` 这种） → 手机只保留「场次 / 净胜球 / 积分」三列，其余列 `hidden md:table-cell`，并给手机单独一套 `colgroup`。
3. **日期显示成 `9/12`、`11/22`**：`toLocaleDateString("zh-CN", {month:"numeric",day:"numeric"})` 出来就是斜杠格式 → 统一改成 `X月X日`（比赛页头部、球队页赛程、转会页日期）。
4. **赛季选择器出现两个下拉箭头**：shadcn `SelectTrigger` 自带 `ChevronDownIcon`，我们又塞了一个 → 删掉多余的那个。

**还修了一处译文污染**：新闻标题曾被模型写成
「…谈潜在曼联转会（注：术语说明：USMNT为美国国家男子足球队缩写…」，
`lib/translate.ts` 的 `cleanZh` 现在会剥掉「（注：…）」括注、以及被截断没闭合的「（注…」，
两段 prompt 也加了「不要在标题里加括注」；同时清掉库里 1 条已污染的 `news_zh`。

**动量图**：队名原来压在图内渐变上（手机看不清、和标题行挤在一起）→ 改到图上方一行，字号 11px。

截图：`docs/round-12/type-mobile.png`（首页）、`type-m-match.png`（比赛页）、`type-m-league.png`（积分榜）、`type-m-team.png`（球队页）、`type-m-news.png`（新闻）。

门禁：**38/38**（59.1s）。

## 15. 全站字号档位（右上角「A」菜单）

用户 m08004：「与其咱们在这一点一点调，不如加一个滑杆或者右上角加一个选项…就按 12 13 14 15 16 17 18 给 5 个选项」。

**做法**

- 全站字号从 px 改成 rem：一次 codemod 把 **549 处 `text-[Npx]`（66 个文件）** 换成 `text-[0.9688rem]` 这类等价 rem 值（N/16），另外 `app/globals.css` 里 2 处 `font-size: 13.5px` 一并换掉。
- `app/globals.css`：`html { font-size: calc(16px * var(--fm-fs, 1)); }`。
- `components/layout/FontScaleMenu.tsx`：右上角「A ⌄」→ shadcn `DropdownMenu`，5 档
  `14 / 15 / 16 / 17 / 18 px`（`--fm-fs` = 0.875 / 0.9375 / 1 / 1.0625 / 1.125），
  当前档位打勾并加粗；选择后写 `document.documentElement.style.setProperty("--fm-fs", v)`
  + `localStorage["of:font-scale"]`。
- `app/layout.tsx`：`<body>` 开头一段内联脚本，首屏绘制前读 localStorage 设 `--fm-fs`，避免闪一下再跳。
- `app/settings/page.tsx`：同样的五档放进「外观」区，和主题开关并排。

**为什么不用 `zoom`（走过一段弯路）**

第一版用 `document.documentElement.style.zoom = 1.125`，等于浏览器缩放：**布局视口不变、渲染被放大** →
右侧内容被挤出视口。实测 390×844：`scrollWidth 389 > clientWidth 375`，页面出现横向滚动条、卡片右边被切掉。
补偿 `html { width: calc(100% / 1.125) }` 也没用（固定定位的底栏仍按视口宽算）。
rem 方案是真正的重排：宽度用百分比/自适应，字号变大就自动换行，实测 `overflow = 0`（18px 档手机端）。

**注意**

- Tailwind 的间距（`p-3`、`gap-2`、`h-11`）本身就是 rem，所以调档位时**留白也一起缩放**，
  这正是「整个大小都可以调」的效果；写死 px 的地方（`w-[236px]`、`--fm-radius`、卡片头 44px 等）不缩放。
- 门禁 `scripts/accept.mjs` 的基线不受影响：默认档位 `--fm-fs: 1` 时根字号仍是 16px，所有尺寸与改前一致。

**截图**：`docs/round-12/fs-menu-mobile2.png`（菜单）、`fs14-mobile.png`（14px）、`fs18-mobile.png`（18px）、`fs18-desktop.png`（1440 桌面 18px）。

## 16. 电视转播数据（用户 m08135 问「数据从哪来、有没有、在哪显示」）

**数据源**：fotmob `https://www.fotmob.com/api/data/tvguide?country=<ISO 3166-1 alpha-2>`，
本站走 BFF 代理 `/api/fm/data/tvguide?country=CN`（带 UA/Referer + revalidate 缓存）。
国家码必须是 **alpha-2**（`CN`/`GB`/`US`），早期传 `CHN`/`GBR` 全返回空。

**实测有数据**（2026-11-17 服务器直取）：
- 中国大陆：7 天（11/17–11/23）共 **64 场**，每场都带 `channels[]`；
- 频道分布：咪咕 37、爱奇艺 17、K球 10、CCTV-5 2；
- 覆盖联赛：欧国联 A/B、女足欧冠、西甲、法甲、英超、意甲、德甲、J 联赛、杯赛；
- 10 个地区合计 274 个不同频道名。

**显示位置（两处）**
1. `/tv-guide` 电视转播页：地区 chips（中国大陆/香港/英国/美国/西班牙/德国/意大利/法国/日本/巴西）
   → 按日期 → 联赛 → 比赛，右侧最多 3 个频道胶囊 + LIVE 标；
2. 首页「电视播出」chip：只做**筛选**（取 tvguide 里的比赛 id 求交集，实测 72 → 16 个链接，即 8 场），
   行内不显示频道名。

**本次顺带修的两处**
- 频道名中文化：新增 `lib/zhChannels.ts`，`zhChannel(name, lang)`。
  中国大陆/香港的固定中文名（`Migu`→咪咕视频、`iQiyi`→爱奇艺体育、`Kball`→K球、`CCTV-5` 原样），
  其余「品牌保持原文 + 地区/语言词转中文」（`DAZN Deutschland`→`DAZN 德国`、`Disney+ (UK)`→`Disney+ 英国`、
  `beIN SPORTS en Español`→`beIN SPORTS 西语`）。**品牌不硬译**：`Sky Sports` 若译成「天空体育」反而不好认。
- `Oud-Heverlee Leuven (W)` 之前原样显示英文 → `lib/zhNames.ts` 的 TEAM 补「奥德赫弗利鲁汶」，
  `(W)` 后缀逻辑拼成「奥德赫弗利鲁汶女足」。

**局限**：上游只给「哪些比赛有转播 + 转播商名字」，没有免费/付费、清晰度、解说语言等信息；
中国区只覆盖有版权的场次，不是全部比赛。

## 16. 比赛行内显示转播频道（2026-11-18）

**需求**（m08209）：「我勾选了电视播出，但是比赛列表上没显示在哪看，最起码电视台名字得说出来。」

**做法**
- `components/match/MatchRow.tsx` 新增 `TvPill({ channels })`：电视图标 + 前 2 个频道名 + `+N`，
  `title` 给全量频道；`MatchRow` 新增 `tv?: string[]`。
  桌面渲染在客队名之后，手机渲染在「主/客队名」两行下方的缩进处（`pl-[28px]`，与队徽对齐）。
  pill 用 `inline-flex` 而不是 `flex` —— 否则在块级容器里会被拉成整行宽的灰条（手机第一版就是这个样子）。
- `components/match/LeagueSection.tsx` 新增 `tvById?: Map<number, string[]>`，逐行 `tv={tvById?.get(m.id)}`。
- `app/page.tsx`：`tvIds: Set` 改为 `tvById: Map<number, string[]>`，key 是 `tvguide` 里的 `matchId`，
  value 是 `zhChannel(c.name)` 之后的中文频道名数组；只在勾选「电视播出」时拉取。

**踩坑：筛选后只剩组头、没有比赛行**
- 现象：点「电视播出」→ 只剩一个组头（写「4 场」）和折叠箭头，一行比赛都不显示；点一下箭头 8 行才出来。
- 根因：`LeagueSection` 的展开状态是组件本地 `useState(defaultOpen)`，`defaultOpen = i < 12`。
  点 chip 的瞬间 `tvguide` 还没回来，`groups` 还是全量 29 组 → 那一组按第 18 位挂载，`open=false`；
  数据回来后它被筛成第 0 组，但**同名 key 让组件复用、`open` 仍是 false**（`useState` 只在挂载时取初值）。
- 修法：把「筛选条件 + 结果签名」拼进 key，让分组在筛选结果变化时重新挂载：
  `key={`${lg.id}-${lg.name}-${filterKey}-${listSig}`}`，
  其中 `filterKey = `${date}|${tvOnly}|${liveOnly}|${onlyFav}|${slot}``，
  `listSig = groups.map((g) => `${g.id}:${g.matches.length}`).join(",")`。
  只加 `filterKey` 不够——`tvOnly` 从头到尾都是 `true`，变化发生在 `tvById` 到位那一刻。

**踩坑：`export VAR=... npm run build` 根本没构建**
- 写成 `export PATH=... NODE_OPTIONS=--max-old-space-size=1400 npm run build`（缺 `&&`）时，
  shell 把 `npm run build` 当成 `export` 的更多参数，**npm 一次都没执行**：
  `/tmp/build.log` 是 0 字节、`build_exit=0`、`.next/BUILD_ID` 的 mtime 不变，线上还是旧包，
  于是「改了代码没生效」排查了很久。
- 正确写法（每次都看结果）：
  ```bash
  export PATH=/usr/local/node24/bin:$PATH && \
  NODE_OPTIONS=--max-old-space-size=1400 npm run build > /tmp/build.log 2>&1; \
  echo build_exit=$?; tail -3 /tmp/build.log; ls -la --time-style=+%H:%M .next/BUILD_ID
  ```
- 批量改动若前后端都要验证，`rm -rf .next` 再构建一次能排除陈旧缓存。

**验证**
- 桌面 1440×900：勾选后单组 4 行，每行右侧 `📺 爱奇艺体育`（`docs/round-12/tv-pill-desktop2.png`）。
- 手机 390×844：频道 pill 紧跟队名下方、不撑满整行、无横向溢出（`docs/round-12/tv-pill-mobile2.png`）。
- 生产门禁 `ACCEPT_BASE=https://onefootball.bwin369.fun` → **38/38 exit=0**（68.4s）。
