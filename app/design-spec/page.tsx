import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "设计规范 · 看台",
  description: "看台（THE STAND）的设计令牌：字体族、语义字号（h1/h2/h3/body/small）、颜色体系（含深色）、全局悬停与动效规范。",
  robots: { index: true, follow: true },
};

const FONTS: Array<[string, string, string]> = [
  ["--font-sans", "Inter, \"PingFang SC\", \"HarmonyOS Sans SC\", \"Noto Sans SC\", \"Source Han Sans SC\", \"Microsoft YaHei\", \"Hiragino Sans GB\", system-ui, -apple-system, \"Segoe UI\", Roboto, Arial, sans-serif", "全站正文与标题：拉丁/数字用 Inter，中文按平台依次回退苹方→HarmonyOS→思源黑→微软雅黑→系统黑体"],
  ["--font-num", "Inter, \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei\", system-ui, sans-serif", "比分、评分、统计等数字（配合 .num 的 tabular-nums，等宽不跳动）"],
];

const FONT_TIERS: Array<[string, string, string, string]> = [
  ["--fs-10", "10px", "角标：红牌、未读点、极小标记（只用于信息有冗余的徽标/角标；承载唯一信息的文字最小 12px）", ".fs-10"],
  ["--fs-12 / --fs-small", "12px", "次要说明：表头、分组标、日期、来源、注释", ".fs-12 / .t-label / .t-meta"],
  ["--fs-13 / --fs-more", "13px", "辅助说明与「查看全部」类跳转（字重 500）", ".fs-13 / .t-more / .link-more"],
  ["--fs-14 / --fs-body / --fs-tab", "14px（正文行高 1.6）", "正文：列表、按钮、表格数据；二级标签 14/500，选中 600", ".fs-14 / .t-body / .t-tab"],
  ["--fs-15 / --fs-nav", "15px", "顶部主导航（字重 600，必须强于二级标签）", ".fs-15 / .t-nav"],
  ["--fs-16 / --fs-h3", "16px", "卡片标题、队名、球员名、新闻标题、比分胶囊", ".fs-16 / .t-h3 / .t-title / .score-pill"],
  ["--fs-20 / --fs-h2", "20px", "区块标题（字重 600）、评分大数字、hero 数字", ".fs-20 / .t-h2 / .t-display"],
  ["--fs-24 / --fs-h1", "24px", "页面大标题（字重 700）", ".fs-24 / .t-h1"],
];

