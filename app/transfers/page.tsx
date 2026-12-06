"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import {
  clubName,
  euro,
  feeLabel,
  positionLabel,
  transferAmount,
  type TransferLike,
} from "@/lib/transferZh";
import "./b-transfers.css";

type Transfer = TransferLike & { name: string; playerId: number; transferDate: string };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** 转会日期：同日不给年份，跨年才补年份（列表里年份噪声太大）。 */
function dealDate(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return lang === "en"
    ? d.toLocaleDateString("en-GB", { month: "short", day: "numeric" })
    : `${d.getMonth() + 1}月${d.getDate()}日`;
}

export default function TransfersPage() {
  const { t, lang } = useI18n();
  const zh = lang !== "en";
  const [rows, setRows] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/fm/data/transfers");
        const json = await res.json();
        setRows((json?.transfers ?? []) as Transfer[]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return rows;
    // 中文模式下也能用中文搜；英文原名始终参与匹配。
    return rows.filter((r) => {
      const hay = [
        r.name,
        zhPlayer(r.name, "zh"),
        r.fromClub,
        r.toClub,
        clubName(r.fromClub, "zh"),
        clubName(r.toClub, "zh"),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(k);
    });
  }, [rows, q]);

  /** 页头 KPI：全部取自真实数据（近 7 日 / 涉及俱乐部 / 有价转会 / 最大单笔）。 */
  const stats = useMemo(() => {
    const clubs = new Set<string>();
    let newest = 0;
    let paid = 0;
    let top = 0;
    for (const r of rows) {
      if (r.fromClubId != null) clubs.add(String(r.fromClubId));
      if (r.toClubId != null) clubs.add(String(r.toClubId));
      const ms = Date.parse(r.transferDate ?? "");
      if (Number.isFinite(ms) && ms > newest) newest = ms;
      const amount = transferAmount(r);
      if (amount) {
        paid += 1;
        if (amount > top) top = amount;
      }
    }
    let week = 0;
    if (newest) {
      for (const r of rows) {
        const ms = Date.parse(r.transferDate ?? "");
        if (Number.isFinite(ms) && newest - ms <= WEEK_MS) week += 1;
      }
    }
    return { week, clubs: clubs.size, paid, top, newest };
  }, [rows]);

  const total = filtered.length;
  const countText = loading
    ? t("loading")
    : lang === "en"
      ? `${total} transfers`
      : `${total} 笔`;

  return (
    <div className="fm-page md:mt-4 b2-page b2-trf b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 03</b>
            <i aria-hidden="true">·</i>
            <span>{zh ? "转会频道" : "TRANSFERS"}</span>
            <i className="b2-trf-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-trf-hide-sm">{zh ? "全球转会流" : "DEAL FEED"}</span>
          </p>
          <h1>{t("transferNews")}</h1>
          <p className="b2-ph-sub">
            {zh
              ? "转出 → 转入，按时间倒序；金额为欧元估算，无价者标转会类型。点球员进资料页。"
              : "From → to, newest first. Fees are euro estimates; free/loan moves show the deal type. Open a player for detail."}
          </p>
        </div>

        {!loading && rows.length > 0 ? (
          <div className="b2-ph-kpis">
            <div className="b2-ph-kpi">
              <small>{zh ? "近 7 日" : "Last 7 days"}</small>
              <strong>
                {stats.week}
                <em>{zh ? "笔" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "涉及俱乐部" : "Clubs"}</small>
              <strong>
                {stats.clubs}
                <em>{zh ? "队" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "有价转会" : "With fee"}</small>
              <strong>
                {stats.paid}
                <em>{zh ? "笔" : ""}</em>
              </strong>
            </div>
            <div className="b2-ph-kpi">
              <small>{zh ? "最大单笔" : "Top fee"}</small>
              <strong>{stats.top ? euro(stats.top) : "—"}</strong>
            </div>
          </div>
        ) : null}
      </header>

      <section className="b2-trf-panel" aria-labelledby="trf-feed-heading">
        <div className="b2-trf-th">
          <span className="src">DEAL</span>
          <h2 id="trf-feed-heading">{zh ? "转会流 · 按时间倒序" : "Transfer feed · newest first"}</h2>
          <span className="meta">{stats.newest ? dealDate(new Date(stats.newest).toISOString(), lang) : "—"}</span>
        </div>

        <div className="b2-trf-bar">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder={lang === "en" ? "Search players / clubs" : "搜索球员 / 俱乐部"}
          />
          <p className="b2-trf-count" aria-live="polite" aria-atomic="true">
            {countText}
          </p>
        </div>

        {loading ? (
          <SkeletonRows rows={5} height={12} label={t("loading")} className="pb-4" />
        ) : (
          <div className="b2-trf-list">
            {filtered.map((r, i) => {
              const name = zhPlayer(r.name, lang) || r.name || "球员";
              const pos = positionLabel(r.position);
              const fee = feeLabel(r, lang);
              const paid = transferAmount(r) != null;
              return (
                <Link
                  key={`${r.playerId}-${i}`}
                  href={`/players/${r.playerId}`}
                  className="b2-trf-row fm-focus-inset"
                >
                  <span className="b2-trf-face">
                    {/* 头像加载失败时露出中文首字，不留破图 */}
                    <span aria-hidden="true">{name.slice(0, 1)}</span>
                    <img
                      src={playerImage(r.playerId)}
                      alt=""
                      width={28}
                      height={28}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  </span>

                  <span className="b2-trf-main">
                    <span className="b2-trf-line1">
                      <span className="b2-trf-nm">{name}</span>
                      {pos ? <span className="b2-trf-pos">{pos}</span> : null}
                    </span>
                    <span className="b2-trf-line2">
                      {r.fromClubId ? (
                        <img
                          src={teamLogo(r.fromClubId)}
                          alt=""
                          width={14}
                          height={14}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      ) : null}
                      <span className="b2-trf-club">{clubName(r.fromClub, lang)}</span>
                      <i className="b2-trf-arrow" aria-hidden="true">
                        →
                      </i>
                      {r.toClubId ? (
                        <img
                          src={teamLogo(r.toClubId)}
                          alt=""
                          width={14}
                          height={14}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      ) : null}
                      <span className="b2-trf-club">{clubName(r.toClub, lang)}</span>
                    </span>
                  </span>

                  <span className="b2-trf-side">
                    <span className="b2-trf-fee" data-paid={paid ? "1" : undefined}>
                      {fee}
                    </span>
                    <span className="b2-trf-date">{dealDate(r.transferDate, lang)}</span>
                  </span>
                </Link>
              );
            })}
            {!total && (
              <EmptyState
                icon="⇄"
                className="col-span-full py-12"
                title={t("noData")}
                hint={lang === "en" ? "Try another player or club" : "换个球员或俱乐部再试"}
              />
            )}
          </div>
        )}
      </section>      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "今日赛程", href: "/" },
          { label: "全部联赛", href: "/all-leagues" },
          { label: "FIFA 排名", href: "/fifaranking" },
          { label: "世界新闻", href: "/news" },
        ]}
      />

    </div>
  );
}
