"use client";

import { RightRail } from "@/components/layout/b2/RightRail";
import { AccountSection } from "@/components/auth/AccountSection";

import Link from "next/link";
import { BrandMark } from "@/components/layout/BrandMark";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/components/layout/ThemeProvider";
import { BRAND } from "@/lib/brand";
import { FONT_KEY, FONT_STEPS } from "@/components/layout/FontScaleMenu";
import { useEffect, useId, useState } from "react";
// 设置页 B「控制台」皮肤（b2-settings- 前缀，只作用于本页；颜色全走 app/b-console.css 的 --b-* 令牌）
import "./b-settings.css";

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

  const zh = lang !== "en";
  const fontStep = FONT_STEPS.find((s) => String(s.fs) === String(fs));
  const fontLabel = fontStep ? (zh ? fontStep.zh : fontStep.en) : `${Math.round(fs * 100)}%`;

  return (
    <div className="mx-auto w-full px-gutter md:mt-4 b2-page b2-settings b2-rail-page">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 09</b>
            <i aria-hidden="true">·</i>
            <span>控制台</span>
            <i className="b2-settings-hide-sm" aria-hidden="true">
              ·
            </i>
            <span className="b2-settings-hide-sm">CONSOLE</span>
          </p>
          <h1>{t("settings")}</h1>
          <p className="b2-ph-sub">
            {zh
              ? "语言、主题、字号、账号与数据说明。所有偏好只存在本机，登录后关注会同步到云端。"
              : "Language, theme, text size, account and data notes. Preferences stay on this device; favourites sync when signed in."}
          </p>
        </div>

        <div className="b2-ph-kpis">
          <div className="b2-ph-kpi">
            <small>{t("language")}</small>
            <strong className="b2-settings-kpi-text">{lang === "zh" ? "中文" : "EN"}</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>{t("theme")}</small>
            <strong className="b2-settings-kpi-text">{theme === "dark" ? t("dark") : t("light")}</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>{zh ? "字号" : "Text size"}</small>
            <strong className="b2-settings-kpi-text">{fontLabel}</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>{zh ? "版本" : "Version"}</small>
            <strong>0.4.0</strong>
          </div>
        </div>
      </header>

      <div className="b2-settings-grid">
        <div className="b2-settings-col">
          {/* brand */}
          <section className="b2-settings-panel">
            <div className="b2-settings-brand">
              <BrandMark size={46} />
              <div className="b2-settings-brandtext">
                <div className="b2-settings-brandname">{BRAND.zh}</div>
                <div className="b2-settings-branden">{BRAND.en}</div>
                <div className="b2-settings-brandtag">
                  {BRAND.slogan} · {BRAND.tagline}
                </div>
              </div>
            </div>
          </section>

          <Section title="账号" src="AUTH">
            <AccountSection />
          </Section>

          <Section title={t("settings")} src="PREF">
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
        </div>

        <div className="b2-settings-col">
          <Section title="数据与免责" src="DATA">
            <div className="b2-settings-prose">
              <p>
                赛事数据（比分、阵容、技术统计、转会、排名）来自 FotMob 的公开接口与其页面内嵌数据。
                本项目是个人学习研究项目，与 FotMob、Onefootball GmbH 均无关联，也未获其授权。
              </p>
              <p>
                所有商标、队徽、联赛标识归各自权利人所有；文字与图片版权归原始内容提供方。
                本站在中国大陆网络环境下访问，不提供任何博彩、赔率交易或付费订阅服务。
              </p>
              <p>若权利人认为本站内容不当，可通过项目仓库提出，我们会移除相关数据展示。</p>
            </div>
          </Section>

          <Section title="技术信息" src="TECH">
            <KV k="前端" v="Next.js 16 · React 19 · Tailwind CSS 4" />
            <KV k="数据通道" v="/api/fm/* 服务端代理 + 分档缓存" />
            <KV k="缓存策略" v="比赛 20s · 赛程 30s · 联赛 5min · 球员 5min" />
            <KV k="界面语言" v="简体中文 / English" />
            <KV k="版本" v="0.4.0 (第三期)" />
          </Section>

          <Section title="反馈与联系" src="MAIL">
            <div id="feedback" className="b2-settings-feedback">
              <Link href="/faq" className="b2-settings-row b2-settings-row-link">
                <span data-zoom-inner className="b2-settings-rowbody">
                  <span className="b2-settings-rowlabel">帮助中心 / 常见问题</span>
                  <span className="b2-settings-rowhint">先看这里，多数问题已有答案</span>
                </span>
                <span aria-hidden className="b2-settings-arrow">
                  →
                </span>
              </Link>
              <a
                href="mailto:feedback@bwin369.fun?subject=%E4%B8%80%E4%B8%AA%E8%B6%B3%E7%90%83%E9%97%AE%E9%A2%98%E5%8F%8D%E9%A6%88"
                className="b2-settings-row b2-settings-row-link"
              >
                <span data-zoom-inner className="b2-settings-rowbody">
                  <span className="b2-settings-rowlabel">邮件反馈</span>
                  <span className="b2-settings-rowhint">feedback@bwin369.fun</span>
                </span>
                <span aria-hidden className="b2-settings-arrow">
                  →
                </span>
              </a>
              <p className="b2-settings-note">
                反馈时请附上页面地址与截图，数据类问题注明比赛或球员 ID，处理会快很多。
              </p>
            </div>
          </Section>

          <div className="b2-settings-back">
            <Link href="/" className="fm-hit b2-settings-backlink">
              ← 返回今日赛程
            </Link>
          </div>
        </div>
      </div>

      <RightRail
        title="相关入口"
        code="REL"
        src="EDGE · 导览"
        items={[
          { label: "收藏台", href: "/favourites" },
          { label: "全部联赛", href: "/all-leagues" },
          { label: "设计规范", href: "/design-spec" },
          { label: "常见问题", href: "/faq" },
        ]}
        more={[{ href: "/", label: "今日赛程" }]}
      />
    </div>
  );
}

function Section({
  title,
  src,
  children,
}: {
  title: string;
  src: string;
  children: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="b2-settings-panel">
      <div className="b2-settings-ph">
        <span className="b2-settings-src">{src}</span>
        <h2 id={headingId}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="b2-settings-row">
      <span className="b2-settings-rowkey">{label}</span>
      {children}
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="b2-settings-kv">
      <span className="b2-settings-kvkey">{k}</span>
      <span className="b2-settings-kvval">{v}</span>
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
  // 组高 44（行高 48 内一档）；按钮视觉 34 高、单字选项 min-w-11 撑到 44 宽。
  // 选中态交给 aria-pressed（CSS 里 [aria-pressed="true"]），不再用内联色值。
  return (
    <div role="group" aria-label={label} className="b2-settings-seg">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className="b2-settings-segbtn"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
