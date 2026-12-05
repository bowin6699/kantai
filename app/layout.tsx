import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
// 方向 B「控制台」皮肤层（P1 切片）：只做追加覆盖，删除本行即可回滚。
import "./b-console.css";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { TelegramMiniAppBridge } from "@/components/layout/TelegramMiniAppBridge";
import { B2ChannelRail } from "@/components/layout/b2/B2ChannelRail";
import { B2StatusBar } from "@/components/layout/b2/B2StatusBar";
import { BottomNav } from "@/components/layout/BottomNav";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { MotionRoot } from "@/components/layout/MotionRoot";
import { RouteScrollTop } from "@/components/layout/RouteScrollTop";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: {
    default: `${BRAND.zh} ${BRAND.en} — 实时比分、赛程与数据`,
    template: `%s · ${BRAND.zh}`,
  },
  description: BRAND.description,
  applicationName: `${BRAND.zh} ${BRAND.en}`,
  keywords: ["足球", "比分", "实时比分", "赛程", "积分榜", "转会", "看台", "THE STAND"],
  icons: {
    // ?v=3：重新生成深红毛体「看台」图标后，强制刷新老用户的 favicon/PWA 缓存
    icon: [
      { url: "/favicon.ico?v=3", sizes: "any" },
      { url: "/icon-192.png?v=3", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png?v=3", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=3", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico?v=3"],
  },
  openGraph: {
    type: "website",
    siteName: `${BRAND.zh} ${BRAND.en}`,
    title: `${BRAND.zh} ${BRAND.en}`,
    description: BRAND.description,
    locale: "zh_CN",
    images: [{ url: "/images/hero-stadium-v2.webp", width: 1920, height: 815, alt: BRAND.slogan }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.zh} ${BRAND.en}`,
    description: BRAND.description,
    images: ["/images/hero-stadium-v2.webp"],
  },
  appleWebApp: {
    capable: true,
    title: BRAND.zh,
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    // 与毛玻璃顶栏下的页底色一致（--fm-page 浅 / 暗），地址栏与页面连成一片
    { media: "(prefers-color-scheme: light)", color: "#f5f7fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0f131a" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {/* Telegram Mini App SDK：afterInteractive 异步加载，普通浏览器不阻塞首屏、
            不改变任何行为；桥接组件内部严格判定环境，非 TG 环境 no-op。 */}
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
        <TelegramMiniAppBridge />
        <MotionRoot />
        <RouteScrollTop />
        {/* 首屏前套用字号档位（localStorage）：
            放在 body 开头而不是 head，避免 React 水合时把它当成外来节点删掉。 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var z=localStorage.getItem("of:font-scale");if(z&&!isNaN(+z)){document.documentElement.style.setProperty("--fm-fs",z);}}catch(e){}
/* 标记「JS 可用」：滚动渐显的初始隐藏态只在这个类存在时生效，
   脚本被禁用/执行失败时内容仍然可见（不能被动画吃掉内容）。 */
document.documentElement.classList.add("js");})();`,
          }}
        />
        <ThemeProvider>
          <I18nProvider>
            {/* 键盘用户的第一个 Tab：跳过顶栏直达正文。平时移出视口，聚焦时滑入。 */}
            <a
              href="#main"
              data-no-hover=""
              className="fixed left-3 top-3 z-50 -translate-y-24 rounded-md bg-card px-4 py-3 fs-14 font-semibold text-ink shadow-elev-3 focus:translate-y-0"
            >
              跳到主要内容
            </a>
            <B2ChannelRail />
            <div className="b-console">
            <B2StatusBar />
            {/* overflow-x: clip 而不是 hidden：clip 不创建滚动容器，sticky 不受影响；
                首页头图用负外边距铺满 100vw，会多出「滚动条宽度/2」的溢出，这里裁掉避免横向滚动。 */}
            <div className="w-full overflow-x-clip">
              {/* 左右留白交给各页的 fm-page（16/20/24），main 本身不再加 padding */}
              <main id="main" className="mx-auto w-full max-w-[1400px] scroll-mt-14 pb-6 md:pb-10">
                {children}
              </main>
              {/* 全站唯一页脚：与 <main> 同宽居中；移动端给 fixed BottomNav 让出
                  栏高 56px（h-14）+ 底部安全区（与 BottomNav 的 paddingBottom 一致）。 */}
              <div className="pb-[calc(var(--spacing)*14_+_max(env(safe-area-inset-bottom),var(--tg-safe-bottom,0px)))] md:pb-0">
                <SiteFooter />
              </div>
            </div>
            <BottomNav />
            </div>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
