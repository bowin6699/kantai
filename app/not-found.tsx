import Link from "next/link";
import { BrandMark } from "@/components/layout/BrandMark";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-[560px] flex-col items-center justify-center px-6 py-16 text-center">
      <BrandMark size={54} />
      <h1
        className="mt-5 fs-20 font-semibold leading-none tracking-tight"
        style={{ color: "var(--fm-ink)" }}
      >
        404
      </h1>
      <p className="mt-2 fs-14 font-semibold" style={{ color: "var(--fm-ink-2)" }}>
        这个页面不在场上
      </p>
      <p className="mt-1.5 fs-14 leading-relaxed" style={{ color: "var(--fm-ink-4)" }}>
        链接可能已失效，或比赛 / 球队 / 球员编号不存在。
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Link
          href="/"
          className="rounded-full px-5 py-2 fs-14 font-semibold text-[var(--fm-on-ink)]"
          style={{ background: "var(--color-brand)" }}
        >
          回到今日赛程
        </Link>
        <Link
          href="/all-leagues"
          className="rounded-full border px-5 py-2 fs-14 font-semibold"
          style={{ borderColor: "var(--fm-line)", color: "var(--fm-ink-2)" }}
        >
          浏览全部联赛
        </Link>
      </div>
    </div>
  );
}
