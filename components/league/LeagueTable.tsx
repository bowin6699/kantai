"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LeagueLegend, LeagueTableRow } from "@/lib/leagueTypes";
import { teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhTeam } from "@/lib/zhNames";
import { zhTeamShort } from "@/lib/zhTeamShort";
import { cn } from "@/lib/utils";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TeamCrest } from "@/components/ui/TeamCrest";
import { EmptyState } from "@/components/ui/States";
/** 胜平负小方块：墨实心 / 浅底 / 空心描边。不用红绿——满屏红绿正是“AI 感”的来源之一。 */
export function formChipStyle(f: string): React.CSSProperties {
  // 赛果语义色：绿=胜、灰=平、红=负（用户 2026-11-23 指定，别改回墨色）
  if (f === "W") {
    return { background: "var(--fm-win)", color: "var(--fm-on-solid)" };
  }
  if (f === "D") {
    return { background: "var(--fm-draw)", color: "var(--fm-on-solid)" };
  }
  return { background: "var(--fm-loss)", color: "var(--fm-on-solid)" };
}


/** xg 表在通用行之外还带这些字段 */
type Row = LeagueTableRow & {
  teamId?: number;
  xg?: number;
  xgConceded?: number;
  xgDiff?: number;
  xPoints?: number;
};

export type LeagueTables = {
  all?: Row[];
  home?: Row[];
  away?: Row[];
  form?: Row[];
  xg?: Row[];
};

type FilterKey = "all" | "home" | "away" | "form" | "xg";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "home", label: "主场" },
  { key: "away", label: "客场" },
  { key: "form", label: "近况" },
  { key: "xg", label: "xG" },
];

const NUM_COLS = [
  { k: "played", label: "场次", w: "w-7" },
  { k: "wins", label: "胜", w: "w-6" },
  { k: "draws", label: "平", w: "w-6" },
  { k: "losses", label: "负", w: "w-6" },
  { k: "goals", label: "进球", w: "w-9" },
  { k: "gd", label: "净胜球", w: "w-8" },
] as const;

const XG_COLS = [
  { k: "xg", label: "xG", w: "w-10" },
  { k: "xga", label: "xGA", w: "w-10" },
  { k: "xgd", label: "xGD", w: "w-10" },
] as const;

/** 上游图例文案是英文，按 tKey 兜一份中文；未知 key 保留原文 */
const LEGEND_LABEL: Record<string, string> = {
  championsleague: "欧冠",
  europaleague: "欧联",
  europa_conference_league: "欧协联资格赛",
  conferenceleague: "欧协联",
  promotion: "升级",
  relegation: "降级",
  relegation_playoff: "降级附加赛",
  relegationqual: "降级附加赛",
  clqual: "欧冠资格赛",
  europaqual: "欧联资格赛",
  conferencequal: "欧协联资格赛",
  championshipround: "冠军组",
  relegationround: "降级组",
  q1of8finals: "晋级 1/8 决赛",
  q1of16finals: "晋级 1/16 决赛",
  qualification_next_stage: "晋级下一阶段",
  possible_qualification_next_stage: "可能晋级下一阶段",
};

/** 部分赛事 legend 没有 tKey（例如英冠直接给 title: "Promotion"） */
const LEGEND_TITLE: Record<string, string> = {
  Promotion: "升级",
  Relegation: "降级",
  "Promotion Playoff": "升级附加赛",
  "Relegation Playoff": "降级附加赛",
  "Champions League": "欧冠",
  "Europa League": "欧联",
  "Conference League": "欧协联",
  Qualification: "资格赛",
  Playoff: "附加赛",
  "Championship Round": "冠军组",
  "Relegation Round": "降级组",
};

/** 兜底：把 legend 标题里的英文关键词逐词替换（如 "Promotion qualification"）。 */
function legendTitleOf(title: string): string {
  if (LEGEND_TITLE[title]) return LEGEND_TITLE[title];
  const t = title
    .replace(/Promotion/gi, "升级")
    .replace(/Relegation/gi, "降级")
    .replace(/qualification/gi, "资格赛")
    .replace(/playoff/gi, "附加赛")
    .replace(/round/gi, "组")
    .replace(/\s+/g, " ")
    .trim();
  return /[A-Za-z]{3,}/.test(t) ? title : t;
}
const legendText = (l: LeagueLegend) => LEGEND_LABEL[l.tKey] ?? legendTitleOf(l.title);

