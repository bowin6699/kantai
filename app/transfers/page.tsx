"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { playerImage, teamLogo } from "@/lib/fotmob";
import { useI18n } from "@/lib/i18n";
import { zhPlayer } from "@/lib/zhPlayers";
import { SearchInput } from "@/components/ui/SearchInput";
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
    <div className="mx-auto w-full max-w-[1500px] px-3 md:mt-4 md:px-5">
      <div
        className="fm-glass md:rounded-[10px]"
      >
        <div className="px-4 pb-2 pt-3.5">
          <h1 className="fs-16 font-semibold">{t("transferNews")}</h1>
          <p className="mt-0.5 fs-14" style={{ color: "var(--fm-ink-4)" }}>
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
          <div className="px-4 pb-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 py-3">
                <div className="fm-skeleton h-8 w-8 rounded-full" />
                <div className="flex-1">
                  <div className="fm-skeleton mb-1.5 h-3 w-32" />
                  <div className="fm-skeleton h-2.5 w-44" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="fm-fade lg:grid lg:grid-cols-2 lg:gap-x-6 lg:px-2">
            {filtered.map((r, i) => {
              const name = zhPlayer(r.name, lang) || r.name || "球员";
              return (
                <Link
                  key={`${r.playerId}-${i}`}
                  href={`/players/${r.playerId}`}
                  className="flex items-center gap-2.5 border-b px-4 py-2.5 transition-colors last:border-0 hover:bg-[var(--fm-hover)] lg:px-3 hv"
                  style={{ borderColor: "var(--fm-line-soft)" }}
                >
                  <span
                    className="relative grid h-[30px] w-[30px] shrink-0 place-items-center overflow-hidden rounded-full"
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
                      width={30}
                      height={30}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate fs-16 font-semibold">{name}</span>
                      {positionLabel(r.position) && (
                        <span
                          className="shrink-0 rounded-[3px] px-1 fs-14 font-semibold"
                          style={{ background: "var(--fm-hover)", color: "var(--fm-ink-3)" }}
                        >
                          {positionLabel(r.position)}
                        </span>
                      )}
                    </div>
                    <div
                      className="mt-0.5 flex items-center gap-1.5 fs-14"
                      style={{ color: "var(--fm-ink-3)" }}
                    >
                      {r.fromClubId && (
                        <img
                          src={teamLogo(r.fromClubId)}
                          alt=""
                          width={13}
                          height={13}
                          loading="lazy"
                          className="h-[13px] w-[13px] shrink-0 object-contain"
                        />
                      )}
                      <span className="truncate">{clubName(r.fromClub, lang)}</span>
                      <span style={{ color: "var(--fm-ink-4)" }}>→</span>
                      {r.toClubId && (
                        <img
                          src={teamLogo(r.toClubId)}
                          alt=""
                          width={13}
                          height={13}
                          loading="lazy"
                          className="h-[13px] w-[13px] shrink-0 object-contain"
                        />
                      )}
                      <span className="truncate">{clubName(r.toClub, lang)}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className="fs-16"
                      style={{
                        color: feeLabel(r, lang).startsWith("€") ? "var(--fm-ink)" : "var(--fm-ink-3)",
                        fontWeight: feeLabel(r, lang).startsWith("€") ? 600 : 500,
                      }}
                    >
                      {feeLabel(r, lang)}
                    </div>
                    <div className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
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
              <div className="col-span-full flex flex-col items-center justify-center px-4 py-12 text-center">
                <span className="fs-20 opacity-45">⇄</span>
                <p className="mt-1 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
                  {t("noData")}
                </p>
                <p className="mt-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                  {lang === "en" ? "Try another player or club" : "换个球员或俱乐部再试"}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}