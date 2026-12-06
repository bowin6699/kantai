# B 切片 · i18n 底座（外框字典 + 语言持久化）

> 对应 B-SPEC v3 的 i18n 契约：外框文案放字典、`<html lang>` 随语言输出、切换不刷新页面。
> 本轮只做「底座 + 首页外框」，页面正文里的服务端中文留到按路由渲染语言的阶段。

## 1. 改动

| 文件 | 改动 |
|---|---|
| `lib/i18nDict.ts`（新） | 从 `lib/i18n.tsx` 抽出 `Lang`/`D`（约 165 条键），新增服务端可用的 `translate(lang,key)`、`normalizeLang()`；无 `"use client"`，可在 RSC 里 import |
| `lib/i18n.tsx` | 改为从字典文件 import；Provider 增加 `initialLang`；`setLang` 写 `localStorage` + **cookie `fm-lang`（1 年、path=/、SameSite=Lax）** + `document.documentElement.lang` |
| `components/layout/SiteFooter.tsx` | 服务端静态组件改客户端，页脚文案随语言即时切换 |
| `components/home/HomeClient.tsx` | 筛选条/空态/提示等 19 处中文硬编码改字典键（`kickoffTime`/`band*`/`noLiveNow`/`groupsHint` 等） |
| `lib/i18nDict.ts` | 新增上述 19 条英文文案 |

## 2. 关键取舍：不在 root layout 读 cookie

用 `cookies()` 做服务端语言会让**全站退化为动态渲染**，直接破坏比赛页 ISR 120s、完赛 0.3s 秒开与页面缓存。因此本轮：

- 服务端仍输出中文外壳（与现状一致），语言切换在客户端完成（不刷新、无闪动）；
- cookie 已写入，供后续「按路由/按语言静态渲染」或 middleware 方案复用；
- 若后续要服务端 EN 文案，推荐 `/[lang]` 路由分组或 middleware rewrite，而不是 root layout 读 cookie。

## 3. 验证

- `npx tsc --noEmit` 0；eslint 改动文件 0 error（3 个既有 `no-img-element` warning）。
- `next build`（3GB heap）BUILD_ID 见部署记录；本地门禁 38/38 见 §4。
- 语言切换实测：首页点状态栏 `EN` → 频道轨 `SCORES/NEWS/DEALS`、状态栏 `KANTAI · CONTROL`、首页筛选条 `Kickoff time / Sources / State legend`、页脚英文；切回 `中` 全部恢复。
- 无横向溢出（1440/390）。

## 4. 部署记录（回填）

- BUILD_ID：`slsUojMBBv7VO-5-cqiPx`（commit `96cc2d5`）
- 本地门禁：**38/38 PASS（153.7s）**（新构建 + 全新端口 3110 实测；先前在 3101 上复测出现的 28/38 是旧构建进程占用端口造成的假失败）
- 线上门禁：**38/38 PASS（161.2s）**，BUILD_ID 与本地一致
- 线上验收：`/`、`/players/1071179/stats`、`/players/1071179/matches`、`/players/1071179/career`、`/match/5795511/lineups`、`/players/1200984/stats` 全 200；真实 Chrome 点 `EN` 后 `document.documentElement.lang=en`、cookie `fm-lang=en`、频道轨 `SCORES/NEWS/DEALS/LEAGUES`、页脚英文、筛选 chip `All/Live/Saved`，截图 `docs/round-51/shots/home-en-1440.png`
- 回归：页面仍为静态/ISR（未因 i18n 引入 dynamic）；HLS 播放链路未改动。
