"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * 赛季切换器：shadcn Select（Radix），点开是弹层而不是系统下拉，
 * 深色主题和字号能与页面保持一致。
 * 切换后把 ?season=2025%2F2026 写进当前路径（保留其余 query）。
 * 使用 useSearchParams，父级需用 <Suspense> 包裹。
 */
export function LeagueSeasonPicker({
  seasons,
  selected,
}: {
  seasons: string[];
  selected: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const list = seasons.length > 0 ? seasons : selected ? [selected] : [];

  if (!list.length) return null;

  // 上游偶尔返回的 selectedSeason 不在列表里，兜一下避免显示空白
  const options = list.includes(selected) ? list : [selected, ...list];

  const change = (value: string) => {
    const next = new URLSearchParams(params?.toString() ?? "");
    next.set("season", value);
    const qs = next.toString();
    startTransition(() => {
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  };

  return (
    <Select value={selected} onValueChange={change}>
      <SelectTrigger
        aria-label="选择赛季"
        className="h-[26px] shrink-0 gap-1 rounded-[6px] border px-2 py-0 fs-14 font-semibold tabular-nums"
        style={{
          borderColor: "var(--fm-line)",
          background: "var(--fm-hover)",
          color: "var(--fm-ink-2)",
          opacity: pending ? 0.6 : 1,
        }}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="end"
        className="rounded-[10px] border-[var(--fm-line)] bg-[var(--fm-card)] fs-14"
      >
        {options.map((s) => (
          <SelectItem key={s} value={s} className="py-1.5 pr-6 fs-14 font-semibold">
            {s}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** 与选择器同尺寸的静态胶囊，作为 Suspense 兜底，避免 header 抖动。 */
export function SeasonPillStatic({ label }: { label: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-[6px] border px-2 py-[3px] fs-14 font-semibold tabular-nums"
      style={{
        borderColor: "var(--fm-line)",
        background: "var(--fm-hover)",
        color: "var(--fm-ink-2)",
      }}
    >
      {label}
    </span>
  );
}
