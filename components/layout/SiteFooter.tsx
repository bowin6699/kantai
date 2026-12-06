"use client";

import { useI18n } from "@/lib/i18n";

/**
 * 全局页脚（Round 32）：由 `app/layout.tsx` 统一挂载，所有页面共用同一个
 * 「看台 THE STAND」品牌脚注，页面内不再各自写 footer。
 *
 * 客户端组件：随语言切换即时更新（服务端不读 cookie，避免全站退化为动态渲染）。
 */
export function SiteFooter() {
  const { lang } = useI18n();
  const en = lang === "en";

  return (
    <footer className="mx-auto w-full max-w-[1400px] px-gutter">
      <div className="mt-8 border-t border-line py-6 text-center">
        <p className="fs-13 font-semibold text-ink-2">
          {en ? "THE STAND · Global football data" : "看台 THE STAND · 全球足球数据聚合"}
        </p>
        <p className="mt-1 fs-12 text-ink-3">
          {en
            ? "Data from public match feeds; rights belong to competition organisers and media."
            : "数据来自公开赛事接口，版权归赛事组织者与媒体所有。"}
        </p>
      </div>
    </footer>
  );
}

export default SiteFooter;