const one = (v?: number) =>
  typeof v === "number" && Number.isFinite(v) ? v.toFixed(1) : "—";

const diff = (v?: number) => {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  const s = v.toFixed(1);
  return v > 0 ? `+${s}` : s;
};

export function LeagueTable({
  tables,
  legend,
  form,
  highlight = [],
  collapseAfter,
}: {
  tables: LeagueTables;
  legend?: LeagueLegend[];
  form?: Record<string, string[]>;
  highlight?: number[];
  /** 概览页：手机端只显示前 N 名，桌面端展开全表（表格本身仍渲染全部行） */
  collapseAfter?: number;
}) {
  const { lang } = useI18n();
  const router = useRouter();
  const [filter, setFilter] = useState<FilterKey>("all");

  const available = FILTERS.filter((f) => {
    if (f.key === "form") return (tables.form?.length ?? 0) > 0;
    if (f.key === "xg") return (tables.xg?.length ?? 0) > 0;
    return (tables[f.key]?.length ?? 0) > 0;
  });

  // 用户切到某表后数据缺失（或首屏就没有该表）时回退到全部
  const current: FilterKey = available.some((f) => f.key === filter) ? filter : "all";
  const rows = tables[current] ?? tables.all ?? [];
  // 上游给的 qualColor 是各家自定义的彩色（欧冠绿/欧联深蓝/降级红…），
  // 直接铺满会满屏杂色；统一映射到我们自己的语义色：
  //   欧战/升级 → 主色蓝（第一名更深）· 降级 → 酒红 · 其余 → 墨色阶梯。
  // 图例标记用同一个函数取色、同一个竖条形状，保证「左侧色条 = 图例标记」完全一致。
  const qualRank = new Map<string, number>();
  for (const r of tables.all ?? []) {
    if (r.qualColor && !qualRank.has(r.qualColor)) {
      qualRank.set(r.qualColor, qualRank.size);
    }
  }
  const DANGER = /relegat|降级/i;
  const dangerColors = new Set(
    (legend ?? []).filter((l) => DANGER.test(l.title) || DANGER.test(l.tKey)).map((l) => l.color)
  );
  const tone = (color?: string | null, rank?: number) => {
    if (!color) return "transparent";
    if (dangerColors.has(color)) return "var(--garnet)";
    if (rank === 0) return "var(--blue)";
    // 欧联/次级赛事资格：用户 m14779 反馈「蓝墨混合仍像旧深蓝」，改用天蓝令牌
    if (rank === 1) return "var(--blue-light)";
    if (rank === 2) return "var(--fm-ink-3)";
    return "color-mix(in srgb, var(--fm-ink) 30%, transparent)";
  };
  const qualBar = (r: (typeof rows)[number]) =>
    tone(r.qualColor, r.qualColor ? qualRank.get(r.qualColor) : undefined);
  const isForm = current === "form";
  const isXg = current === "xg";
  const showLegend = current === "all";
  const formFor = (id: number): string[] => {
    const rawForm: unknown = form?.[id] ?? form?.[String(id)] ?? [];
    return (Array.isArray(rawForm) ? rawForm : [])
      .map((f) => {
        if (typeof f === "string") return f;
        const o = f as { resultString?: string; result?: number };
        if (o?.resultString) return o.resultString;
        return o?.result === 1 ? "W" : o?.result === 0 ? "D" : "L";
      })
      .filter(Boolean);
  };
  // 全部/主场/客场表在手机上也给「近 5 场」一列（排在积分后面）；
  // 放不下时表格在卡片内横向滚动，名次 + 队名两列 sticky，队名至少露 6 个字（HIG H11，§11-6 不隐藏字段）
  const hasForm = !isForm && !isXg && rows.some((r) => formFor(r.id).length > 0);
  // <768 表格比卡片宽、需要横向滚动时：名次 + 队名两列钉在左侧，不透明底，队名列右侧一条发丝线
  // （发丝线用内阴影画：border-collapse 下 sticky 单元格的边框不跟着单元格走）
  const scrolls = hasForm;
  const stickRank = scrolls && "max-md:sticky max-md:left-0 max-md:z-1";
  const stickTeam =
    scrolls && "max-md:sticky max-md:left-11 max-md:z-1 max-md:shadow-[inset_-1px_0_0_var(--fm-line)]";

  if (!rows.length) return <EmptyState compact title="暂无积分榜数据" />;

  return (
    <div>
      {available.length > 1 && (
        /* chip 视觉 32，命中区靠 fm-hit 扩到 44：滚动容器上下各留 8px，否则扩展区被裁掉；chip 间距 8 */
        <div className="fm-no-scrollbar flex gap-2 overflow-x-auto px-4 py-2">
          {available.map((f) => (
            <button
              key={f.key}
              type="button"
              data-chip=""
              onClick={() => setFilter(f.key)}
              aria-pressed={current === f.key}
              className={cn(
                "fm-hit h-chip shrink-0 rounded-full px-3 fs-14 font-semibold transition-colors",
                current === f.key
                  ? "bg-brand text-[var(--fm-on-accent)]"
                  : "bg-hover text-ink-3"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* 卡片内横向滚动容器（页面本身不横向滚动）：可聚焦，键盘方向键可滚（§11 补充 11）。
          不用 ui/table 的 <Table>，因为它的滚动容器拿不到 role/tabIndex；类名与它保持一致。
          手机最小宽 404 = 名次 44 + 队名 112 + 场次 38 + 净胜球 54 + 积分 44 + 近 5 场 112 */}
      <div className="relative">
        <div
          role="region"
          aria-label="积分榜"
          tabIndex={0}
          data-slot="table-container"
          className="peer fm-focus-inset relative w-full overflow-x-auto lg:overflow-x-visible"
        >
          <table
            data-slot="table"
            className={cn("w-full table-fixed fs-14", scrolls && "max-md:min-w-101")}
          >
            {/* 手机窄屏只保留「场次 / 净胜球 / 积分（/ 近 5 场）」，其余列用 display:none 让位，
                否则 table-fixed 会把列压到互相重叠（数字挤成一团）。 */}
            <colgroup className={isForm || isXg ? "hidden" : "md:hidden"}>
              <col style={{ width: 44 }} />
              <col />
              <col style={{ width: 38 }} />
              <col style={{ width: 54 }} />
              <col style={{ width: 44 }} />
              {/* 16px 徽章 ×5 + 4px 间距 ×4 = 96，加单元格内边距 4+12 */}
              {hasForm ? <col style={{ width: 112 }} /> : null}
            </colgroup>
            <colgroup className={isForm || isXg ? "table-column-group" : "hidden md:table-column-group"}>
              <col style={{ width: 46 }} />
              <col />
              {isForm ? (
                <col style={{ width: 132 }} />
              ) : isXg ? (
                <>
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "9%" }} />
                  <col style={{ width: "8%" }} />
                </>
              ) : (
                <>
                  {NUM_COLS.map((c) => (
                    <col key={c.k} style={{ width: c.k === "played" ? "8%" : "6%" }} />
                  ))}
                  {/* col 数必须与表头/表体单元格数一致（这里只有「积分」一列）。
                      多出的 col 会变成幽灵列：表格宽度被它们吃掉，行背景只画到
                      最后一个真实单元格边界，悬停时右侧露出亮白块（m14779）。 */}
                  <col style={{ width: "9%" }} />
                  {/* 近 5 场独立成列（桌面端）：5 枚 20px 徽章 + 4×4px 间距 = 116px，
                      再加单元格左右内边距 4+12，固定 132px 才能保证最右一枚不被卡片裁掉。 */}
                  <col style={{ width: 132 }} />
                </>
              )}
            </colgroup>
            <TableHeader>
              <TableRow className="border-b border-line-soft hover:bg-transparent">
                <TableHead className={cn("h-8 w-9 pl-3 fs-14 font-semibold", stickRank, scrolls && "max-md:bg-card")}>
                  #
                </TableHead>
                <TableHead className={cn("h-8 fs-14 font-semibold", stickTeam, scrolls && "max-md:bg-card")}>
                  球队
                </TableHead>
                {isForm ? (
                  <TableHead className="h-8 text-right fs-14 font-semibold">近 5 场</TableHead>
                ) : isXg ? (
                  <>
                    {XG_COLS.map((c) => (
                      <TableHead
                        key={c.k}
                        className="h-8 px-1 text-center fs-14 font-semibold"
                      >
                        {c.label}
                      </TableHead>
                    ))}
                    <TableHead className="h-8 px-1 text-center fs-14 font-semibold">
                      xPTS
                    </TableHead>
                  </>
                ) : (
                  <>
                    {NUM_COLS.map((c) => (
                      <TableHead
                        key={c.k}
                        className={`h-8 px-1 text-center fs-14 font-semibold ${
                          c.k === "played" || c.k === "gd" ? "" : "hidden md:table-cell"
                        }`}
                      >
                        {c.label}
                      </TableHead>
                    ))}
                    <TableHead className="h-8 px-1 text-center fs-14 font-semibold">
                      积分
                    </TableHead>
                    <TableHead
                      className={cn(
                        "h-8 px-1 text-center fs-14 font-semibold",
                        !hasForm && "hidden md:table-cell"
                      )}
                    >
                      近 5 场
                    </TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => {
                const on = highlight.includes(r.id);
                const formForTeam = formFor(r.id);
                // 区段色条不只靠颜色：读屏读出区段名（与图例同一份文案）
                const zone = r.qualColor ? legend?.find((l) => l.color === r.qualColor) : undefined;
                return (
                  <TableRow
                    key={`${r.id}-${i}`}
                    onClick={() => router.push(`/teams/${r.id}/overview`)}
                    data-srow=""
                    className={cn(
                      // 行高：触屏 44、精确指针桌面 36（数据表 dense 行）；tr 的 height 等同最小高度
                      // 行底色显式给不透明值：横滑时 sticky 单元格 bg-inherit 继承它（含高亮/悬停/按下）
                      "h-row-dense cursor-pointer border-b-0 active:bg-[var(--fm-press)]",
                      on ? "bg-hover" : "bg-card",
                      collapseAfter !== undefined && i >= collapseAfter && "hidden lg:table-row"
                    )}
                  >
                    <TableCell className={cn("py-2 pl-3 pr-1", stickRank, scrolls && "max-md:bg-inherit")}>
                      <span data-srow-pop="" className="flex items-center justify-center gap-1">
                        <span
                          aria-hidden
                          className="h-4 w-1 rounded-full"
                          style={{ background: qualBar(r) }}
                        />
                        <span
                          className={cn(
                            "fs-14 font-semibold tabular-nums",
                            r.idx === 1 ? "text-gold-ink" : "text-ink-3"
                          )}
                        >
                          {r.idx}
                        </span>
                        {zone ? <span className="sr-only">（{legendText(zone)}）</span> : null}
                      </span>
                    </TableCell>

                    <TableCell className={cn("py-0 pr-1", stickTeam, scrolls && "max-md:bg-inherit")}>
                      <span className="flex min-w-0 items-center gap-1">
                        {/* 队名链接撑满行高（触屏 ≥44），不靠伪元素外扩，避免盖到上下相邻行；
                            队名被截断时 title 给完整队名 */}
                        <Link
                          href={`/teams/${r.id}/overview`}
                          onClick={(e) => e.stopPropagation()}
                          data-srow-pop=""
                          title={zhTeam(r.name, lang)}
                          className="fm-focus-inset flex min-h-row-dense min-w-0 items-center gap-2"
                        >
                          <TeamCrest teamId={r.id} name={r.name} size={16} />
                          <span className={cn("min-w-16 truncate fs-14", on ? "font-bold" : "font-semibold")}>
                            {zhTeamShort(r.name, lang)}
                          </span>
                        </Link>
                        {r.deduction ? (
                          <span
                            className="shrink-0 rounded-full px-1 fs-14 font-semibold text-[var(--fm-signal-text)]"
                            style={{ background: "color-mix(in srgb, var(--fm-signal) 14%, transparent)" }}
                            title="扣分"
                          >
                            {r.deduction}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>

                    {isForm ? (
                      <>
                        <TableCell className="py-2 pr-3 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            {formForTeam.slice(0, 5).map((f, k) => (
                              <span
                                key={k}
                                className="grid size-5 place-items-center rounded-sm fs-12 font-semibold"
                                style={formChipStyle(f)}
                              >
                                {f}
                              </span>
                            ))}
                            {!formForTeam.length ? (
                              <span className="fs-14 text-ink-3">暂无</span>
                            ) : null}
                          </span>
                        </TableCell>
                      </>
                    ) : isXg ? (
                      <>
                        {[one(r.xg), one(r.xgConceded), diff(r.xgDiff)].map((v, k) => (
                          <TableCell
                            key={k}
                            className="whitespace-nowrap px-1 py-2 text-center fs-14 tabular-nums text-ink-3"
                          >
                            {v}
                          </TableCell>
                        ))}
                        <TableCell className="whitespace-nowrap px-1 py-2 text-center fs-14 font-semibold tabular-nums">
                          {one(r.xPoints)}
                        </TableCell>
                      </>
                    ) : (
                      <>
                        {[r.played, r.wins, r.draws, r.losses].map((v, k) => (
                          <TableCell
                            key={k}
                            className={cn(
                              "whitespace-nowrap px-1 py-2 text-center fs-14 tabular-nums text-ink-3",
                              k !== 0 && "hidden md:table-cell"
                            )}
                          >
                            {v}
                          </TableCell>
                        ))}
                        <TableCell className="hidden whitespace-nowrap px-1 py-2 text-center fs-14 tabular-nums text-ink-3 md:table-cell">
                          {r.scoresStr}
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-1 py-2 text-center fs-14 tabular-nums text-ink-3">
                          {r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff}
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-1 py-2 text-center fs-14 font-semibold tabular-nums">
                          {r.pts}
                        </TableCell>
                        {/* 近 5 场独立成列：原来挤在队名后面，各行起始位置对不齐、队名只剩 1~2 个字。
                            手机端也是这一列（徽章 16px），表格放不下时在卡片内横滑 */}
                        <TableCell
                          className={cn("py-2 pl-1 pr-3 text-center", !hasForm && "hidden md:table-cell")}
                        >
                          {formForTeam.length ? (
                            <span className="inline-flex items-center justify-center gap-1">
                              {formForTeam.slice(-5).map((f, k) => (
                                <span
                                  key={`fc-${k}`}
                                  className="grid size-4 place-items-center rounded-sm fs-12 font-semibold md:size-5"
                                  style={formChipStyle(f)}
                                >
                                  {f === "W" ? "胜" : f === "D" ? "平" : "负"}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="fs-14 text-ink-3">—</span>
                          )}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </table>
        </div>
        {/* 焦点环补一层：横滑时 sticky 列（z-1）会盖住滚动容器自身的 outline；
            这个覆盖框在滚动容器外、不随内容滚动，画同一条 2px 焦点蓝环 */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-2 hidden border-2 border-[var(--fm-focus)] peer-focus-visible:block"
        />
      </div>

      {showLegend && legend?.length ? (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-4 py-3">
          {legend.map((l) => (
            <span key={l.tKey} className="flex items-center gap-2 fs-14 text-ink-3">
              {/* 图例标记与名次旁的区段色条同形（竖条），一眼能对上 */}
              <span
                aria-hidden
                className="h-4 w-1 rounded-full"
                style={{ background: tone(l.color, qualRank.get(l.color)) }}
              />
              {legendText(l)}
            </span>
          ))}
        </div>
      ) : null}

      {current !== "all" && !isForm ? (
        <p className="px-4 py-2 fs-14 text-ink-4">
          {isXg ? "按预期进球（xG）数据排名，与实际积分可能不同。" : `仅统计${current === "home" ? "主场" : "客场"}比赛，排名为${current === "home" ? "主场" : "客场"}积分榜。`}
        </p>
      ) : null}
    </div>
  );
}
