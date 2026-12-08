# Round 58 · 首页输入源面板「选中联赛后列表不收窄」修复

日期：2026-12-08｜BUILD_ID：`ELeXvUZOUCvL2vH6ZoUCJ`｜代码 commit：`6dc80b8`

## 1. 现象与控件认定

- 首页左栏 SRC「输入源」面板（`components/home/b/FilterPanel.tsx` 的 `SourceList`）：首行「全部赛事 N」，其后为当天有比赛的联赛行（如「欧冠 9」「英冠 8」）。
- 线上复现（1440，真实 Chrome）：默认「共 119 场」；点「欧冠」后该行 `aria-pressed` 变 true，但正文仍是「共 119 场 · 全部 119 场」，中栏分组与场次完全不变。地址栏 URL 不变、也没有新发 `/api/fm` 请求——说明筛选是纯客户端状态，条件在「状态 → 列表」这一步丢失，而不是路由参数或取数。

## 2. 根因

`components/home/HomeClient.tsx` 的 `groups` memo（约 L505-546）：

```ts
const scoped =
  leagueFilter === null
    ? allGroups
    : allGroups.filter(
        (lg) => lg.id === leagueFilter || (lg.primaryId ?? lg.id) === leagueFilter,
      );
const base = onlyFav ? scoped.flatMap(...) : allGroups; // ← 非收藏分支丢弃了 scoped
```

`scoped` 只在「只看收藏」(onlyFav) 分支被使用；非收藏时 `base` 直接取 `allGroups`，所以选中联赛不影响列表。`filtered` 标志却已按 `leagueFilter !== null` 置真，于是出现「文案显示已筛选（共 9 场 · 全部 119 场）但列表仍是全部」的不一致观感。

## 3. 修改

- 仅改一行（`components/home/HomeClient.tsx`）：非收藏分支同样使用 `scoped`。
  - `const base = onlyFav ? scoped.flatMap(...) : scoped;`
- 其余不动：筛选仍走客户端状态，不新增请求、不改 URL（符合既有交互）；「全部赛事」点击仍 `onChange(null)` 复位；`primaryId` 兼容逻辑保留。

## 4. 验证

| 项 | 结果 |
|---|---|
| 本地门禁 | 38/38 PASS（136.9s） |
| 线上门禁 | 38/38 PASS（152.7s） |
| 线上逐分类（1440 真点击） | 全部赛事 119=119；欧冠 9=9；英冠 8=8；复位回 119；`ok` 全 true、0 console error |
| 溢出 | 1440：scrollWidth 1425≤1440；390：390≤390，无横向滚动 |
| 移动端 | <1024 该面板按既有设计隐藏（`hidden lg:block`），本轮未改 |

截图：

- `docs/round-58/shots/prod-home-1440-league-cl.png`（选中欧冠后「共 9 场 · 全部 119 场」）
- `docs/round-58/shots/prod-home-390.png`（390 首页，无溢出）
