"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { teamLogo } from "@/lib/fotmob";
import { EmptyState } from "@/components/ui/States";
import { useI18n } from "@/lib/i18n";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { hhmm, monthDay } from "@/lib/format";
import { zhPlayer } from "@/lib/zhPlayers";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { PlayerAvatar } from "./PlayerAvatar";
import { ratingBg } from "./rating";
import { Tile } from "./b/Tile";
import type { SquadGroup, SquadMember, TeamFixtureItem } from "./types";

/* ------------------------------- 赛程列表 -------------------------------- */

/**
 * B 控制台赛程面板：日期 / 赛事 / 主客 / 队徽 + 对手 / 比分或开球 / 结果方块。
 * 「日期 / 赛事 / 队徽」都有数据才画，缺数据时不留空列；行高 44 保证触屏命中区。
 */
export function TeamFixtures({
  fixtures,
  teamId,
  folding = false,
  title = "赛程",
  src = "FIX",
}: {
  fixtures: TeamFixtureItem[];
  teamId: number;
  /** 仅 fixtures tab 开启「默认定位当前赛程」；overview 复用旧行为（不折叠、不排序）。 */
  folding?: boolean;
  /** 面板标题（overview 里「接下来的比赛 / 近期战绩」，赛程 tab 里「全部赛程」） */
  title?: string;
  /** 面板左上角信源标签 */
  src?: string;
}) {
  const { t, lang } = useI18n();
  const [showAll, setShowAll] = useState(false);

  // 上游 allFixtures 不保证严格时间序，先按 utcTime 升序排（无效时间排末尾），
  // 再定位「当前赛程」。overview 传入的是已切片的 upcoming/past，保持原顺序。
  const ordered = useMemo(() => {
    if (!folding) return fixtures;
    const ts = (f: TeamFixtureItem) => {
      const raw = f.status?.utcTime;
      const v = raw ? new Date(raw).getTime() : Number.NaN;
      return Number.isFinite(v) ? v : Number.POSITIVE_INFINITY;
    };
    return [...fixtures].sort((a, b) => ts(a) - ts(b));
  }, [fixtures, folding]);

  // 第一场未开赛或进行中的比赛；全部完赛则折叠全部历史（currentIdx = length）。
  const currentIdx = useMemo(() => {
    if (!folding) return 0;
    const idx = ordered.findIndex((f) => !f.status?.finished);
    return idx >= 0 ? idx : ordered.length;
  }, [ordered, folding]);

  const startAt = !showAll && currentIdx > 0 ? currentIdx : 0;
  const visible = startAt > 0 ? ordered.slice(startAt) : ordered;

  if (!fixtures.length) return <EmptyState compact title={t("noUpcoming")} />;

  return (
    <Tile src={src} title={title} meta={`${fixtures.length} 场`}>
      {folding && !showAll && currentIdx > 0 && (
        <div className="tmb-btn-wrap">
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="tmb-btn"
            data-show-all-matches=""
            data-show-all-rounds=""
          >
            查看前面的赛程（共 {currentIdx} 场）
          </button>
        </div>
      )}
      {folding && showAll && currentIdx > 0 && (
        <div className="tmb-btn-wrap">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="tmb-btn"
            data-back-to-current=""
          >
            回到当前赛程
          </button>
        </div>
      )}

      {visible.map((f, i) => {
        const isHome = String(f.home?.id) === String(teamId);
        const opp = isHome ? f.away : f.home;
        const myScore = isHome ? f.home?.score : f.away?.score;
        const oppScore = isHome ? f.away?.score : f.home?.score;
        const fin = f.status?.finished;
        const live = f.status?.started && !f.status?.finished;
        const res =
          fin && myScore !== undefined && oppScore !== undefined
            ? myScore > oppScore
              ? "W"
              : myScore === oppScore
                ? "D"
                : "L"
            : null;

        return (
          <Link
            key={`${f.id}-${i}`}
            href={`/match/${f.id}`}
            className="tmb-fx fm-focus-inset"
          >
            <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
              <span className={`tmb-fx-date${live ? " is-live" : ""}`}>
                {live ? "LIVE" : monthDay(new Date(f.status?.utcTime ?? 0), lang)}
              </span>

              {f.tournament?.name ? (
                <span className="tmb-fx-cname">{zhLeague(f.tournament.name, lang)}</span>
              ) : null}

              <span className="tmb-fx-ha">{isHome ? "主" : "客"}</span>

              <span className="tmb-fx-opp">
                <img src={teamLogo(opp?.id ?? 0)} alt="" width={16} height={16} />
                <span>{zhTeam(opp?.name, lang)}</span>
              </span>

              {fin || live ? (
                <span className={`tmb-fx-score${live ? " is-live" : ""}`}>
                  {myScore ?? 0}–{oppScore ?? 0}
                </span>
              ) : (
                <span className="tmb-fx-time">{hhmm(f.status?.utcTime)}</span>
              )}

              {res && (
                <span
                  className={`tmb-res ${res === "W" ? "w" : res === "D" ? "d" : "l"}`}
                  title={res === "W" ? "胜" : res === "D" ? "平" : "负"}
                >
                  {res === "W" ? "胜" : res === "D" ? "平" : "负"}
                </span>
              )}
            </span>
          </Link>
        );
      })}
    </Tile>
  );
}

