"use client";

import { HighlightPlayer } from "@/components/match/HighlightPlayer";
import { useI18n } from "@/lib/i18n";
import { isMatchedHighlight, type HighlightResult } from "@/lib/highlights";

/**
 * 「比赛集锦」卡片（客户端薄壳）。
 *
 * 数据由服务端 `HighlightSection` 抓取匹配后传入（纯序列化对象，无函数）。
 * · `!isMatchedHighlight(data)` 或缺少可用的 `pageUrl` → 整块不渲染（不留空标题、不占空白）；
 * · 卡片主体是同目录的 `HighlightPlayer`：默认只渲染 16:9 封面 + 播放按钮，
 *   点击后才请求 `/api/highlights/stream` 并在原地换成 `<video>`，失败则原位降级；
 * · 来源标注放在卡片下方、右对齐，12px（fs-12）弱化字，不抢视觉。
 *
 * 视觉：冷雾钛白 + 巴萨蓝/石榴红点缀，颜色全部走 var(--fm-*) / var(--blue)，
 * 浅色/深色由主题令牌自动切换。
 */

const TEXT = {
  zh: { source: "来源：Hoofoot" },
  en: { source: "Source: Hoofoot" },
} as const;

/** 只接受 http(s) 绝对地址，避免脏数据变成 javascript: 外链。 */
function httpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  return /^https?:\/\//i.test(raw) ? raw : null;
}

export function HighlightCard({
  data,
  streamEnabled,
}: {
  data: HighlightResult | null;
  /** 服务端按运行时环境判定是否配置了 HLS 代理，未配置时播放器直接降级。 */
  streamEnabled?: boolean;
}) {
  const { lang } = useI18n();
  const t = TEXT[lang];

  if (!isMatchedHighlight(data)) return null;

  /* 站内播放依赖 hoofoot 详情页地址；没有合法 pageUrl 的旧结果不渲染，避免空模块。 */
  const pageUrl = httpUrl(data.pageUrl);
  if (!pageUrl) return null;

  const thumbnailUrl = httpUrl(data.thumbnailUrl);

  return (
    <section
      className="border-t px-3 py-3"
      style={{ borderColor: "var(--fm-line)" }}
      data-p8="match-highlight"
    >
      <div className="mx-auto w-full max-w-[760px]">
        <HighlightPlayer
          key={pageUrl}
          pageUrl={pageUrl}
          thumbnailUrl={thumbnailUrl}
          title={data.title ?? null}
          streamEnabled={streamEnabled}
          sourceLabel={t.source}
        />
      </div>
    </section>
  );
}
