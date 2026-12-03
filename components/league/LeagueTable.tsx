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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TeamCrest } from "@/components/ui/TeamCrest";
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

const WEAK_TEXT = "var(--fm-ink-4, var(--fm-ink-3))";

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
  // 图例圆点用同一个函数取色，保证「左侧色条 = 图例圆点」完全一致。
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

  if (!rows.length) {
    return (
      <div className="px-4 py-10 text-center fs-14" style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}>
        暂无积分榜数据
      </div>
    );
  }

  return (
    <div>
      {available.length > 1 && (
        <div className="fm-no-scrollbar flex gap-1.5 overflow-x-auto px-4 py-2.5">
          {available.map((f) => (
            <button
              key={f.key}
              data-chip=""
              onClick={() => setFilter(f.key)}
              aria-pressed={current === f.key}
              className="shrink-0 rounded-full px-3 py-1 fs-14 font-semibold transition-colors"
              style={{
                background: current === f.key ? "var(--color-brand)" : "var(--fm-hover)",
                color: current === f.key ? "var(--fm-on-ink)" : "var(--fm-ink-3)",
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      <Table className="table-fixed fs-14">
        {/* 手机窄屏只保留「场次 / 净胜球 / 积分」，其余列用 display:none 让位，
            否则 table-fixed 会把列压到互相重叠（数字挤成一团）。 */}
        <colgroup className={isForm || isXg ? "hidden" : "md:hidden"}>
          <col style={{ width: 44 }} />
          <col />
          <col style={{ width: 38 }} />
          <col style={{ width: 54 }} />
          <col style={{ width: 44 }} />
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
              {/* 近 5 场独立成列（桌面端）：5 枚 18px 徽章 + 4×3px 间距 = 102px，
                  再加单元格左右内边距，固定 124px 才能保证最右一枚不被卡片裁掉。 */}
              <col style={{ width: 124 }} />
            </>
          )}
        </colgroup>
        <TableHeader>
          <TableRow className="border-b border-[var(--fm-line-soft)] hover:bg-transparent">
            <TableHead className="h-8 w-9 pl-3 fs-14 font-semibold">#</TableHead>
            <TableHead className="h-8 fs-14 font-semibold">球队</TableHead>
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
                <TableHead className="hidden h-8 px-1 text-center fs-14 font-semibold md:table-cell">
                  近 5 场
                </TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => {
            const on = highlight.includes(r.id);
            const lg = showLegend ? legend?.find((l) => l.indices.includes(i)) : undefined;
            const rawForm: unknown = form?.[r.id] ?? form?.[String(r.id)] ?? [];
            const formForTeam: string[] = (Array.isArray(rawForm) ? rawForm : [])
              .map((f) => {
                if (typeof f === "string") return f;
                const o = f as { resultString?: string; result?: number };
                if (o?.resultString) return o.resultString;
                return o?.result === 1 ? "W" : o?.result === 0 ? "D" : "L";
              })
              .filter(Boolean);
            return (
              <TableRow
                key={`${r.id}-${i}`}
                onClick={() => router.push(`/teams/${r.id}/overview`)}
                data-srow=""
                className={cn(
                  "cursor-pointer border-b-0",
                  collapseAfter !== undefined && i >= collapseAfter && "hidden lg:table-row"
                )}
                style={on ? { background: "var(--fm-hover)" } : undefined}
              >
                <TableCell className="py-[8px] pl-3 pr-1">
                  <span data-srow-pop="" className="flex items-center justify-center gap-1">
                    <span
                      className="h-4 w-[3px] rounded-full"
                      style={{ background: qualBar(r) }}
                    />
                    <span
                      className="fs-14 font-semibold tabular-nums"
                      style={{ color: r.idx === 1 ? "var(--gold)" : "var(--fm-ink-3)" }}
                    >
                      {r.idx}
                    </span>
                  </span>
                </TableCell>

                <TableCell className="py-[8px] pr-1">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Link
                      href={`/teams/${r.id}/overview`}
                      onClick={(e) => e.stopPropagation()}
                      data-srow-pop=""
                      className="flex min-w-0 items-center gap-1.5"
                    >
                      <TeamCrest teamId={r.id} name={r.name} size={17} />
                      <span
                        className="truncate fs-14"
                        style={{ fontWeight: on ? 800 : 600 }}
                      >
                        {zhTeamShort(r.name, lang)}
                      </span>
                    </Link>
                    {!isForm && formForTeam.length > 0 ? (
                      <span className="flex shrink-0 items-center gap-[4px] pl-2.5 md:hidden">
                        {formForTeam.slice(-5).map((f, k) => (
                          <span
                            key={`f-${k}`}
                            className="grid h-[18px] w-[18px] place-items-center rounded-[4px] fs-12 font-semibold leading-none"
                            style={formChipStyle(f)}
                          >
                            {f === "W" ? "胜" : f === "D" ? "平" : "负"}
                          </span>
                        ))}
                      </span>
                    ) : null}
                    {r.deduction ? (
                      <span
                        className="shrink-0 rounded-full px-1 fs-14 font-semibold"
                        style={{ background: "color-mix(in srgb, var(--fm-signal) 14%, transparent)", color: "var(--fm-signal)" }}
                        title="扣分"
                      >
                        {r.deduction}
                      </span>
                    ) : null}
                  </span>
                </TableCell>

                {isForm ? (
                  <>
                    <TableCell className="py-[7px] pr-3 text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        {formForTeam.slice(0, 5).map((f, k) => (
                          <span
                            key={k}
                            className="grid h-4 w-4 place-items-center rounded-[3px] fs-14 font-semibold text-[var(--fm-on-ink)]"
                            style={{
                              background:
                                f === "W"
                                  ? "var(--fm-win)"
                                  : f === "D"
                                    ? "var(--fm-draw)"
                                    : "var(--fm-loss)",
                            }}
                          >
                            {f}
                          </span>
                        ))}
                        {!formForTeam.length ? (
                          <span
                            className="fs-14"
                            style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}
                          >
                            暂无
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                  </>
                ) : isXg ? (
                  <>
                    {[one(r.xg), one(r.xgConceded), diff(r.xgDiff)].map((v, k) => (
                      <TableCell
                        key={k}
                        className="whitespace-nowrap px-1 py-[7px] text-center fs-14 tabular-nums"
                        style={{ color: "var(--fm-ink-3)" }}
                      >
                        {v}
                      </TableCell>
                    ))}
                    <TableCell className="whitespace-nowrap px-1 py-[8px] text-center fs-14 font-semibold tabular-nums">
                      {one(r.xPoints)}
                    </TableCell>
                  </>
                ) : (
                  <>
                    {[r.played, r.wins, r.draws, r.losses].map((v, k) => (
                      <TableCell
                        key={k}
                        className={`whitespace-nowrap px-1 py-[7px] text-center fs-14 tabular-nums ${
                          k === 0 ? "" : "hidden md:table-cell"
                        }`}
                        style={{ color: "var(--fm-ink-3)" }}
                      >
                        {v}
                      </TableCell>
                    ))}
                    <TableCell
                      className="hidden whitespace-nowrap px-1 py-[7px] text-center fs-14 tabular-nums md:table-cell"
                      style={{ color: "var(--fm-ink-3)" }}
                    >
                      {r.scoresStr}
                    </TableCell>
                    <TableCell
                      className="whitespace-nowrap px-1 py-[7px] text-center fs-14 tabular-nums"
                      style={{ color: "var(--fm-ink-3)" }}
                    >
                      {r.goalConDiff > 0 ? `+${r.goalConDiff}` : r.goalConDiff}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-1 py-[8px] text-center fs-14 font-semibold tabular-nums">
                      {r.pts}
                    </TableCell>
                    {/* 近 5 场独立成列：原来挤在队名后面，各行起始位置对不齐 */}
                    <TableCell className="hidden py-[6px] pl-1 pr-3 text-center md:table-cell">
                      {formForTeam.length ? (
                        <span className="inline-flex items-center justify-center gap-[3px]">
                          {formForTeam.slice(-5).map((f, k) => (
                            <span
                              key={`fc-${k}`}
                              className="grid h-[18px] w-[18px] place-items-center rounded-[4px] fs-12 font-semibold leading-none"
                              style={formChipStyle(f)}
                            >
                              {f === "W" ? "胜" : f === "D" ? "平" : "负"}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="fs-14" style={{ color: WEAK_TEXT }}>
                          —
                        </span>
                      )}
                    </TableCell>
                  </>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {showLegend && legend?.length ? (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-4 py-3">
          {legend.map((l) => (
            <span
              key={l.tKey}
              className="flex items-center gap-1.5 fs-14"
              style={{ color: "var(--fm-ink-3)" }}
            >
              <span
                className="h-2 w-2 rounded-sm"
                style={{ background: tone(l.color, qualRank.get(l.color)) }}
              />
              {legendText(l)}
            </span>
          ))}
        </div>
      ) : null}

      {current !== "all" && !isForm ? (
        <p className="px-4 py-2 fs-14" style={{ color: "var(--fm-ink-4, var(--fm-ink-3))" }}>
          {isXg ? "按预期进球（xG）数据排名，与实际积分可能不同。" : `仅统计${current === "home" ? "主场" : "客场"}比赛，排名为${current === "home" ? "主场" : "客场"}积分榜。`}
        </p>
      ) : null}
    </div>
  );
}
