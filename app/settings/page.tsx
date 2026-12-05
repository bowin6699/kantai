"use client";

import { AccountSection } from "@/components/auth/AccountSection";

import Link from "next/link";
import { BrandMark } from "@/components/layout/BrandMark";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/components/layout/ThemeProvider";
import { BRAND } from "@/lib/brand";
import { FONT_KEY, FONT_STEPS } from "@/components/layout/FontScaleMenu";
import { useEffect, useId, useState } from "react";

export default function SettingsPage() {
  const { lang, setLang, t } = useI18n();
  const { theme, setTheme } = useTheme();
  const [fs, setFs] = useState(1);
  useEffect(() => {
    // 延后一帧再 setState（react-hooks/set-state-in-effect 不允许 effect 体里同步 setState）
    void (async () => {
      await Promise.resolve();
      try {
        const raw = Number(localStorage.getItem(FONT_KEY));
        if (FONT_STEPS.some((s) => s.fs === raw)) setFs(raw);
      } catch {
        /* ignore */
      }
    })();
  }, []);
  const setFontScale = (v0: string) => {
    const v = Number(v0);
    setFs(v);
    document.documentElement.style.setProperty("--fm-fs", String(v));
    try {
      localStorage.setItem(FONT_KEY, String(v));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="mx-auto w-full px-gutter md:mt-4 md:max-w-[640px]">
      <div className="fm-glass overflow-clip">
        {/* 页面标题只给读屏：视觉上首块是品牌介绍，每页仍需一个 h1 */}
        <h1 className="sr-only">{t("settings")}</h1>
        {/* brand */}
        <div className="flex items-center gap-3 px-5 py-5">
          <BrandMark size={46} />
          <div className="min-w-0">
            <div className="fs-16 font-semibold">{BRAND.zh}</div>
            <div className="fs-14 font-semibold uppercase tracking-wider" style={{ color: "var(--fm-ink-4)" }}>
              {BRAND.en}
            </div>
            <div className="mt-1 fs-14" style={{ color: "var(--fm-ink-3)" }}>
              {BRAND.slogan} · {BRAND.tagline}
            </div>
          </div>
        </div>

        <Section title="账号">
          <AccountSection />
        </Section>

        <Section title={t("settings")}>
          <Row label={t("language")}>
            <Segmented
              label={t("language")}
              value={lang}
              options={[
                { v: "zh", label: "中文" },
                { v: "en", label: "English" },
              ]}
              onChange={(v) => setLang(v as "zh" | "en")}
            />
          </Row>
          <Row label={t("theme")}>
            <Segmented
              label={t("theme")}
              value={theme}
              options={[
                { v: "light", label: t("light") },
                { v: "dark", label: t("dark") },
              ]}
              onChange={(v) => setTheme(v as "light" | "dark")}
            />
          </Row>
          <Row label={lang === "zh" ? "字号" : "Text size"}>
            <Segmented
              label={lang === "zh" ? "字号" : "Text size"}
              value={String(fs)}
              options={FONT_STEPS.map((s) => ({
                v: String(s.fs),
                label: `${lang === "zh" ? s.zh : s.en}`,
              }))}
              onChange={setFontScale}
            />
          </Row>
        </Section>

        <Section title="数据与免责">
          <div className="space-y-3 px-5 pb-4 pt-1 fs-14" style={{ color: "var(--fm-ink-3)" }}>
            <p>
              赛事数据（比分、阵容、技术统计、转会、排名）来自 FotMob 的公开接口与其页面内嵌数据。
              本项目是个人学习研究项目，与 FotMob、Onefootball GmbH 均无关联，也未获其授权。
            </p>
            <p>
              所有商标、队徽、联赛标识归各自权利人所有；文字与图片版权归原始内容提供方。
              本站在中国大陆网络环境下访问，不提供任何博彩、赔率交易或付费订阅服务。
            </p>
            <p>
              若权利人认为本站内容不当，可通过项目仓库提出，我们会移除相关数据展示。
            </p>
          </div>
        </Section>

        <Section title="技术信息">
          <KV k="前端" v="Next.js 16 · React 19 · Tailwind CSS 4" />
          <KV k="数据通道" v="/api/fm/* 服务端代理 + 分档缓存" />
          <KV k="缓存策略" v="比赛 20s · 赛程 30s · 联赛 5min · 球员 5min" />
          <KV k="界面语言" v="简体中文 / English" />
          <KV k="版本" v="0.4.0 (第三期)" />
        </Section>

        <Section title="反馈与联系">
          <div id="feedback" className="space-y-1 px-3 pb-3 pt-1">
            <Link
              href="/faq"
              className="hv-line flex min-h-row items-center justify-between rounded-sm px-2 py-2"
            >
              <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
                  帮助中心 / 常见问题
                </span>
                <span className="fs-14" style={{ color: "var(--fm-ink-3)" }}>
                  先看这里，多数问题已有答案
                </span>
              </span>
              <span aria-hidden className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
                →
              </span>
            </Link>
            <a
              href="mailto:feedback@bwin369.fun?subject=%E4%B8%80%E4%B8%AA%E8%B6%B3%E7%90%83%E9%97%AE%E9%A2%98%E5%8F%8D%E9%A6%88"
              className="hv-line flex min-h-row items-center justify-between rounded-sm px-2 py-2"
            >
              <span data-zoom-inner className="flex min-w-0 flex-1 items-center gap-2">
                <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
                  邮件反馈
                </span>
                <span className="fs-14" style={{ color: "var(--fm-ink-3)" }}>
                  feedback@bwin369.fun
                </span>
              </span>
              <span aria-hidden className="fs-14" style={{ color: "var(--fm-ink-4)" }}>
                →
              </span>
            </a>
            <p className="px-2 pt-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
              反馈时请附上页面地址与截图，数据类问题注明比赛或球员 ID，处理会快很多。
            </p>
          </div>
        </Section>

        <div className="border-t px-5 py-4" style={{ borderColor: "var(--fm-line)" }}>
          <Link
            href="/"
            className="fm-hit inline-flex items-center fs-14 font-semibold"
            style={{ color: "var(--link)" }}
          >
            ← 返回今日赛程
          </Link>
        </div>
      </div>

      <div className="px-4 py-5 text-center">
        <p className="fs-14" style={{ color: "var(--fm-ink-3)" }}>
          {BRAND.zh} {BRAND.en} · 全球足球数据聚合
        </p>
        <p className="mt-2 fs-12" style={{ color: "var(--fm-ink-4)" }}>
          数据来自公开赛事接口，版权归原赛事与媒体所有
        </p>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="border-t" style={{ borderColor: "var(--fm-line)" }}>
      <h2
        id={headingId}
        className="px-5 pb-1 pt-3 fs-14 font-semibold uppercase"
        style={{ color: "var(--fm-ink-4)" }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-row items-center justify-between gap-3 px-5 py-1">
      <span className="fs-14" style={{ color: "var(--fm-ink-2)" }}>
        {label}
      </span>
      {children}
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-2">
      <span className="shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
        {k}
      </span>
      <span className="text-right fs-14 font-medium" style={{ color: "var(--fm-ink-2)" }}>
        {v}
      </span>
    </div>
  );
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { v: string; label: string }[];
  onChange: (v: string) => void;
}) {
  // 组高 36（= --control-h）；按钮视觉 28 高，fm-hit-y 把纵向命中区补到 44（行高 min-h-row 也是 44，不会压到相邻行）。
  // 单字选项（小/大）用 min-w-11 撑到 44 宽，因为相邻按钮紧贴，横向不能靠伪元素外扩。
  return (
    <div role="group" aria-label={label} className="flex rounded-full p-1" style={{ background: "var(--fm-hover)" }}>
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className="fm-hit-y inline-flex h-7 min-w-11 items-center justify-center rounded-full px-3 fs-14 font-semibold transition-colors"
          style={{
            background: value === o.v ? "var(--color-brand)" : "transparent",
            color: value === o.v ? "var(--fm-on-accent)" : "var(--fm-ink-3)",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
