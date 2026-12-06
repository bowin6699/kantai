import type { Metadata } from "next";
import { fm } from "@/lib/fotmob";
import {
  LineupBuilder,
  type SquadPool,
  type TeamOption,
} from "@/components/lineup-builder/LineupBuilder";
import { SQUAD_GROUP_TO_SLOT, type SlotKey } from "@/components/lineup-builder/formations";
import "./b-lb.css";

export const metadata: Metadata = {
  title: "阵容搭建器 — 自选阵型与球员",
  description: "选择阵型、挑选球队、把球员摆到场上，快速搭出你自己的首发阵容。",
};

/** 首页展示的球队（与原站一致，取欧洲豪门 + 国家队）。 */
const TEAM_IDS: { id: number; name: string }[] = [
  { id: 9825, name: "阿森纳" },
  { id: 8650, name: "利物浦" },
  { id: 8634, name: "巴塞罗那" },
  { id: 8633, name: "皇家马德里" },
  { id: 10260, name: "曼联" },
  { id: 8456, name: "曼城" },
  { id: 8455, name: "切尔西" },
  { id: 9823, name: "拜仁慕尼黑" },
];

interface TeamsPayload {
  details?: { id?: number; name?: string };
  squad?: {
    squad?: { title: string; members?: { id: number; name: string; role?: { key?: string; fallback?: string } }[] }[];
  };
}

/** 服务端把第一支球队的阵容取好，首屏就能直接摆人。 */
async function loadFirstPool(teamId: number): Promise<SquadPool | null> {
  try {
    const data = await fm<TeamsPayload>(`data/teams?id=${teamId}`, { revalidate: 3600 });
    const groups = data?.squad?.squad ?? [];
    const byGroup: Record<SlotKey, { id: number; name: string; role?: { key?: string; fallback?: string } }[]> = {
      GK: [],
      DEF: [],
      MID: [],
      FWD: [],
    };
    for (const g of groups) {
      const slot = SQUAD_GROUP_TO_SLOT[g.title];
      if (!slot) continue;
      for (const m of g.members ?? []) {
        if (typeof m?.id === "number" && typeof m?.name === "string") {
          byGroup[slot].push(m);
        }
      }
    }
    return { teamId, teamName: data?.details?.name ?? "", byGroup };
  } catch {
    return null;
  }
}

export default async function LineupBuilderPage() {
  const teams: TeamOption[] = TEAM_IDS;
  const initialPool = await loadFirstPool(teams[0].id);

  return (
    <div className="fm-page b2-lb">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 07</b>
            <span aria-hidden>·</span>
            <i>看台 THE STAND</i>
          </p>
          <h1>阵容搭建器</h1>
          <p className="b2-ph-sub">
            选阵型、挑球队，点球场上的位置换人。阵容仅保存在当前页面，做好后可以截图分享。
          </p>
        </div>
        <div className="b2-ph-kpis">
          <div className="b2-ph-kpi">
            <small>阵型</small>
            <strong>04</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>球队</small>
            <strong>{String(teams.length).padStart(2, "0")}</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>位置</small>
            <strong>11</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>数据源</small>
            <strong>FOTMOB</strong>
          </div>
        </div>
      </header>

      <LineupBuilder teams={teams} initialPool={initialPool} />
    </div>
  );
}