const COLORS: Array<[string, string, string, string]> = [
  ["--fm-page", "#F5F7FA", "#0F131A", "页面底色（冷雾钛白 / 夜场深蓝灰）"],
  ["--fm-card", "#FFFFFF", "#171D26", "卡片、表格底色"],
  ["--fm-surface-2", "#F3F5F9", "#1B222D", "次级底（分组头、浅色块）"],
  ["--fm-line", "#E4E9F0", "#263040", "发丝线（1px 分隔线、边框）"],
  ["--fm-ink", "#1A1F2C", "#F0F4F8", "主文字（冷深炭灰 / 冷白）"],
  ["--fm-ink-2", "#2F3644", "#D3DAE5", "次级文字"],
  ["--fm-ink-3", "#565F71", "#AAB5C5", "弱文字（meta、说明）"],
  ["--fm-ink-4", "#667183", "#93A1B5", "最弱文字（占位、脚注）"],
  ["--blue（主按钮）", "#3470D0", "#5F92E8", "主强调：按钮、选中态、重点标签（白字对比 4.80:1）"],
  ["--blue-hover", "#2F66C8", "#8FB3F2", "主强调悬停/按下"],
  ["--link（文字链接）", "#2F66C8", "#93B7F5", "文字链接（深色底对比 9.2:1，≥4.5）"],
  ["--blue-tint", "#EAF1FB（边 #CFE0F7）", "rgba(95,146,232,.16)（边 .36）", "浅蓝胶囊底（转播频道等）"],
  ["--fm-red / --garnet", "#C8365F", "#E0708F", "统一红色：品牌红 = LIVE = 负 = 低评分（唯一红色色相）"],
  ["--garnet-hover / --fm-red-text", "#B3294F（纸底 5.85:1）", "#F0A0B6 / #EC8BA6", "红色悬停与红色文字（保证对比度）"],
  ["--garnet-tint", "#FBEAEF（边 #F2CAD6）", "rgba(224,112,143,.16)", "浅红胶囊底（转会位置标签等）"],
  ["--gold", "#F2C230", "#F2C230", "金色点缀：关注星标、榜单第一"],
  ["--fm-win / --fm-draw / --fm-loss", "#0F7A52 / #6F6A5F / #C8365F", "#3FBE8D / #A29D92 / #E0708F", "胜 / 平 / 负（绿 / 灰 / 统一红）"],
  ["--fm-rate-8/-7/-6/-5", "#0B6A46 / #12855A / #7C766A / #C8365F", "#3FBE8D / #8FD2B7 / #8F8A80 / #E0708F", "评分色阶（≥8 / ≥7 / ≥6 / <6）"],
  ["--fm-var", "#8E44AD（白卡 5.87:1）", "#C39BD3（深卡 7.22:1）", "VAR 紫：VAR 复核横幅与标记"],
  ["--fm-focus", "#3470D0（= --blue）", "#5F92E8（= --blue）", "键盘焦点环：2px 实线 + 2px 偏移（白卡 4.80:1 / 深卡 5.45:1，≥3:1）"],
  ["--fm-on-accent / --on-blue", "#FFFFFF（蓝底 4.80:1）", "#0F1526（蓝底 5.85:1）", "主按钮、选中胶囊等蓝底上的文字"],
  ["--fm-on-solid", "#FFFFFF", "#0E1512", "LIVE、胜/平/负、评分块等实色语义底上的文字"],
];

const HOVER: string[] = [
  "适用范围：桌面端 @media (hover: hover) and (pointer: fine)；触屏不触发。",
  "实现基础：只用独立的 scale 属性（不写 transform: scale），避免覆盖 translate 定位（阵容球员/日期条箭头两个 bug 的根因）。",
  "大元素（整行列表/卡片）：scale 1.03；全宽列表行改为「外层高亮+阴影，内容内层 data-zoom-inner 缩放 3%」，否则放大被卡片 overflow-clip 裁掉看不见。",
  "小元素（按钮、二级标签页、筛选胶囊、顶部导航项、头像、队徽、星标）：scale 1.05（标签页用 data-tab，筛选用 data-chip，导航用 data-nav）。",
  "阴影：box-shadow: 0 6px 16px -8px rgba(15,23,42,.18)；过渡：scale/box-shadow/颜色均 .24s 或 .18s，缓动 --ease-out。",
  "段落/标题内的行内链接：不缩放，只加下划线；表格行内链接不缩放，整行缩放交给 tr[data-srow]（scale 1.02 + 底色高亮 + 阴影）。",
  "关闭条件：@media (prefers-reduced-motion: reduce) 时全部取消缩放、阴影与过渡。",
  "实现位置：app/globals.css 的悬停区块；页面只需给新组件加 data-tab / data-chip / data-nav / .hv-row 语义钩子。",
];

