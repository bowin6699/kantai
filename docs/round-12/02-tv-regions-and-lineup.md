# 转播地区扩展到全球 + 首发阵容门将对齐（2026-11-18）

## 1. 转播：不是只有中国

上游 `data/tvguide?country=<ISO alpha-2>` 覆盖全球，我们此前只挂了 10 个地区、默认中国大陆。
2026-11-18 逐个实测（每个地区统计 7 天场次与频道数）：

| 地区 | 场次 | 频道数 | 地区 | 场次 | 频道数 |
|---|---|---|---|---|---|
| 西班牙 ES | 288 | 66 | 英国 GB | 189 | 54 |
| 美国 US | 253 | 52 | 荷兰 NL | 174 | 16 |
| 墨西哥 MX | 230 | 41 | 葡萄牙 PT | 164 | 24 |
| 智利 CL | 229 | 28 | 德国 DE | 153 | 32 |
| 阿根廷 AR | 222 | 29 | 法国 FR | 145 | 26 |
| 巴西 BR | 212 | 21 | 加拿大 CA | 129 | 17 |
| 日本 JP | 205 | 12 | 意大利 IT | 91 | 12 |
| 哥伦比亚 CO | 205 | 30 | 中国香港 HK | 73 | 9 |
| 挪威 NO | 201 | 20 | 中国大陆 CN | 72 | 4 |
| 瑞典 SE | 197 | 23 | 韩国 KR | 67 | 4 |

实测为空的地区：台湾 TW、丹麦 DK、沙特 SA、阿联酋 AE、卡塔尔 QA、埃及 EG（没有放进清单）。

**改动**
- 新增 `lib/tvRegions.ts`：43 个地区，带 `group`（亚洲/欧洲/美洲/大洋洲/非洲中东）与 `TV_QUICK_CODES`
  （中国、香港、英国、美国、西班牙、日本、巴西、德国 8 个快捷键），`TV_REGION_KEY = "of:tv-region"`。
- `app/tv-guide/page.tsx`：快捷 chips + 「更多地区」下拉（shadcn `Select`，按大洲分组），选择写
  `localStorage`，下次进站自动恢复；切换时清空旧数据、显示骨架屏。
- `app/page.tsx`（首页「电视播出」筛选）：筛选条上多出一个地区下拉（默认跟随 `of:tv-region`），
  选中后重新拉 `tvguide`、重建 `tvById`；`filterKey` 里带上地区，避免换地区后分组不刷新。
- `lib/zhChannels.ts` 补两类地区词：
  - 带括号的 `(UK)/(FR)/(UK/ROI)` 已有；
  - 新增结尾裸代码 `Premier Sports 2 UK` → `Premier Sports 2 英国`（US/NZ/AU/NO/SE/DK/FI/BE/CH/AT/PL/CZ/GR/TR/RU/UA/ZA/NG/MA/IL/SG/MY/TH/ID/IN/KR/CL/CO/PE 同理）。
  - 品牌仍然不硬译：`Sky Sports`、`beIN SPORTS`、`DAZN`、`Disney+`、`Premier Sports` 保持原文。
- `lib/zhNames.ts` 的 LEAGUE 加 `"Cup": "杯赛"`（tv-guide 里出现过裸 `Cup` 的杯赛）。

**验证**：`/tv-guide` 切「英国」→ 189 场，频道显示 `Disney+ 英国`、`Premier Sports 2 英国`、
`WSL YouTube`；首页勾「电视播出」→ 选「英国」→ 每行 `📺 Disney+ 英国`，`localStorage` 记住 GB。
截图 `docs/round-12/tvguide-gb2.png`、`home-tv-uk.png`。

## 2. 首发阵容：下半区门将「靠上」

**用户反馈**：下半区门将比上半区离球门线远，整体阵型看着不对；应以双方门将位置为基准对比。

**两个原因，都修了**

1. **两队坐标不是严格镜像**。上游 `verticalLayout/horizontalLayout` 是 0–1、0 = 自家球门线，
   但两组数值各自拟合（实测 5795445：主队门将 0.03、客队门将 0.07），直接套同一公式就差 ~80px。
   → 新增 `placements()`：按队归一化，**本队最靠后的点（门将）固定压在 PAD=5%**，
   最靠前的点压到中线，两队因此严格对称。
2. **`bottom` 定位自带半个胶囊的偏移**。`bottom: x%` 是「元素底边贴到 x%」，再叠
   `-translate-y-1/2` 会整体上浮半个胶囊高（实测 39px）；`top: x%` 则正好让中心落在 x%。
   之前主队用 `bottom`、客队用 `top`，于是主队永远比客队高 39px。
   → 两队统一用 `top`（纵向）/ `left`（横向）：主队 `100 - along`、客队 `along`。

**验证**（1440×900，`/match/5795445/lineups`，DOM 量测）：门将 74.4 vs 1412.8（镜像值 74.2）、
后卫线 241.2 vs 1246.0（镜像 241.0）、中场 409.0 vs 1078.2（镜像 408.8）、前锋线 576.7 vs 910.5（镜像 576.5）。
横向模式门将 51 vs 963（宽 1014）。截图 `docs/round-12/lineup-after2.png`、`lineup-horizontal.png`。

**回归**：生产门禁 `ACCEPT_BASE=https://onefootball.bwin369.fun` → 38/38 exit=0（56.4s）。
