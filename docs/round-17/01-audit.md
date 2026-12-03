# Round 17 · 字体/字号/颜色/悬停 全站审计（2026-11-23）

## 1. 字体族（新增）
- `--font-sans`：Inter → PingFang SC → HarmonyOS Sans SC → Noto Sans SC → Source Han Sans SC → Microsoft YaHei → Hiragino Sans GB → system-ui。
- `--font-num`：Inter + 系统数字回退，配合 `.num` 的 `tabular-nums`。
- `html`/`body` 统一 `font-family: var(--font-sans)`；全站无页面级 font-family 覆盖（只有 /design-spec 的代码表用 `font-mono` 展示令牌名）。

## 2. 字号收敛为 5 档
| 令牌 | 大小 | 用途 |
|---|---|---|
| --fs-10 | 10px | 角标 |
| --fs-12 | 12px | 标签 / 次要信息（t-label / t-meta） |
| --fs-14 | 14px | 正文 / 列表 / 表格 |
| --fs-16 | 16px | 主信息 / 标题（t-title / t-h2） |
| --fs-20 | 20px | 展示数字 / 页面主标题（t-display / t-h1） |

`fs-13 → fs-14`、`fs-15 → fs-16`、`fs-17 → fs-16`、`fs-18/19 → fs-20`，共改 46 个文件；实测 8 个页面出现的字号只有 10/12/14/16/20。

## 3. 颜色
- 红色统一为一个色相：`--fm-red = #C8365F`（深色 `#E0708F`），品牌红、LIVE、负、低评分、`--color-loss`、`--fm-rate-5` 全部引用它。
- 主按钮蓝压深到 `#3470D0`，白字对比 **4.80:1**。
- 深色补全：`--link #93B7F5`（底对比 9.3:1）、`--blue-hover #8FB3F2`、`--blue-tint rgba(95,146,232,.16)`、`--garnet-hover #F0A0B6`。

## 4. 悬停改为全局规则
`app/globals.css` 末尾：`a[href] / button / [role=button] / summary` 默认 `scale(1.02)` + 阴影；`.hv` 1.02、`.hv-sm` 1.04；段落内行内链接只加下划线；表格行改底色；`prefers-reduced-motion` 全关。新页面自动继承，无需逐个加类。

## 5. 全站遍历（生产，1440×900，浅色）
| 页面 | 可点击元素 | 有缩放悬停 | 无任何悬停反馈 |
|---|---|---|---|
| / | 214 | 214 | 0 |
| /news | 55 | 55 | 0 |
| /transfers | 65 | 65 | 0 |
| /all-leagues | 119 | 119 | 0 |
| /tv-guide | 138 | 138 | 0 |
| /fifaranking | 17 | 17 | 0 |
| /best-rated | 48 | 48 | 0 |
| /rumours | 65 | 65 | 0 |
| /favourites | 16 | 16 | 0 |
| /settings | 25 | 25 | 0 |
| /faq | 37 | 37 | 0 |
| /lineup-builder | 31 | 31 | 0 |
| /search?q=arsenal | 39 | 39 | 0 |
| /leagues/47/overview | 86 | 86 | 0 |
| /leagues/47/fixtures | 402 | 402 | 0 |
| /leagues/47/table | 47 | 47 | 0 |
| /leagues/47/stats | 409 | 409 | 0 |
| /teams/9825/overview | 77 | 77 | 0 |
| /teams/9825/squad | 46 | 46 | 0 |
| /players/1071179/overview | 28 | 28 | 0 |
| /players/1071179/stats | 28 | 28 | 0 |
| /match/6375172 | 33 | 33 | 0 |
| /match/6375172/lineups | 48 | 48 | 0 |
| /match/6375172/stats | 27 | 27 | 0 |

## 6. 整行裁切检查
- 整行列表项 1.02 缩放：`/leagues/47/fixtures` 实测 380 行；父级 `overflow-clip` 只切到 8px 内边距与阴影，文字不被裁切（截图 `docs/round-17/clip-check.png`）。
- 表格行（tr）不缩放，避免列错位。

## 7. 首页「今天 0 场」
- 原因：`app/page.tsx` 是 `"use client"` 整页客户端渲染，SSR 只有骨架 → 首屏文案是「今天 0 场」，文本抓取器同样读到空页面。
- 修复：拆成服务端 `app/page.tsx`（`export const revalidate = 30`，服务端预取 `data/matches?date=`）+ `components/home/HomeClient.tsx`（客户端接管交互，首屏有数据时不再重复请求）。
- 实测：`curl /` 现在 HTML 内 28 个比赛链接、hero「今天 91 场」，首字节 0.28s。
