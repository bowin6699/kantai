/**
 * 全局页脚（Round 32）：由 `app/layout.tsx` 统一挂载，所有页面共用同一个
 * 「看台 THE STAND」品牌脚注，页面内不再各自写 footer。
 *
 * 服务端组件：纯展示、无状态、无客户端指令、不包含任何外部链接。
 * 宽度与 layout 主栏一致（max-w-[1400px]），390 下左右各留 16px 且居中不溢出。
 */
export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-[1400px] px-4 md:px-6">
      <div className="mt-8 border-t py-6 text-center">
        <p
          className="text-[13px] font-semibold leading-none"
          style={{ color: "var(--fm-ink-2)" }}
        >
          看台 THE STAND · 全球足球数据聚合
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-[#647084] dark:text-[#8E9BAE]">
          数据来自公开赛事接口，版权归赛事组织者与媒体所有。
        </p>
      </div>
    </footer>
  );
}

export default SiteFooter;