const MOTION: string[] = [
  "进视口渐显：[data-reveal]（IntersectionObserver）→ opacity 0→1 + translateY(10px→0)，480ms + --ease-out；列表按 --i × 60ms 错峰。",
  "数字滚动：CountUp / CountNum（rAF，900ms easeOutCubic），SSR 先输出终值，避免闪烁。",
  "比分变化：.fm-score-flip（320ms）；直播闪烁：.fm-flash（900ms，统一红）。",
  "时长令牌：--dur-1..5 = 120 / 180 / 240 / 320 / 480ms；缓动：--ease-out、--ease-in-out、--spring = cubic-bezier(.34,1.56,.64,1)。",
  "原则：只动 transform / opacity，不改盒模型；服务反馈与层级，不做无意义装饰。",
];

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full border-collapse fs-12">
        <thead>
          <tr style={{ color: "var(--fm-ink-3)" }}>
            {head.map((h) => (
              <th key={h} className="border-b py-2 pr-3 text-left font-medium" style={{ borderColor: "var(--fm-line)" }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td
                  key={j}
                  className={`border-b py-2 pr-3 ${j === 0 ? "font-mono" : ""}`}
                  style={{ borderColor: "var(--fm-line-soft)", color: j === 0 ? "var(--fm-ink)" : "var(--fm-ink-3)" }}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DesignSpecPage() {
  return (
    <div className="mx-auto w-full max-w-[900px] px-gutter py-8 fs-14" style={{ color: "var(--fm-ink)" }}>
      <h1 className="fs-20 font-semibold tracking-[-0.02em]">看台 · 设计规范</h1>
      <p className="mt-2 fs-12" style={{ color: "var(--fm-ink-3)" }}>
        纯文本规范页，供人工与 AI 设计评审读取。所有取值定义在 <code>app/globals.css</code>，组件只引用变量，不写死数值。
      </p>

      <h2 className="mt-7 fs-16 font-semibold">1. 字体族（仅两套）</h2>
      <Table head={["令牌", "取值", "用途"]} rows={FONTS} />
      <p className="mt-2 fs-12" style={{ color: "var(--fm-ink-3)" }}>
        html / body 统一使用 --font-sans；全站没有页面级 font-family 覆盖（仅本页代码表用 font-mono 展示令牌名）。
      </p>

      <h2 className="mt-7 fs-16 font-semibold">2. 字号：8 档</h2>
      <Table head={["令牌", "大小", "用途", "类名"]} rows={FONT_TIERS} />
      <p className="mt-2 fs-12" style={{ color: "var(--fm-ink-3)" }}>
        字号写成 calc(Npx × var(--fm-fs, 1))，跟随「外观 → 字号」五档设置整体缩放；行高成对定义。仓库内已无写死的 text-[14px] 形式字号，也不存在 17/18/19 档。
      </p>

      <h2 className="mt-7 fs-16 font-semibold">3. 颜色（浅色 / 深色）</h2>
      <Table head={["令牌", "浅色", "深色", "用途"]} rows={COLORS} />
      <p className="mt-2 fs-12" style={{ color: "var(--fm-ink-3)" }}>
        红色只保留一个色相（酒红 #C8365F / 深色 #E0708F），品牌红、LIVE、负、低评分全部引用它；深色模式 --link 对比 9.2:1；主按钮浅色为白字 4.80:1、深色为深字（--on-blue #0F1526）5.85:1，均 ≥ 4.5:1。
      </p>
      <p className="mt-2 fs-12" style={{ color: "var(--fm-ink-3)" }}>
        系统开启「增强对比度」（prefers-contrast: more）时，ink-3 / ink-4 / 发丝线自动加深一档，品牌色与语义色不变；开启「降低透明度」（prefers-reduced-transparency: reduce）时，毛玻璃顶栏与粘顶条改为实色卡片底、去掉模糊。
      </p>

      <h2 className="mt-7 fs-16 font-semibold">4. 悬停放大（全局生效）</h2>
      <ul className="mt-2 space-y-2 fs-12" style={{ color: "var(--fm-ink-2)" }}>
        {HOVER.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span style={{ color: "var(--fm-ink-4)" }}>{String(i + 1).padStart(2, "0")}</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>

      <h2 className="mt-7 fs-16 font-semibold">5. 动效</h2>
      <ul className="mt-2 space-y-2 fs-12" style={{ color: "var(--fm-ink-2)" }}>
        {MOTION.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span style={{ color: "var(--fm-ink-4)" }}>{String(i + 1).padStart(2, "0")}</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
