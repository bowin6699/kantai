# Round 20：三处小尾巴修复（搜索框黑框 / 近 5 场裁切 / 数据榜单位 / 新闻封面降级）

用户 m16665 在线实测后追加的 4 个细节问题。全部已上线：commit `277063d`，生产 `BUILD_ID=YuTl5hlW8cigyIF8qnUnh`，生产门禁 **38/38（98.0s）**。

---

## 1. 搜索框内层黑框（首页顶栏 / /transfers / /compare）

### 根因（两层）

1. **CSS 级联层**：`app/globals.css` 里的可访问性规则

   ```css
   :where(a, button, [role="button"], input, select, textarea, summary):focus-visible {
     outline: 2px solid var(--fm-ink);
     outline-offset: 2px;
   }
   ```

   是**未分层（unlayered）**样式，而 Tailwind 的 `outline-none` 工具类位于 `@layer utilities`。
   按 CSS 级联层规则，**未分层样式无条件压过任何分层样式**（与特异度无关），所以 `outline-none` 失效，内层 input 聚焦时露出浏览器默认黑色直角框。

2. **React 重渲染覆盖 inline 样式**：原来的 `onFocusCapture` 用 JS 把蓝环写在 `style` 上，但聚焦会触发 `SearchBox` 的 `setOpen(true)` 重渲染，React 用 `style` prop 重新赋值，把蓝环抹掉。

### 修法

- `app/globals.css` 新增（未分层，直接压过工具类）：

  ```css
  [data-search-shell] input,
  [data-search-shell] input:hover,
  [data-search-shell] input:focus,
  [data-search-shell] input:focus-visible {
    outline: none !important;
    outline-offset: 0 !important;
    box-shadow: none !important;
    border: 0;
    background: transparent;
  }
  [data-search-shell] { transition: border-color .15s ease, box-shadow .15s ease; }
  [data-search-shell]:focus-within {
    border-color: var(--blue) !important;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--blue) 18%, transparent) !important;
  }
  ```

- `components/ui/SearchInput.tsx` 删除 `onFocusCapture/onBlurCapture` 的 inline 样式写法，聚焦环统一交给 CSS 的 `:focus-within`（一次覆盖顶栏、/transfers、/compare、/search、/all-leagues、传闻列表所有 SearchInput）。

### 生产实测（真实 Electron）

| 页面 | 内层 input | 外层容器 |
|---|---|---|
| `/` | `outline: none 0px`、`box-shadow: none`、`border-width: 0px` | `border-color: rgb(95,146,232)` + `0 0 0 3px` 18% 蓝环 |
| `/transfers` | 同上 | 同上 |
| `/compare` | 同上 | 同上 |

截图 `fix/prod-search-focus.png`（对截图做像素扫描，搜索框左右边框 x=1665/2235、高约 56px 的蓝色竖线，确认聚焦环真实存在）。

---

## 2. 积分榜「近 5 场」最右一枚徽章被裁半

### 根因

`components/league/LeagueTable.tsx` 用 `table-fixed`，桌面 colgroup 里「近 5 场」列写死 `width: "8%"`——按 926px 表宽算只有 **74px**，而 5 枚徽章本身需要 `5×18px + 4×3px = 102px`。内容溢出单元格后，最右一枚正好落在卡片 `overflow-clip` 边缘被裁掉一半。

### 修法

列宽改为固定 `124px`（102px 徽章 + 单元格左右内边距 4 + 12 = 118，留 6px 余量）：

```tsx
{/* 近 5 场独立成列（桌面端）：5 枚 18px 徽章 + 4×3px 间距 = 102px，
    再加单元格左右内边距，固定 124px 才能保证最右一枚不被卡片裁掉。 */}
<col style={{ width: 124 }} />
```

### 生产实测

`/leagues/47/table` 第一行：`chips=5`，最后一枚徽章右边缘 `1213`，表格容器右边缘 `1228` → **间距 15px，完整可见**。
截图 `fix/prod-table-form-cell.png`。

---

## 3. 联赛数据榜「出场时间」缺「分钟」单位

### 根因

- `lib/statFormat.ts` 的 `MINUTE_KEYS` 只认 `minutes_played / minutes / time_played / minutes_played_uppercase`；
- 但 `/api/league-stats` 返回的统计字段名是缩写 **`mins_played`**（`{ name: 'mins_played', title: 'Minutes played' }`），不在集合里 → 走 `number` 分支只输出 `990`；
- 另外 `LeagueStatsPanel.tsx` 的 `formatValue()` 只传了 value/format/fractions，**没有把当前统计项的名字传给 `formatStat`**，所以即使集合命中也拿不到 key。

### 修法

- `lib/statFormat.ts`：`MINUTE_KEYS` 增加 `mins_played`、`mins`、`minutes_played_total`；
- `components/league/LeagueStatsPanel.tsx`：`formatValue(value, format, fractions, statKey)` → `formatStat({ …, localizedTitleId: statKey })`；调用处传当前 `stat`。

### 生产实测

`/leagues/47/stats` 点「出场时间」：榜首 `阿利松 · 利物浦 · 990 分钟`（`row` 主值 + 副值 11 分成两行）。
截图 `fix/prod-league-stats-minutes.png`。

---

## 4. `/news` 封面加载失败露出破图图标

### 修法

新建 `components/news/NewsThumb.tsx`（client）：

- 加载成功才淡入（避免白闪）；
- `onError` 切到统一占位：浅灰底 + 足球线稿（与外层 16:9 容器同尺寸，不产生布局跳动）；
- `remoteImg()` 返回空（不可代理的第三方图）时直接渲染占位，不再输出空 `src`。

`app/news/page.tsx` 两处封面（新浪列表 / 聚合新闻列表）全部替换为 `<NewsThumb src={remoteImg(...)} eager={i < 6} />`。

### 生产实测（把封面 src 改成必然 404 的地址触发降级）

| 指标 | 结果 |
|---|---|
| 占位是否出现 | ✅ `[data-news-thumb-placeholder]` 存在 |
| 占位尺寸 | 379 × 213（16:9，与图片位一致） |
| 卡片高度变化 | 315.3 → 315.3，**delta 0** |
| 卡片内残缺 `<img>` | 0 |

截图 `fix/prod-news-thumb-fallback.png`。

---

## 5. 部署方式补充（`--local-build`）

服务器 1.8GB 内存在 `next build` 时会 OOM（详见 round-19 文档）。本轮给 `scripts/deploy.sh` 增加 `--local-build`：

```
git push deploy HEAD:main        # 源码 → 裸库 → post-receive checkout
rsync -az --delete --exclude cache .next/ root@…:/www/wwwroot/onefootball/.next/
清 of_html 缓存 → pm2 restart → 冒烟 + 比对远端 BUILD_ID
```

本轮实测：`BUILD_ID` 本地/远端一致 `YuTl5hlW8cigyIF8qnUnh`，`home=200`，生产门禁 38/38。

> 踩坑：rsync 这段最初漏了 `-e "ssh -i mac.pem"`，报 `Permission denied (publickey)`；已修（git push 用的是 `GIT_SSH_COMMAND`，rsync 不会继承）。

---

## 截图清单

- `fix/prod-search-focus.png`（搜索框聚焦：蓝色圆角环、内层无黑框）
- `fix/prod-table-form-cell.png`（近 5 场 5 枚徽章完整）
- `fix/prod-league-stats-minutes.png`（出场时间 990 分钟）
- `fix/prod-news-thumb-fallback.png`（封面失败 → 统一占位，无破图）