/* -------------------------------- 阵容列表 ------------------------------- */

const GROUP_TITLE: Record<string, string> = {
  coach: "教练组",
  keepers: "门将",
  defenders: "后卫",
  midfielders: "中场",
  attackers: "前锋",
};

/**
 * B 阵容表：按位置分组（每组一个 tbody + 组头行），列 = 号码 / 球员 / 年龄 / 进球 / 评分。
 * 390 隐藏年龄与进球两列（CSS `.md-only`），号码 + 球员 + 评分始终可见，不横向滚动。
 */
export function SquadList({ groups }: { groups: SquadGroup[] }) {
  if (!groups?.length) return <EmptyState compact title="暂无阵容" />;

  const total = groups.reduce((n, g) => n + (g.members?.length ?? 0), 0);

  return (
    <Tile src="SQD" title="一线队名单" meta={`${total} 人`}>
      <table className="tmb-tbl">
        <thead>
          <tr>
            <th scope="col" className="r">
              #
            </th>
            <th scope="col">球员</th>
            <th scope="col" className="r md-only">
              年龄
            </th>
            <th scope="col" className="r md-only">
              进球
            </th>
            <th scope="col" className="r">
              评分
            </th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.title}>
            <tr className="tmb-gh">
              <th scope="colgroup" colSpan={5}>
                <span className="tmb-gh-in">
                  <span>{GROUP_TITLE[g.title] ?? g.title}</span>
                  <b>{g.members.length}</b>
                </span>
              </th>
            </tr>
            {g.members.map((m) => (
              <SquadRow key={m.id} m={m} />
            ))}
          </tbody>
        ))}
      </table>
    </Tile>
  );
}

function SquadRow({ m }: { m: SquadMember }) {
  const { lang } = useI18n();
  const staff = m.role?.key === "coach";
  const goals = typeof m.goals === "number" && m.goals > 0 ? m.goals : 0;
  const rating = typeof m.rating === "number" && m.rating > 0 ? m.rating : null;

  return (
    <tr>
      <td className="pos">{m.shirtNumber ?? ""}</td>
      <td className="nm">
        <Link href={`/players/${m.id}`} className="fm-focus-inset" title={zhPlayer(m.name, lang)}>
          <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
            <PlayerAvatar id={m.id} name={m.name} size={26} />
            <span className="pn">
              {zhPlayer(m.name, lang)}
              {m.injury ? (
                <span className="tmb-inj" title="伤停">
                  伤
                </span>
              ) : null}
              {staff ? (
                <span className="sub">{zhCountryOrCode(m.cname || m.ccode || "", lang)}</span>
              ) : null}
            </span>
          </span>
        </Link>
      </td>
      <td className="n dim md-only">{!staff && m.age ? m.age : "—"}</td>
      <td className="n md-only">{!staff && goals > 0 ? goals : "—"}</td>
      <td className="n">
        {rating ? (
          <span className="tmb-rate" style={{ background: ratingBg(rating) }}>
            {rating.toFixed(2)}
          </span>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}

/* -------------------------------- 近况条形 ------------------------------- */

export function FormPills({ form }: { form: (string | { resultString?: string })[] }) {
  if (!form?.length) return null;
  const seq = form
    .slice(-5)
    .map((f) => (typeof f === "string" ? f : (f?.resultString ?? "")))
    .filter(Boolean);
  return (
    <span className="tmb-form">
      <span className="sr-only">近 {seq.length} 场：</span>
      {seq.map((f, i) => (
        <i
          key={i}
          className={f === "W" ? "w" : f === "D" ? "d" : "l"}
          aria-hidden="true"
        >
          {f === "W" ? "胜" : f === "D" ? "平" : "负"}
        </i>
      ))}
    </span>
  );
}
