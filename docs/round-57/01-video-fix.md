# Round 57 · 集锦跳外站修复 + 视频位归入「01 赛况」

## 一、跳回原站的原因
- 跳转来源：`components/match/HighlightPlayer.tsx` 降级态里的「去原站观看」外链（`href=pageUrl`，`target=_blank`）。播放失败时用户点到它就跳到 hoofoot 原文页。
- 播放失败来源：`scripts/resolve-highlight-streams.mjs` 的解锁链路过期。hoofoot 2026-12-07 改版：删除 `window.HFEnc`，改为「点击 `[data-token]` 按钮 → 页面自行 `GET /api/resolve?r=…` → `POST /api/vl`」。解析器仍等 `HFEnc.checkInfo().ok`，于是每页都 `turnstile_timeout`；新完赛比赛再无 `match_highlight_streams` 行，播放器只能落降级态。
- 为什么修过又复发：解析器把「站点客户端实现」当成了稳定接口（12-02 版本依赖 HFEnc）；站点再次改版后链路静默失效，日志只有 `turnstile_timeout`，没有告警；30 天缓存让老比赛继续可播，问题只在新比赛上暴露，表现为「又坏了」。

## 二、改法
1. `scripts/resolve-highlight-streams.mjs`
   - 打开 `Network` 域，点击 token 按钮后直接抓取 `GET /api/resolve` 的响应体（`Network.getResponseBody`），解析 `videoId`；旧版 `HFEnc` 路径保留为兜底（`legacyResolve`）。
2. `components/match/HighlightPlayer.tsx`
   - 降级态不再渲染外链，改为「重试播放」按钮（重复走站内解析），杜绝跳出。
3. `app/match/[matchId]/[[...tab]]/page.tsx`
   - 「视频」块从页签外层移入 `active === "summary"`（01 赛况）内容顶部：点进比分第一眼可见；02 阵容等其他页签不再出现视频块。

## 三、为什么之前显示在「阵容」页
代码里视频位原本挂在页签之外（页签条下方、所有页签共用），任何页签都会渲染，因此从「阵容」入口进来的页面也会看到视频；本轮已把它归属到 01 赛况。

## 四、验证（真实 Chrome 390×844 / 1440×900，生产）
- `/match/5795554`（Tottenham 2-2? vs Arsenal，此前解析失败的场次）：
  - 01 赛况：含 `[data-p8="match-highlight"]`，点击播放 → `data-hl-state="playing"`，`blob:` 源，currentTime 5–6s，无导航、0 console error；
  - 02 阵容（`/match/5795554/lineups`）：无视频块；
  - 390 与 1440 结果一致；截图 `docs/round-57/shots/`。
- `/api/highlights/stream`（该页）返回 `ok:true`，variants `S-EXT 6ii7nvea14p4`。
- 服务器解析器回填：`resolved:2`（5795549/5795554），`cleaned:8`（12-02 老场次源站已无 token，置为无集锦，不再显示跳转链接）。
- BUILD_ID `MFZaV8P0cIlUH8wOLD0eP`、commit `0013d66`；本地门禁 38/38（142.8s）、线上门禁 38/38（141.7s）。

## 五、已知限制
- 12-02 的 8 场老集锦：hoofoot 详情页已不再下发 token（源站撤下/隐藏），解析器无法再生成新流；这些比赛现在不显示视频块（而不是跳外站）。
- 若 hoofoot 再次改版，仍需更新 `resolve-highlight-streams.mjs`；建议后续给解析器加失败告警（本轮未做）。
