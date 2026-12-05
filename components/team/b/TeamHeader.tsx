import { FavStar } from "@/components/ui/FavStar";
import { zhCountryOrCode } from "@/lib/zhCountries";
import { zhLeague, zhTeam } from "@/lib/zhNames";
import { zhStadium } from "@/lib/zhPlaces";
import { FormPills } from "../TeamPanels";
import { TeamCrest } from "./TeamCrest";

/**
 * 球队页频道头（B-SPEC 10.3 数据页共同骨架 · 10.5 球队页）。
 *
 *   CH 04 · 球队频道 · 原文队名 · 联赛        排名 / 积分 / 均分  [★]
 *   队徽       曼城                            近 5 场  W W D W L
 *              主教练 / 球场 / 国家
 *
 * 数据全部由页面（服务端）算好传入；关注按钮仍是原来的 FavStar，props 与行为不变。
 * 颜色只取 --b-* 令牌，结构与类名在 components/team/teamConsole.css。
 */

/** 队徽回退用的队码：中文取前两字，拉丁取前三字母大写（与比赛页同一规则）。 */
function teamCode(name: string): string {
  const cjk = /[\u3400-\u9fff]/.test(name) ? name.match(/[\u3400-\u9fff]+/g)?.join("") : null;
  if (cjk) return cjk.slice(0, 2);
  return name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "—";
}

export function TeamHeader({
  id,
  name,
  country,
  leagueName,
  venueName,
  rank,
  points,
  ratingAvg,
  form,
}: {
  id: number;
  name: string;
  country?: string | null;
  leagueName?: string | null;
  venueName?: string | null;
  rank?: number | null;
  points?: number | null;
  ratingAvg?: number | null;
  form?: (string | { resultString?: string })[] | null;
}) {
  const zhName = zhTeam(name);
  const countryZh = country ? zhCountryOrCode(country) : "";
  const stadium = venueName ? zhStadium(venueName) : "";
  const subline = [name, countryZh, stadium].filter(Boolean).join(" · ");

  return (
    <header className="tmb-chan">
      <TeamCrest id={id} code={teamCode(zhName)} />

      <div className="tmb-chan-main">
        <p className="tmb-kicker">
          <b>CH 04</b>
          <span className="sep" aria-hidden>
            ·
          </span>
          <span>球队频道</span>
          <span className="sep hide-sm" aria-hidden>
            ·
          </span>
          <span className="hide-sm">{name}</span>
          {leagueName ? (
            <>
              <span className="sep" aria-hidden>
                ·
              </span>
              <span>{zhLeague(leagueName)}</span>
            </>
          ) : null}
        </p>

        <h1 className="tmb-name">
          {zhName}
          {subline ? <small>{subline}</small> : null}
        </h1>

        {form?.length ? (
          <div className="tmb-formline">
            <span>近 {Math.min(5, form.length)} 场</span>
            <FormPills form={form} />
          </div>
        ) : null}
      </div>

      <div className="tmb-side">
        <div className="tmb-kpi">
          <span className="lbl">排名</span>
          <b>{typeof rank === "number" && rank > 0 ? String(rank).padStart(2, "0") : "—"}</b>
        </div>
        <div className="tmb-kpi">
          <span className="lbl">积分</span>
          <b>{typeof points === "number" ? points : "—"}</b>
        </div>
        <div className="tmb-kpi">
          <span className="lbl">均分</span>
          <b className={ratingAvg ? "" : "dim"}>
            {typeof ratingAvg === "number" && ratingAvg > 0 ? ratingAvg.toFixed(2) : "—"}
          </b>
        </div>
        <div className="tmb-fav">
          <FavStar kind="team" id={id} name={name} label={zhName} size={19} />
        </div>
      </div>
    </header>
  );
}
