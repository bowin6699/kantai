"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import { clubName, feeLabel, positionLabel, type TransferLike } from "@/lib/transferZh";

type Transfer = TransferLike & { name: string; playerId: number; transferDate: string };

export default function TransfersPage() {
  const { t, lang } = useI18n();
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

  return (
    <div className="mx-auto w-full max-w-[1500px] px-gutter md:mt-4">
      <div className="fm-glass">
        <div className="px-4 pb-2 pt-3">
          <h1 className="fs-16 font-semibold">{t("transferNews")}</h1>
          <p
            className="mt-1 fs-14"
            style={{ color: "var(--fm-ink-4)" }}
            aria-live="polite"
            aria-atomic="true"
          >
            {loading
              ? t("loading")
              : lang === "en"
                ? `${filtered.length} transfers`
                : `${filtered.length} 笔`}
          </p>
        </div>

        <div className="px-4 pb-2">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder={lang === "en" ? "Search players / clubs" : "搜索球员 / 俱乐部"}
          />
        </div>

        {loading ? (
          <SkeletonRows rows={5} height={12} label={t("loading")} className="pb-4" />
        ) : (
          <div className="fm-fade lg:grid lg:grid-cols-2 lg:gap-x-6 lg:px-2">
            {filtered.map((r, i) => {
              const name = zhPlayer(r.name, lang) || r.name || "球员";
              return (
                <Link
                  key={`${r.playerId}-${i}`}
                  href={`/players/${r.playerId}`}
                  className="hv fm-focus-inset flex min-h-row items-center gap-3 border-b px-4 py-2 transition-colors last:border-0 hover:bg-hover lg:px-3"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <span
                    className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full"
                    style={{ background: "var(--fm-hover)" }}
                  >
                    {/* 头像加载失败时露出中文首字，不留破图 */}
                    <span
                      aria-hidden="true"
                      className="fs-14 font-semibold"
                      style={{ color: "var(--fm-ink-4)" }}
                    >
                      {name.slice(0, 1)}
                    </span>
                    <img
                      src={playerImage(r.playerId)}
                      alt=""
                      width={32}
                      height={32}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate fs-16 font-semibold">{name}</span>
                      {positionLabel(r.position) && (
                        <span
                          className="shrink-0 rounded-sm px-1 fs-14 font-semibold"
                          style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
                        >
                          {positionLabel(r.position)}
                        </span>
                      )}
                    </div>
                    <div
                      className="mt-1 flex items-center gap-1 fs-14"
                      style={{ color: "var(--fm-ink-3)" }}
                    >
                      {r.fromClubId && (
                        <img
                          src={teamLogo(r.fromClubId)}
                          alt=""
                          width={16}
                          height={16}
                          loading="lazy"
                          className="h-4 w-4 shrink-0 object-contain"
                        />
                      )}
                      <span className="truncate">{clubName(r.fromClub, lang)}</span>
                      <span style={{ color: "var(--fm-ink-3)" }}>→</span>
                      {r.toClubId && (
                        <img
                          src={teamLogo(r.toClubId)}
                          alt=""
                          width={16}
                          height={16}
                          loading="lazy"
                          className="h-4 w-4 shrink-0 object-contain"
                        />
                      )}
                      <span className="truncate">{clubName(r.toClub, lang)}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={`fs-16 ${feeLabel(r, lang).startsWith("€") ? "font-semibold" : "font-medium"}`}
                      style={{
                        color: feeLabel(r, lang).startsWith("€") ? "var(--fm-ink)" : "var(--fm-ink-3)",
                      }}
                    >
                      {feeLabel(r, lang)}
                    </div>
                    <div className="fs-14" style={{ color: "var(--fm-ink-3)" }}>
                      {(() => {
                        const d = new Date(r.transferDate);
                        return lang === "en"
                          ? d.toLocaleDateString("en-GB", {
                              month: "short",
                              day: "numeric",
                            })
                          : `${d.getMonth() + 1}月${d.getDate()}日`;
                      })()}
                    </div>
                  </div>
                </Link>
              );
            })}
            {!filtered.length && (
              <EmptyState
                icon="⇄"
                className="col-span-full py-12"
                title={t("noData")}
                hint={lang === "en" ? "Try another player or club" : "换个球员或俱乐部再试"}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}