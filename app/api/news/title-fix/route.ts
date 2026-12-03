import { NextResponse } from "next/server";

import { restoreMissingVs } from "@/lib/article";

/**
 * 列表标题修复：POST /api/news/title-fix
 *
 * `/api/fm/worldnews?lang=zh` 的标题是 `news_zh` 里的逐条机翻，模型偶尔会
 * 把 “A vs. B” 里的 vs 吞掉（剩下「布鲁日利物浦」这种粘连）。这里在服务端
 * 用队名词典把分隔词补回来，返回 `{ titles: { [id]: 修好的标题 } }`，
 * 只有真正改动过的条目才出现在结果里。
 *
 * 只做本地字符串计算，不抓外站、不写库，所以可以公开给前端调用；
 * 队名词典（含 generated json）只在服务端加载，不会进浏览器包体。
 */

const MAX_ITEMS = 60;
const MAX_ID_CHARS = 120;
const MAX_TITLE_CHARS = 300;
const MAX_URL_CHARS = 2_000;
const MAX_BODY_CHARS = 32 * 1024;

interface RepairItem {
  id: string;
  title: string;
  url: string;
}

function parseItems(value: unknown): RepairItem[] {
  if (!Array.isArray(value)) return [];

  const items: RepairItem[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue;
    const record = raw as Record<string, unknown>;
    const id =
      typeof record.id === "string" ? record.id.trim().slice(0, MAX_ID_CHARS) : "";
    const title =
      typeof record.title === "string"
        ? record.title.trim().slice(0, MAX_TITLE_CHARS)
        : "";
    const url =
      typeof record.url === "string" ? record.url.trim().slice(0, MAX_URL_CHARS) : "";
    if (!id || !title) continue;
    items.push({ id, title, url });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

export async function POST(request: Request) {
  let text: string;
  try {
    text = await request.text();
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (text.length > MAX_BODY_CHARS) {
    return NextResponse.json({ error: "payload too large" }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const items = parseItems(
    typeof payload === "object" && payload !== null
      ? (payload as { items?: unknown }).items
      : undefined,
  );

  const titles: Record<string, string> = {};
  for (const item of items) {
    const fixed = restoreMissingVs(item.title, item.url);
    if (fixed !== item.title) titles[item.id] = fixed;
  }

  return NextResponse.json(
    { titles },
    { headers: { "cache-control": "no-store" } },
  );
}
