import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { fm, scrapePlayerStats } from "@/lib/fotmob";
import { zhTeam } from "@/lib/zhNames";
import { zhPlayer } from "@/lib/zhPlayers";
import { FootNote, Notice, PageHead, PageShell } from "@/components/extra/Shell";
import { ComparePanel } from "@/components/player/ComparePanel";
import {
  ComparePicker,
  type ComparePlayerBrief,
} from "@/components/player/ComparePicker";
import type { PlayerDataExt } from "@/components/player/types";
import "./b-compare.css";

/* 对比结果两两组合，不进全页缓存；球员数据本身由 fm 的 revalidate 控制 */
export const dynamic = "force-dynamic";

const REVALIDATE = 1800;

type SearchParams = Promise<{ p1?: string | string[]; p2?: string | string[] }>;

/** 上游对未知 / 非法 id 返回 `200 null`，这里统一守卫，取不到按「未找到」处理。 */
const getPlayer = cache(async (id: string) => {
  const p = await fm<PlayerDataExt>(`data/playerData?id=${id}`, { revalidate: REVALIDATE });
  if (!p || typeof p.id !== "number") return null;
  // 上游 2026-11 起可能不返回 firstSeasonStats，与球员页保持一致地做一次内联抓取兜底
  if (!p.firstSeasonStats) {
    const stats = await scrapePlayerStats<NonNullable<PlayerDataExt["firstSeasonStats"]>>(id);
    if (stats) return { ...p, firstSeasonStats: stats };
  }
  return p;
});

const isPlayer = (p: PlayerDataExt | null): p is PlayerDataExt =>
  Boolean(p) && typeof p?.id === "number";

/** p1/p2 只接受纯数字 id；数组时取第一个 */
function readId(value?: string | string[]): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const id = raw?.trim();
  return id && /^\d+$/.test(id) ? id : null;
}

function playerName(p: PlayerDataExt): string {
  return zhPlayer(p.name) || `球员 ${p.id}`;
}

function toBrief(p: PlayerDataExt | null): ComparePlayerBrief | undefined {
  if (!p) return undefined;
  return {
    id: String(p.id),
    name: playerName(p),
    teamName: zhTeam(p.primaryTeam?.teamName) || undefined,
  };
}

const getPlayerOrNull = (id: string | null) =>
  id ? getPlayer(id).catch(() => null) : Promise.resolve(null);

/** 选择模式下的三步说明：B 面板里用等宽序号 + 说明行呈现。 */
const STEPS: Array<[string, string]> = [
  ["01", "两位球员：中文名或英文名都能搜，选中即填一格"],
  ["02", "自动对比：两格都选好后直接跳到结果页，无需再点按钮"],
  ["03", "结果：双列球员卡 + 关键数据条 + 逐项对比表，地址栏链接可直接分享"],
];

/* -------------------------------- 页面 ---------------------------------- */

export default async function ComparePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const id1 = readId(sp.p1);
  const id2 = readId(sp.p2);

  const [raw1, raw2] = await Promise.all([getPlayerOrNull(id1), getPlayerOrNull(id2)]);
  const left = isPlayer(raw1) ? raw1 : null;
  const right = isPlayer(raw2) ? raw2 : null;

  const compareReady = Boolean(left && right && left.id !== right.id);

  if (left && right && compareReady) {
    const name1 = playerName(left);
    const name2 = playerName(right);
    return (
      <PageShell wide>
        <div className="b2-cmp">
          <PageHead
            kicker="CH 12 · 对比"
            title="球员对比"
            sub={`${name1} 与 ${name2} 的赛季数据对比`}
            aside={
              <Link href={`/compare?p1=${left.id}`} className="b2-cmp-btn fm-hit">
                重新选择
              </Link>
            }
          />
          <ComparePanel left={left} right={right} />
          <FootNote>
            <span className="b2-cmp-foot">
              数据来自 FotMob 本赛季分组统计 · 每项为联赛 / 杯赛总计口径
            </span>
          </FootNote>
        </div>
      </PageShell>
    );
  }

  /* 选择模式：p1 / p2 缺失、取不到、或选了同一人 */
  const notices: string[] = [];
  if (id1 && !left) notices.push("未找到第一位球员");
  if (id2 && !right) notices.push("未找到第二位球员");
  if (right && left && left.id === right.id) notices.push("不能对比同一位球员");

  // 同一人时只预填一格，逼着换一位；否则各自预填（从球员页「对比」进来时 p1 已选好）
  const initialLeft = toBrief(left);
  const initialRight =
    left && right && left.id === right.id ? undefined : toBrief(right);

  return (
    <PageShell>
      <div className="b2-cmp">
        <PageHead
          kicker="CH 12 · 对比"
          title="球员对比"
          sub="选择两名球员，逐项对比本赛季数据"
        />
        {notices.map((notice) => (
          <Notice key={notice} title={notice}>
            {notice === "不能对比同一位球员"
              ? "请更换其中一位球员后再开始对比。"
              : "请重新搜索并选择球员；若这是刚收录的球员，稍后再试。"}
          </Notice>
        ))}
        <div className="b2-cmp-steps">
          <div className="b2-cmp-steps-head">
            <span className="b2-cmp-kicker">
              <b>HOW</b> · 三步
            </span>
            <span className="b2-cmp-steps-line" aria-hidden />
          </div>
          <ol className="b2-cmp-steps-list">
            {STEPS.map(([n, text]) => (
              <li key={n} className="b2-cmp-step">
                <span className="b2-cmp-step-n" aria-hidden>
                  {n}
                </span>
                <span className="b2-cmp-step-t">{text}</span>
              </li>
            ))}
          </ol>
        </div>
        <ComparePicker initialLeft={initialLeft} initialRight={initialRight} />
        <FootNote>
          <span className="b2-cmp-foot">
            数据来自 FotMob 本赛季分组统计 · 对比结果可直接分享地址栏链接
          </span>
        </FootNote>
      </div>
    </PageShell>
  );
}

/* ------------------------------- Metadata -------------------------------- */

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const sp = await searchParams;
  const id1 = readId(sp.p1);
  const id2 = readId(sp.p2);
  if (!id1 && !id2) return { title: "球员对比" };

  try {
    const [p1, p2] = await Promise.all([getPlayerOrNull(id1), getPlayerOrNull(id2)]);
    const a = isPlayer(p1) ? playerName(p1) : null;
    const b = isPlayer(p2) ? playerName(p2) : null;
    if (a && b) return { title: `${a} vs ${b} · 球员对比` };
    if (a || b) return { title: `${a ?? b} · 球员对比` };
  } catch {
    // 取数失败时回落到通用标题
  }
  return { title: "球员对比" };
}
