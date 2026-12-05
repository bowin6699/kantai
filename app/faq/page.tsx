import type { Metadata } from "next";
import Link from "next/link";
import { FaqAccordion, type FaqGroup } from "@/components/faq/FaqAccordion";

export const metadata: Metadata = {
  title: "帮助中心 — 常见问题",
  description: "关于数据来源、收藏、搜索、广告与统计指标的常见问题解答。",
};

/**
 * 帮助中心内容。结构对齐 fotmob.com/faq 的分组方式（使用技巧 / 广告 / 联赛 /
 * 统计指标 / 联系我们），文案按本站实际情况中文改写。
 */
const GROUPS: FaqGroup[] = [
  {
    title: "使用技巧",
    items: [
      {
        q: "怎么把关注的联赛放到最上面？",
        a: "进入「全部联赛」，把鼠标移到目标联赛所在行，点右侧的置顶按钮。置顶顺序会保存在本机，下次打开仍然生效。",
      },
      {
        q: "怎么隐藏不看的联赛？",
        a: "在「全部联赛」页面点行尾的隐藏按钮，该联赛就不再出现在首页赛程里。想恢复时到「设置 → 已隐藏的联赛」里取消即可。",
      },
      {
        q: "怎么收藏球队或球员？",
        a: "在球队页或球员页点右上角的星标。收藏的内容会出现在「关注」页，数据同样只存在本机，不会上传。",
      },
      {
        q: "搜索支持哪些写法？",
        a: "顶栏搜索框可以输入球队名、球员名或联赛名，中英文都认。输入后回车进入搜索结果页，可按「球队 / 球员 / 联赛」切换分类。",
      },
      {
        q: "能把赛程同步到日历吗？",
        a: "可以。在联赛页点「赛程」右上角的日历图标，会下载一个 .ics 文件，导入手机或电脑日历后开赛前会自动提醒。",
      },
    ],
  },
  {
    title: "数据与准确性",
    items: [
      {
        q: "数据从哪里来？",
        a: "比赛、球员与联赛数据来自公开的足球数据服务商，通过我方服务端代理获取。比分与事件通常有几十秒延迟，不是实时转播。",
      },
      {
        q: "为什么有些联赛没有覆盖？",
        a: "覆盖范围取决于上游数据商。顶级联赛与洲际赛事最全，低级别联赛和部分地区的杯赛可能缺失。没有覆盖的联赛不会出现在列表里，而不是显示空页面。",
      },
      {
        q: "数据更新频率是多少？",
        a: "正在进行的比赛约 30 秒刷新一次；赛后统计在终场后几分钟内补齐。历史数据按小时级缓存，不会频繁变动。",
      },
      {
        q: "发现数据错了怎么办？",
        a: "球员评分、xG 这类派生指标由上游计算，我方原样展示。如果是显而易见的映射错误（比如球员名显示成英文原文），欢迎通过「联系我们」反馈。",
      },
    ],
  },
  {
    title: "统计指标说明",
    items: [
      {
        q: "什么是 xG（预期进球）？",
        a: "xG 用来衡量一次射门转化为进球的概率，取值 0–1。它是根据射门位置、角度、身体部位、助攻方式等历史数据估算出来的，一场比赛所有射门 xG 相加，可以看出一支球队创造了多少「应得的进球」。",
      },
      {
        q: "xGOT 和 xG 有什么区别？",
        a: "xGOT（射正后的预期进球）在 xG 基础上再考虑射门是否射正、以及射向球门的具体位置。它更接近「这脚射门实际有多难扑」，因此能区分「射偏的高 xG」和「被神扑的高 xG」。",
      },
      {
        q: "球员评分是怎么算的？",
        a: "评分综合了进球、助攻、关键传球、对抗成功率、丢失球权等事件，并按位置做归一化。6.5 左右为及格，7.5 以上为表现出色，8.5 以上属于全场最佳级别。",
      },
      {
        q: "「身价」和「球队身价」是什么口径？",
        a: "球员身价取市场上公开的估值记录，按半年度节奏更新，因此走势图上的点并不等距。球队身价是阵中球员估值之和，仅作横向参考，不是转会报价。",
      },
    ],
  },
  {
    title: "广告与订阅",
    items: [
      {
        q: "页面上为什么有广告位？",
        a: "站点靠广告维持数据与带宽成本。广告位固定在内容区块之间，不会遮挡正文，也不会弹出全屏浮层。",
      },
      {
        q: "我已经付费去广告，为什么还看到广告？",
        a: "去广告只对登录同一账号的设备生效。如果在多台设备上使用，请确认每台都已登录；浏览器无痕模式下不保留登录状态，会重新出现广告。",
      },
      {
        q: "看到不合适的广告怎么办？",
        a: "广告由第三方联盟投放。请记录出现时间与广告主名称，通过「联系我们」反馈，我们会加入屏蔽名单。",
      },
    ],
  },
  {
    title: "隐私与本机数据",
    items: [
      {
        q: "我的收藏和设置存在哪里？",
        a: "全部存在浏览器的 localStorage 里，不上传服务器。换浏览器或清理缓存后会丢失，换设备也不会同步。",
      },
      {
        q: "怎么删除我的数据？",
        a: "进入「设置」点「清空本机数据」，会删除收藏、已隐藏联赛、语言与主题偏好。也可以直接在浏览器设置里清除本站的站点数据。",
      },
      {
        q: "你们会追踪我的浏览行为吗？",
        a: "站点自身不埋点、不做用户画像。唯一的第三方是广告联盟，其行为受各自的隐私政策约束。",
      },
    ],
  },
];

export default function FaqPage() {
  return (
    <div className="mx-auto w-full max-w-[820px] px-gutter py-5">
      <h1 className="fs-20 font-semibold" style={{ color: "var(--fm-ink)" }}>
        你好，需要什么帮助？
      </h1>
      <p className="mt-1 fs-14" style={{ color: "var(--fm-ink-3)" }}>
        下面是使用本站时最常见的问题。找不到答案可以直接{" "}
        <Link
          href="/settings#feedback"
          className="font-semibold underline-offset-2 hover:underline"
          style={{ color: "var(--link)" }}
        >
          联系我们
        </Link>
        。
      </p>

      <div className="mt-4">
        <FaqAccordion groups={GROUPS} />
      </div>

      <div
        className="mt-4 rounded-md border px-4 py-3"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <p className="fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
          还有别的问题？
        </p>
        <p className="t-body mt-1" style={{ color: "var(--fm-ink-2)" }}>
          有这里没覆盖的疑问、功能建议或数据问题，欢迎通过设置页的联系方式反馈。我们通常会在两个工作日内回复。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href="/settings"
            className="fm-hit inline-flex h-control items-center rounded-sm px-3 fs-14 font-semibold"
            style={{ background: "var(--color-brand)", color: "var(--fm-on-accent)" }}
          >
            前往设置
          </Link>
          <Link
            href="/lineup-builder"
            className="fm-hit inline-flex h-control items-center rounded-sm border px-3 fs-14 font-semibold"
            style={{
              background: "var(--fm-hover)",
              borderColor: "var(--fm-line)",
              color: "var(--fm-ink-2)",
            }}
          >
            试试阵容搭建器
          </Link>
        </div>
      </div>
    </div>
  );
}