/**
 * Round 41-A：球队「每日摘要」翻译上下文。
 *
 * 背景：摘要 3 段原本每条独立发一次翻译请求，模型看不到球队/对手/联赛名，
 * 「同篇译名统一」在当前架构下不可能做到。这里把球队页 payload 里的确定信息
 * 抽成一份结构化上下文，交给 `lib/translate.ts` 的整批翻译与
 * `lib/summaryEntityCheck.ts` 的实体一致性校验共用。
 *
 * 只取确定字段（球队名、联赛名、下一场/上一场对手），不做语义猜测。
 */

import type { FixtureSide, TeamFixtureItem, TeamPayloadData } from "@/components/team/types";
import { zhLeague, zhTeam } from "./zhNames";

export interface TeamSummaryContext {
  /** 球队英文名（上游原文写法）。 */
  teamEn: string;
  /**
   * 球队中文名（与全站展示一致）。仅当站点词典确实有中文译名时才给；
   * 未知/无译名的球队留空，避免把英文名当成“中文名”要求译文必须出现。
   */
  teamZh?: string;
  leagueEn?: string;
  leagueZh?: string;
  opponentEn?: string;
  opponentZh?: string;
}

function fixtureSide(
  item: TeamFixtureItem | null | undefined,
  selfId: number | string | undefined,
  selfName: string,
): { en: string; zh: string } | null {
  if (!item) return null;
  if (item.opponent?.name) {
    const en = item.opponent.name.trim();
    if (!en) return null;
    const zh = zhTeam(en);
    return { en, zh: hasCjk(zh) && zh !== en ? zh : "" };
  }
  const sides = [item.home, item.away].filter((side): side is FixtureSide => Boolean(side?.name));
  if (sides.length < 2) return null;
  const other =
    sides.find((side) => selfId != null && String(side.id) !== String(selfId)) ??
    sides.find((side) => side.name.trim() !== selfName);
  if (!other?.name) return null;
  const en = other.name.trim();
  if (!en || en === selfName) return null;
  const zh = zhTeam(en);
  return { en, zh: hasCjk(zh) && zh !== en ? zh : "" };
}

/** 站点词典对未知球队会原样返回英文；只有含汉字才算真正的中文译名。 */
function hasCjk(value: string | undefined): value is string {
  return Boolean(value && /[\u3400-\u9fff]/.test(value));
}

/**
 * 从球队 payload 生成摘要翻译上下文；payload 不完整时返回 `undefined`
 * （调用方退回旧的无上下文链路，绝不让页面因上下文缺失而失败）。
 */
export function buildTeamSummaryContext(
  payload: TeamPayloadData | null | undefined,
): TeamSummaryContext | undefined {
  const details = payload?.details;
  const teamName = details?.name;
  if (!details || typeof teamName !== "string") return undefined;
  const teamEn = teamName.trim();
  if (!teamEn) return undefined;

  const overview = payload?.overview as unknown as
    | { nextMatch?: TeamFixtureItem | null; lastMatch?: TeamFixtureItem | null }
    | undefined;
  const side =
    fixtureSide(overview?.nextMatch, details.id, teamEn) ??
    fixtureSide(overview?.lastMatch, details.id, teamEn);

  const leagueName = details.primaryLeagueName ?? details.leagueName;
  const leagueEn = typeof leagueName === "string" ? leagueName.trim() : "";
  const leagueZh = leagueEn ? zhLeague(leagueEn) : "";

  const teamZh = zhTeam(teamEn);
  return {
    teamEn,
    teamZh: hasCjk(teamZh) && teamZh !== teamEn ? teamZh : undefined,
    leagueEn: leagueEn || undefined,
    leagueZh: hasCjk(leagueZh) && leagueZh !== leagueEn ? leagueZh : undefined,
    opponentEn: side?.en || undefined,
    opponentZh: side && side.zh ? side.zh : undefined,
  };
}

/**
 * prompt 里的上下文段落。明确要求「上下文只用于统一译名」，
 * 防止模型把上下文球队名硬塞进原文没提到的句子（那会制造新的张冠李戴）。
 */
export function summaryContextPromptBlock(context: TeamSummaryContext | undefined): string {
  if (!context) return "";
  const lines: string[] = [];
  lines.push(`球队：${context.teamEn}${context.teamZh ? `（${context.teamZh}）` : ""}`);
  if (context.leagueEn) {
    lines.push(
      `联赛：${context.leagueEn}${context.leagueZh ? `（${context.leagueZh}）` : ""}`,
    );
  }
  if (context.opponentEn) {
    lines.push(
      `对手：${context.opponentEn}${context.opponentZh ? `（${context.opponentZh}）` : ""}`,
    );
  }
  return [
    "",
    "【本篇球队上下文】",
    ...lines,
    "上下文只用于统一译名：原文没有提到的球队、球员、赛事，绝不要硬塞进译文；上下文里的队名出现在原文时，必须使用括号内的中文译名。",
  ].join("\n");
}

/** 上下文里的「英文 → 中文」固定译名行，拼到术语块里一起注入。 */
export function summaryContextGlossaryLines(context: TeamSummaryContext | undefined): string[] {
  if (!context) return [];
  const out: string[] = [];
  if (context.teamZh && context.teamZh !== context.teamEn) {
    out.push(`- ${context.teamEn} → ${context.teamZh}`);
  }
  if (context.leagueZh && context.leagueEn) {
    out.push(`- ${context.leagueEn} → ${context.leagueZh}`);
  }
  if (context.opponentZh && context.opponentEn) {
    out.push(`- ${context.opponentEn} → ${context.opponentZh}`);
  }
  return out;
}
