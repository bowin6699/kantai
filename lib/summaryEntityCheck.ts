/**
 * Round 41-A/D：球队「每日摘要」译文的实体一致性校验。
 *
 * 摘要路径此前完全没有质检，线上出现过「埃弗顿 → 托特纳姆热刺」「伯恩茅斯 → 切尔西」
 * 这类张冠李戴。这里只做**确定性**检查（不评价文笔）：
 *  1. 原文提到的球队/对手/联赛，译文必须出现对应的中文译名；
 *  2. 原文命中的专有名词术语（俱乐部/球员/教练），译文必须使用术语表译名；
 *  3. 原文里的比分（如 2-1）必须原样保留。
 *
 * 只对「首字母大写且中文名含汉字」的术语做专名检查，避免把 brace/derby
 * 这类普通短语判定成漏译（那些由 translateGuard 的一致性规则负责）。
 */

import { FOOTBALL_GLOSSARY, filterOverlappingEntries, matchGlossaryForText } from "./footballGlossary";
import type { GlossaryEntry } from "./footballGlossary";
import type { TeamSummaryContext } from "./summaryContext";

export interface SummaryEntityIssue {
  code: string;
  /** 可直接回灌给模型的中文修订理由。 */
  message: string;
  /**
   * 是否属于「必须整批拒绝」的硬伤：球队/比分张冠李戴 = true；
   * 术语表专名缺失 = false（B 站兜底时允许个别专名漏译，保留英文的代价太高）。
   */
  severe?: boolean;
}

/** 专有名词术语：首字母大写、且有中文译名（Opta 这类原样保留的不算）。 */
function isProperEntity(entry: GlossaryEntry): boolean {
  return /^[A-ZÀ-Ý]/.test(entry.en) && /[\u3400-\u9fff]/.test(entry.zh);
}

const SCORE_RE = /\b(\d{1,2})\s*[-–—:比]\s*(\d{1,2})\b/g;
/** ISO 日期 / 时钟时间不算比分（2:30、2026-12-03 不能被当成 score）。 */
const DATE_TIME_RE = /\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}:\d{2}(?::\d{2})?)\b/g;

function mentions(text: string, name: string | undefined): boolean {
  const value = name?.trim();
  if (!value || value.length < 2) return false;
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![A-Za-zÀ-ÿ])${escaped}(?![A-Za-zÀ-ÿ])`, "gi");
  for (const match of text.matchAll(re)) {
    const index = match.index ?? 0;
    const rest = text.slice(index + match[0].length);
    // "Inter" 不能命中 "Inter Miami"，"City" 不能命中 "Manchester City" 之外的地名短语：
    // 紧跟「空格 + 大写单词」时视为更长的专名，跳过（宁漏勿错）。
    if (/^\s+[A-ZÀ-Ý][a-z]/.test(rest)) continue;
    return true;
  }
  return false;
}

function containsZh(text: string, name: string | undefined): boolean {
  const value = name?.trim();
  return Boolean(value && value.length >= 2 && text.includes(value));
}

/**
 * 返回不确定即为空数组；有 issue 时调用方应回灌修订或整批降级 B 站。
 */
export function checkSummaryEntities(
  enParagraphs: string[],
  zhParagraphs: string[],
  context?: TeamSummaryContext,
): SummaryEntityIssue[] {
  const en = enParagraphs.join("\n");
  const zh = zhParagraphs.join("\n");
  if (!en.trim() || !zh.trim()) return [];

  const issues: SummaryEntityIssue[] = [];

  // ① 上下文实体：原文提到就必须译出来（防止「埃弗顿 → 热刺」式替换）。
  const entities: { en?: string; zh?: string; label: string }[] = [
    { en: context?.teamEn, zh: context?.teamZh, label: "球队" },
    { en: context?.opponentEn, zh: context?.opponentZh, label: "对手" },
    { en: context?.leagueEn, zh: context?.leagueZh, label: "联赛" },
  ];
  for (const entity of entities) {
    if (!mentions(en, entity.en) || !entity.en || !entity.zh) continue;
    if (!containsZh(zh, entity.zh)) {
      issues.push({
        code: `context-${entity.label}`,
        severe: true,
        message: `原文提到了${entity.label}「${entity.en}」，译文必须使用「${entity.zh}」，不能替换成其他球队/赛事，也不能省略。`,
      });
    }
  }

  // ② 术语表命中的专有名词必须按术语表译（同篇一致性的确定性部分）。
  const glossary = filterOverlappingEntries(matchGlossaryForText(en).filter(isProperEntity));
  for (const entry of glossary) {
    if (!containsZh(zh, entry.zh)) {
      issues.push({
        code: `glossary-${entry.en}`,
        message: `原文出现「${entry.en}」，译文必须使用术语表译名「${entry.zh}」。`,
      });
    }
  }

  // ③ 比分必须原样保留（先剥离日期/时刻，比分分隔符允许 - – — : 比）。
  const enNoDates = en.replace(DATE_TIME_RE, " ");
  const zhNoDates = zh.replace(DATE_TIME_RE, " ");
  const enScores = [...enNoDates.matchAll(SCORE_RE)].map((m) => `${m[1]}-${m[2]}`);
  const zhScores = new Set([...zhNoDates.matchAll(SCORE_RE)].map((m) => `${m[1]}-${m[2]}`));
  for (const score of [...new Set(enScores)]) {
    if (!zhScores.has(score)) {
      issues.push({
        code: `score-${score}`,
        severe: true,
        message: `原文比分「${score}」没有在译文中保留，比分必须原样保留。`,
      });
    }
  }

  // 去重（同一 code 只留一条）。
  const seen = new Set<string>();
  return issues.filter((issue) => {
    if (seen.has(issue.code)) return false;
    seen.add(issue.code);
    return true;
  });
}

/** 供单测/脚本清单使用：当前被当作专有名词检查的术语数量。 */
export function properEntityCount(): number {
  return FOOTBALL_GLOSSARY.filter(isProperEntity).length;
}
