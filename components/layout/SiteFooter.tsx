/**
 * 全局页脚（Round 32）：由 `app/layout.tsx` 统一挂载，所有页面共用同一个
 * 「看台 THE STAND」品牌脚注，页面内不再各自写 footer。
 *
 * 服务端组件：纯展示、无状态、无客户端指令、不包含任何外部链接。
 * 宽度与 layout 主栏一致（max-w-[1400px]），左右留白跟页面 gutter（16/20/24）一致。
 * 字色：页底上的 ink-2 / ink-4（ink-4 对页底 4.58:1，暗色更高）。
 */
export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-[1400px] px-gutter">
      <div className="mt-8 border-t border-line py-6 text-center">
        <p className="fs-13 font-semibold text-ink-2">看台 THE STAND · 全球足球数据聚合</p>
        <p className="mt-1 fs-12 text-ink-3">数据来自公开赛事接口，版权归赛事组织者与媒体所有。</p>
      </div>
    </footer>
  );
}

export default SiteFooter;
