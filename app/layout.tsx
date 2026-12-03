import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { TelegramMiniAppBridge } from "@/components/layout/TelegramMiniAppBridge";
import { TopNav } from "@/components/layout/TopNav";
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
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1d1d1d" },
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
            <TopNav />
            {/* overflow-x: clip 而不是 hidden：clip 不创建滚动容器，sticky 不受影响；
                首页头图用负外边距铺满 100vw，会多出「滚动条宽度/2」的溢出，这里裁掉避免横向滚动。 */}
            <div className="w-full overflow-x-clip">
              <main className="mx-auto w-full max-w-[1400px] px-0 pb-6 md:px-4 md:pb-10">
                {children}
              </main>
              {/* 全站唯一页脚：与 <main> 同宽居中；移动端给 fixed BottomNav 让出 58px。 */}
              <div className="pb-[58px] md:pb-0">
                <SiteFooter />
              </div>
            </div>
            <BottomNav />
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
