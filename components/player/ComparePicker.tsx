"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { PlayerAvatar } from "@/components/team/PlayerAvatar";

/**
 * 选择器只依赖服务端传进来的「已选球员」，不用 useSearchParams，
 * 因此页面不需要额外包 Suspense：/compare?p1=… 的预填在 SSR 里就完成。
 */
export interface ComparePlayerBrief {
  id: string;
  name: string;
  teamName?: string;
  teamId?: number;
}

interface SearchHit {
  id: string;
  name: string;
  teamName?: string;
  teamId?: number;
}

/* ------------------------------- 搜索接口 -------------------------------- */

function toHit(raw: unknown): SearchHit | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.type !== "player") return null;
  const id =
    typeof o.id === "string" ? o.id : typeof o.id === "number" ? String(o.id) : "";
  const name = typeof o.name === "string" ? o.name : "";
  if (!/^\d+$/.test(id) || !name) return null;
  return {
    id,
    name,
    teamName: typeof o.teamName === "string" && o.teamName ? o.teamName : undefined,
    teamId: typeof o.teamId === "number" ? o.teamId : undefined,
  };
}

/** q 与结果一起存，只有当前输入的 q 匹配时才展示，避免旧结果配新输入。 */
function usePlayerSearch(term: string): {
  hits: SearchHit[];
  loading: boolean;
  failed: boolean;
} {
  const [result, setResult] = useState<{ query: string; hits: SearchHit[] }>({
    query: "",
    hits: [],
  });
  const [failed, setFailed] = useState(false);
  const query = term.trim();

  useEffect(() => {
    const q = term.trim();
    if (!q) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      const run = async () => {
        try {
          const res = await fetch(
            `/api/search/local?q=${encodeURIComponent(q)}&type=player&limit=8`,
            { headers: { accept: "application/json" } },
          );
          const data: unknown = res.ok ? await res.json() : null;
          const items = (data as { items?: unknown } | null)?.items;
          const hits = Array.isArray(items)
            ? items.map(toHit).filter((h): h is SearchHit => h !== null)
            : [];
          if (alive) {
            setResult({ query: q, hits });
            setFailed(false);
          }
        } catch {
          if (alive) {
            setResult({ query: q, hits: [] });
            setFailed(true);
          }
        }
      };
      void run();
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [term]);

  const current = query.length > 0 && result.query === query;
  return {
    hits: current ? result.hits : [],
    loading: query.length > 0 && !current,
    failed: current && failed,
  };
}

/* -------------------------------- 单选一格 ------------------------------- */

function PlayerSlot({
  index,
  value,
  busy,
  placeholder,
  onChange,
}: {
  index: 1 | 2;
  value: ComparePlayerBrief | null;
  busy: boolean;
  placeholder: string;
  onChange: (brief: ComparePlayerBrief | null) => void;
}) {
  const [text, setText] = useState(value?.name ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { hits, loading, failed } = usePlayerSearch(text);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 点击面板外收起下拉
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const current = Math.min(active, Math.max(0, hits.length - 1));

  const commit = (hit: SearchHit) => {
    setText(hit.name);
    setOpen(false);
    setActive(0);
    onChange({ id: hit.id, name: hit.name, teamName: hit.teamName, teamId: hit.teamId });
  };

  const handleText = (next: string) => {
    setText(next);
    setOpen(true);
    setActive(0);
    if (value) onChange(null);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!open || hits.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current + 1) % hits.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current - 1 + hits.length) % hits.length);
    } else if (event.key === "Enter") {
      const hit = hits[current];
      if (hit) {
        event.preventDefault();
        commit(hit);
      }
    }
  };

  return (
    <div
      ref={boxRef}
      className="relative min-w-0"
      data-p8={`compare-slot-${index}`}
      onBlur={(event) => {
        // 键盘 Tab 走出本组件（或聚焦另一个选择器）时收起下拉，避免两个列表叠在一起；
        // relatedTarget 为空（点了面板里不可聚焦的地方）时交给上面的「点外部收起」处理
        const next = event.relatedTarget as Node | null;
        if (next && !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      {/*
        标题文字和输入框外壳包在同一个 label 里：点标题、点外壳空白处都会聚焦输入框，
        整块（约 62px 高）就是输入框的命中区，外壳本身保持 36px 视觉高度。
        聚焦环由全局 [data-search-shell]:focus-within 画在圆角外壳上。
        清除按钮不能放进 label（label 内只允许一个可标注控件），改为绝对定位叠在外壳右端。
      */}
      <label className="block" htmlFor={`compare-player-${index}`}>
        <span className="mb-1 block fs-14 font-semibold text-ink-4">
          球员{index === 1 ? "一" : "二"}
        </span>
        <span
          data-search-shell=""
          className={`flex h-control items-center gap-2 rounded-full border bg-card pl-3 transition-colors ${
            text ? "pr-10" : "pr-3"
          }`}
          style={{ borderColor: open ? "var(--fm-accent)" : "var(--fm-line)" }}
        >
          {value ? <PlayerAvatar id={Number(value.id)} name={value.name} size={24} /> : null}
          <input
            id={`compare-player-${index}`}
            ref={inputRef}
            value={text}
            disabled={busy}
            onChange={(event) => handleText(event.target.value)}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label={`搜索并选择球员${index === 1 ? "一" : "二"}`}
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-expanded={open && text.trim().length > 0}
            aria-controls={`compare-player-list-${index}`}
            className="min-w-0 flex-1 self-stretch bg-transparent fs-14 text-ink disabled:opacity-50"
          />
        </span>
      </label>
      {text ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setText("");
            setOpen(false);
            onChange(null);
            inputRef.current?.focus();
          }}
          aria-label="清除已选球员"
          className="fm-hit absolute bottom-1 right-1 grid size-7 place-items-center rounded-full text-ink-4 transition-colors hover:bg-hover hover:text-ink-2 active:bg-[var(--fm-press)] disabled:opacity-50"
        >
          <X aria-hidden className="size-4" strokeWidth={2.25} />
        </button>
      ) : null}

      {open && text.trim().length > 0 ? (
        <div
          id={`compare-player-list-${index}`}
          className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-lg border border-line bg-card shadow-elev-3"
        >
          {loading ? (
            <p role="status" className="px-3 py-3 fs-14 text-ink-4">
              搜索中…
            </p>
          ) : null}
          {!loading && failed ? (
            <p role="status" className="px-3 py-3 fs-14 text-ink-4">
              搜索失败，请稍后再试
            </p>
          ) : null}
          {!loading && !failed && hits.length === 0 ? (
            <p role="status" className="px-3 py-3 fs-14 text-ink-4">
              没有找到相关球员
            </p>
          ) : null}
          {hits.length > 0 ? (
            <ul role="listbox" aria-label="球员搜索结果" className="max-h-68 overflow-y-auto">
              {hits.map((hit, i) => (
                <li key={hit.id} role="option" aria-selected={i === current}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => commit(hit)}
                    className={`fm-focus-inset flex min-h-row w-full items-center gap-2 px-3 py-2 text-left ${
                      i === current ? "bg-hover" : ""
                    }`}
                  >
                    <PlayerAvatar id={Number(hit.id)} name={hit.name} size={24} />
                    <span className="min-w-0 flex-1 truncate fs-14 font-semibold text-ink">
                      {hit.name}
                    </span>
                    {hit.teamName ? (
                      <span
                        className={`max-w-[45%] shrink-0 truncate fs-14 ${
                          i === current ? "text-ink-3" : "text-ink-4"
                        }`}
                      >
                        {hit.teamName}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------- 选择器 --------------------------------- */

export function ComparePicker({
  initialLeft,
  initialRight,
}: {
  initialLeft?: ComparePlayerBrief;
  initialRight?: ComparePlayerBrief;
}) {
  const router = useRouter();
  const [left, setLeft] = useState<ComparePlayerBrief | null>(initialLeft ?? null);
  const [right, setRight] = useState<ComparePlayerBrief | null>(initialRight ?? null);
  const [busy, setBusy] = useState(false);

  const samePlayer = Boolean(left && right && left.id === right.id);

  const update = (slot: 1 | 2, brief: ComparePlayerBrief | null) => {
    const nextLeft = slot === 1 ? brief : left;
    const nextRight = slot === 2 ? brief : right;
    if (slot === 1) setLeft(brief);
    else setRight(brief);
    // 两格都选好且不是同一人：直接带上 p1/p2 跳转到对比页
    if (nextLeft && nextRight && nextLeft.id !== nextRight.id) {
      setBusy(true);
      router.push(
        `/compare?p1=${encodeURIComponent(nextLeft.id)}&p2=${encodeURIComponent(nextRight.id)}`,
      );
    }
  };

  return (
    <div className="px-4 pb-6 pt-2" data-p8="compare-picker">
      <div className="grid gap-3 sm:grid-cols-2">
        <PlayerSlot
          index={1}
          value={left}
          busy={busy}
          placeholder="比如：萨卡"
          onChange={(brief) => update(1, brief)}
        />
        <PlayerSlot
          index={2}
          value={right}
          busy={busy}
          placeholder="比如：哈兰德"
          onChange={(brief) => update(2, brief)}
        />
      </div>
      <p aria-live="polite" aria-atomic="true" className="mt-3 text-center text-balance fs-14 text-ink-4">
        {busy
          ? "正在载入对比…"
          : samePlayer
            ? "两位球员不能相同，请更换其中一位"
            : "按中文名或英文名搜索；选好两位球员后自动打开对比"}
      </p>
    </div>
  );
}
