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
      {/*
        视觉高度沿用控件档 36（shadcn 默认尺寸的 36 高本来就压过了旧的 26px 定高），
        fm-hit 只把命中区补到 44，不放大外观。底色/文字在深色下也要压过 shadcn 自带的半透明深色底。
      */}
      <SelectTrigger
        aria-label="选择赛季"
        aria-busy={pending || undefined}
        className={`fm-hit h-control shrink-0 gap-1 rounded-sm border-line bg-hover px-2 py-0 fs-14 font-semibold tabular-nums text-ink-2 dark:bg-hover dark:hover:bg-hover ${
          pending ? "opacity-60" : ""
        }`}
      >
        {/* 显式传当前赛季文字：Radix 默认要等水合后才把选中项文字搬进来，
            水合前（服务端 HTML）胶囊只剩箭头（HIG L6）。文字与选项一致，行为不变。 */}
        <SelectValue>{selected}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" className="rounded-lg border-line bg-card fs-14">
        {options.map((s) => (
          <SelectItem key={s} value={s} className="min-h-row-dense py-2 pr-6 fs-14 font-semibold">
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
    <span className="inline-flex h-control shrink-0 items-center rounded-sm border border-line bg-hover px-2 fs-14 font-semibold tabular-nums text-ink-2">
      {label}
    </span>
  );
}
