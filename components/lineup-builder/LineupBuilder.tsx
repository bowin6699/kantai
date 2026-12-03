"use client";

import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { FOCUS } from "@/components/player/ui";
import { zhPosition } from "@/lib/positions";
import { zhPlayer } from "@/lib/zhPlayers";
import { PitchBase, PITCH_H, PITCH_W } from "./PitchBase";
import "./lineup.css";
import {
  FORMATIONS,
  GROUP_ZH,
  SQUAD_GROUP_TO_SLOT,
  type Slot,
  type SlotKey,
} from "./formations";

/** 一支可选球队。 */
export interface TeamOption {
  id: number;
  name: string;
}

/** 球员池里的一个人。 */
export interface PoolMember {
  id: number;
  /** 上游原文名，渲染时用 zhPlayer 转中文 */
  name: string;
  /** 球衣号码，节点圆圈里显示 */
  shirtNumber?: number;
  /** 队内位置描述（如 "LB,CB"），取第一个转中文位置 */
  positionIdsDesc?: string;
}

/** 一支队伍的球员池，按位置分组。 */
export interface SquadPool {
  teamId: number;
  teamName: string;
  byGroup: Record<SlotKey, PoolMember[]>;
}

/** fotmob `/api/data/teams?id=X` 里我们需要的字段（squad 分组结构）。 */
interface SquadGroup {
  title: string;
  members?: PoolMember[];
}
interface TeamsPayload {
  details?: { id?: number; name?: string; latestSeason?: string };
  squad?: { squad?: SquadGroup[] };
}

/** 已上场的球员（按 slot.id 索引）。 */
type Picked = Record<string, PoolMember | undefined>;

interface Props {
  /** 由服务端预取的热门球队，避免首屏空白 */
  teams: TeamOption[];
  /** 预取的第一支球队阵容 */
  initialPool: SquadPool | null;
}

async function loadPool(teamId: number): Promise<SquadPool | null> {
  try {
    const res = await fetch(`/api/fm/data/teams?id=${teamId}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as TeamsPayload;
    const groups = data?.squad?.squad ?? [];
    const byGroup: Record<SlotKey, PoolMember[]> = { GK: [], DEF: [], MID: [], FWD: [] };
    for (const g of groups) {
      const slot = SQUAD_GROUP_TO_SLOT[g.title];
      // `coach` 分组不在映射里，自然被跳过
      if (!slot) continue;
      for (const m of g.members ?? []) {
        if (typeof m?.id !== "number" || typeof m?.name !== "string") continue;
        byGroup[slot].push({
          id: m.id,
          name: m.name,
          shirtNumber: typeof m.shirtNumber === "number" ? m.shirtNumber : undefined,
          positionIdsDesc:
            typeof m.positionIdsDesc === "string" ? m.positionIdsDesc : undefined,
        });
      }
    }
    return {
      teamId,
      teamName: data?.details?.name ?? "",
      byGroup,
    };
  } catch {
    return null;
  }
}

/** 球员中文全名（列表、无障碍标签用）。 */
function playerNameZh(name: string): string {
  return zhPlayer(name);
}

/**
 * 球场节点用的中文简称。
 *
 * `zhPlayer` 命中文词典时返回的已是「萨卡 / 厄德高 / 加布里埃尔」这类常用短名；
 * 走音译时返回「名·姓」，取最后一段做姓氏。**不做任何硬截断**——
 * 宁可让名字换行，也不出现 `Salib` / `Ødega` / `Merin` 这种断字。
 */
function playerShortNameZh(name: string): string {
  const full = zhPlayer(name).trim();
  if (!full) return name;
  const dot = full.lastIndexOf("·");
  const short = dot >= 0 ? full.slice(dot + 1) : full;
  return short.trim() || full;
}

/**
 * 球员中文位置：优先用队内位置描述（positionIdsDesc 首个，如 "LB,CB" → 左后卫），
 * 认不出时回退到分组中文名（门将/后卫/中场/前锋）。
 */
function playerPositionZh(player: PoolMember, group: SlotKey): string {
  const first = player.positionIdsDesc?.split(",")[0]?.trim();
  if (first) {
    const zh = zhPosition(first);
    // zhPosition 对未知缩写原样返回，说明认不出，不要漏英文
    if (zh && zh !== first) return zh;
  }
  return GROUP_ZH[group];
}

export function LineupBuilder({ teams, initialPool }: Props) {
  const [formationIdx, setFormationIdx] = useState(1); // 默认 4-3-3，与原站一致
  const [teamId, setTeamId] = useState<number>(initialPool?.teamId ?? teams[0]?.id ?? 0);
  const [pool, setPool] = useState<SquadPool | null>(initialPool);
  const [loading, setLoading] = useState(false);
  const [activeSlot, setActiveSlot] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked>({});
  const [autoFilled, setAutoFilled] = useState(false);

  const formation = FORMATIONS[formationIdx];
  /** 请求序号：连续切队时只认最后一次请求的结果 */
  const loadSeq = useRef(0);

  // 服务端预取失败（initialPool 为 null）时兜底拉一次；正常情况首屏已有数据
  useEffect(() => {
    if (initialPool || !teamId) return;
    const seq = loadSeq.current;
    let cancelled = false;
    loadPool(teamId).then((next) => {
      if (!cancelled && seq === loadSeq.current) setPool(next);
    });
    return () => {
      cancelled = true;
    };
  }, [initialPool, teamId]);

  /** 切换球队：拉新阵容并清空已选（球员换了就不能留着） */
  const switchTeam = useCallback(
    (nextId: number) => {
      if (!nextId || nextId === teamId) return;
      const seq = ++loadSeq.current;
      setTeamId(nextId);
      setPicked({});
      setAutoFilled(false);
      setActiveSlot(null);
      setLoading(true);
      loadPool(nextId).then((next) => {
        if (seq !== loadSeq.current) return;
        setPool(next);
        setLoading(false);
      });
    },
    [teamId],
  );

  /** 切换阵型：位置数量会变，把已选里失效的位置丢掉 */
  const changeFormation = useCallback((index: number) => {
    const nextFormation = FORMATIONS[index];
    const ids = new Set(nextFormation.slots.map((s) => s.id));
    setPicked((prev) => {
      const next: Picked = {};
      for (const [k, v] of Object.entries(prev)) {
        if (ids.has(k)) next[k] = v;
      }
      return next;
    });
    setActiveSlot(null);
    setFormationIdx(index);
  }, []);

  const activeSlotDef: Slot | null =
    formation.slots.find((s) => s.id === activeSlot) ?? null;

  /** 当前激活位置可选的球员（同分组且未被其他位置占用）。 */
  const candidates = useMemo(() => {
    if (!activeSlotDef || !pool) return [];
    const takenIds = new Set(
      Object.entries(picked)
        .filter(([k]) => k !== activeSlotDef.id)
        .map(([, v]) => v?.id)
        .filter((v): v is number => typeof v === "number"),
    );
    return pool.byGroup[activeSlotDef.group].filter((m) => !takenIds.has(m.id));
  }, [activeSlotDef, pool, picked]);

  const assign = useCallback((slotId: string, player: PoolMember | undefined) => {
    setPicked((prev) => ({ ...prev, [slotId]: player }));
    setActiveSlot(null);
  }, []);

  /** 「自动填充」：按位置顺序填该队同位置的前 N 人。 */
  const autoFill = useCallback(() => {
    if (!pool) return;
    const next: Picked = {};
    const cursor: Record<SlotKey, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const slot of formation.slots) {
      const list = pool.byGroup[slot.group];
      const m = list[cursor[slot.group]];
      if (m) {
        next[slot.id] = m;
        cursor[slot.group] += 1;
      }
    }
    setPicked(next);
    setAutoFilled(true);
    setActiveSlot(null);
  }, [pool, formation]);

  const clearAll = useCallback(() => {
    setPicked({});
    setAutoFilled(false);
    setActiveSlot(null);
  }, []);

  const filledCount = formation.slots.filter((s) => picked[s.id]).length;

  return (
    <div className="space-y-3">
      {/* ── 控制条：阵型 + 球队 ─────────────────────────────────────── */}
      <div
        className="rounded-[10px] border p-3"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="fs-14 font-semibold" style={{ color: "var(--fm-ink-4)" }}>
              阵型
            </span>
            <div
              role="group"
              aria-label="选择阵型"
              className="flex items-center rounded-[7px] p-0.5"
              style={{ background: "var(--fm-hover)" }}
            >
              {FORMATIONS.map((f, i) => {
                const on = i === formationIdx;
                return (
                  <button
                    key={f.name}
                    type="button"
                    data-lb="formation"
                    aria-pressed={on}
                    onClick={() => changeFormation(i)}
                    className={`${FOCUS} rounded-[5px] px-2.5 py-1 fs-14 font-semibold transition-colors`}
                    style={{
                      background: on ? "var(--fm-card)" : "transparent",
                      color: on ? "var(--fm-ink)" : "var(--fm-ink-3)",
                      border: `1px solid ${on ? "var(--fm-line)" : "transparent"}`,
                    }}
                  >
                    {f.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <label
              htmlFor="lb-team"
              className="fs-14 font-semibold"
              style={{ color: "var(--fm-ink-4)" }}
            >
              球队
            </label>
            <TeamSelect id="lb-team" teams={teams} value={teamId} onChange={switchTeam} />
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
              已选 {filledCount}/{formation.slots.length}
            </span>
            <button
              type="button"
              data-lb="auto"
              onClick={autoFill}
              disabled={!pool || loading}
              className={`${FOCUS} rounded-[6px] px-2.5 py-1 fs-14 font-semibold transition-opacity disabled:opacity-40`}
              style={{ background: "var(--color-brand)", color: "var(--fm-on-ink)" }}
            >
              自动填充
            </button>
            <button
              type="button"
              data-lb="clear"
              onClick={clearAll}
              disabled={filledCount === 0}
              className={`${FOCUS} rounded-[6px] border px-2.5 py-1 fs-14 font-semibold transition-opacity disabled:opacity-40`}
              style={{
                background: "var(--fm-hover)",
                borderColor: "var(--fm-line)",
                color: "var(--fm-ink-2)",
              }}
            >
              清空
            </button>
          </div>
        </div>
      </div>

      {/* ── 球场：低饱和绿茵 + 白色草坪线，节点圆圈放号码、下方放完整中文简称 ── */}
      <div
        className="overflow-hidden rounded-[10px] border"
        style={{ background: "var(--fm-surface-2)", borderColor: "var(--fm-line)" }}
      >
        <div className="lb-pitch">
          <PitchCanvas
            slots={formation.slots}
            picked={picked}
            activeSlot={activeSlot}
            onSlotClick={(id) => setActiveSlot((cur) => (cur === id ? null : id))}
          />
        </div>
      </div>

      {/* ── 球员选择面板：号码 + 中文名 + 中文位置 ─────────────────── */}
      <div
        className="rounded-[10px] border"
        style={{ background: "var(--fm-card)", borderColor: "var(--fm-line)" }}
      >
        <div
          className="flex items-center justify-between gap-2 border-b px-4 py-2.5"
          style={{ borderColor: "var(--fm-line)" }}
        >
          <div className="min-w-0 fs-14 font-semibold" style={{ color: "var(--fm-ink)" }}>
            {activeSlotDef
              ? `选择${activeSlotDef.label}（${GROUP_ZH[activeSlotDef.group]}）`
              : "点击球场上的位置开始选人"}
          </div>
          {activeSlotDef && picked[activeSlotDef.id] ? (
            <button
              type="button"
              onClick={() => assign(activeSlotDef.id, undefined)}
              className={`${FOCUS} shrink-0 rounded-[6px] px-2 py-0.5 fs-14 font-semibold`}
              style={{ color: "var(--color-live)" }}
            >
              移除
            </button>
          ) : null}
        </div>

        {loading ? (
          <p className="px-4 py-6 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            正在载入阵容…
          </p>
        ) : !activeSlotDef ? (
          <p className="px-4 py-6 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            {autoFilled
              ? "已自动填充，可点任意位置换人"
              : "选阵型 → 点位置 → 从列表中挑人"}
          </p>
        ) : candidates.length === 0 ? (
          <p className="px-4 py-6 text-center fs-14" style={{ color: "var(--fm-ink-4)" }}>
            该位置暂无可选球员
          </p>
        ) : (
          <ul className="fm-no-scrollbar max-h-[260px] overflow-y-auto">
            {candidates.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  data-lb="candidate"
                  onClick={() => assign(activeSlotDef.id, m)}
                  className={`${FOCUS} flex w-full items-center gap-3 px-4 py-2 text-left fs-14 transition-colors hover:bg-[var(--fm-hover)]`}
                  style={{ color: "var(--fm-ink)" }}
                >
                  <span
                    className="w-5 shrink-0 text-center fs-12 tabular-nums"
                    style={{ color: "var(--fm-ink-4)" }}
                  >
                    {m.shirtNumber ?? ""}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{playerNameZh(m.name)}</span>
                  <span className="shrink-0 fs-12" style={{ color: "var(--fm-ink-3)" }}>
                    {playerPositionZh(m, activeSlotDef.group)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="px-1 fs-14" style={{ color: "var(--fm-ink-4)" }}>
        阵容仅保存在当前页面，刷新后重置。球员资料来自公开数据源。
      </p>
    </div>
  );
}

/**
 * 球场 + 位置节点。
 *
 * 底图是纯 SVG（草皮渐变 + 白色草坪线），位置节点是叠在上面的 HTML 按钮：
 * 字号不随 viewBox 缩放，移动端也清晰；圆内只放球衣号码，中文简称放在圆圈正下方，
 * 带半透明底托，绝不截断（实在长就换行）。
 */
function PitchCanvas({
  slots,
  picked,
  activeSlot,
  onSlotClick,
}: {
  slots: Slot[];
  picked: Picked;
  activeSlot: string | null;
  onSlotClick: (id: string) => void;
}) {
  return (
    <div className="px-3 py-4">
      <div className="relative mx-auto" style={{ maxWidth: 720 }}>
        <svg
          viewBox={`0 0 ${PITCH_W} ${PITCH_H}`}
          className="block h-auto w-full"
          role="img"
          aria-label="阵容球场：绿色草皮与白色场地线，位置节点按阵型排布"
        >
          <PitchBase />
        </svg>

        {/* 位置节点用 HTML 绝对定位叠在 SVG 上：字号不随 viewBox 缩放，移动端也清晰 */}
        <div className="absolute inset-0">
          {slots.map((slot) => {
            const chosen = picked[slot.id];
            const on = activeSlot === slot.id;
            return (
              <button
                key={slot.id}
                type="button"
                data-lb="slot"
                data-slot-id={slot.id}
                aria-label={`${slot.label}${chosen ? `：${playerNameZh(chosen.name)}` : "（未选）"}`}
                aria-pressed={on}
                onClick={() => onSlotClick(slot.id)}
                title={chosen ? playerNameZh(chosen.name) : `${slot.label}（未选）`}
                className={`${FOCUS} lb-node absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-[background-color,border-color,box-shadow] duration-150`}
                style={{
                  // 球场是 105×68 的横置长方形：`slot.x` 是纵深（本方门→对方门）
                  // 映射到水平方向，`slot.y` 是横向（上边线→下边线）映射到垂直方向。
                  left: `${slot.x * 100}%`,
                  top: `${slot.y * 100}%`,
                  width: "var(--lb-node-size)",
                  height: "var(--lb-node-size)",
                  background: chosen
                    ? "var(--color-brand)"
                    : "color-mix(in srgb, var(--fm-card) 82%, transparent)",
                  border: chosen
                    ? "2px solid color-mix(in srgb, var(--fm-card) 72%, transparent)"
                    : "1.5px dashed color-mix(in srgb, var(--fm-ink-4) 78%, transparent)",
                  boxShadow: on
                    ? "0 0 0 4px color-mix(in srgb, var(--color-brand) 32%, transparent), 0 4px 12px rgba(15, 23, 42, 0.22)"
                    : "0 2px 6px rgba(15, 23, 42, 0.16)",
                  color: chosen ? "var(--lb-node-ink)" : "var(--fm-ink-3)",
                }}
              >
                <span
                  className={
                    chosen
                      ? "fs-15 font-semibold leading-none tabular-nums"
                      : "fs-16 font-medium leading-none"
                  }
                  aria-hidden
                >
                  {chosen ? (chosen.shirtNumber ?? "—") : "+"}
                </span>
                <span
                  className={
                    chosen ? "lb-node-name" : "lb-node-name lb-node-name-empty"
                  }
                  aria-hidden
                >
                  {chosen ? playerShortNameZh(chosen.name) : slot.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * 自定义球队下拉（替代原生 <select>）。
 *
 * 按 ARIA APG 的 select-only combobox 模式实现：
 * - 触发按钮 role=combobox，aria-expanded / aria-controls / aria-activedescendant 指向 listbox；
 * - ↑↓ Home End 移动高亮，Enter/Space 打开或选中，Esc 关闭，Tab 关闭；
 * - 点面板外部（pointerdown）关闭，打开时把高亮项 scrollIntoView 到可视区域；
 * - 选择逻辑不变：仍然回调 onChange(teamId)。
 */
function TeamSelect({
  id,
  teams,
  value,
  onChange,
  disabled,
}: {
  /** 触发按钮的 id，配合外部 <label htmlFor> 使用 */
  id: string;
  teams: TeamOption[];
  value: number;
  onChange: (id: number) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selectedIndex = teams.findIndex((t) => t.id === value);
  const [activeIndex, setActiveIndex] = useState(selectedIndex >= 0 ? selectedIndex : 0);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const listId = `${id}-listbox`;
  const optionId = (i: number) => `${id}-option-${i}`;
  const selectedTeam = selectedIndex >= 0 ? teams[selectedIndex] : undefined;

  const openList = useCallback(() => {
    if (disabled) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [disabled, selectedIndex]);

  const choose = useCallback(
    (index: number) => {
      const team = teams[index];
      if (!team) return;
      onChange(team.id);
      setActiveIndex(index);
      setOpen(false);
      triggerRef.current?.focus();
    },
    [onChange, teams],
  );

  // 点面板外部关闭
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // 键盘移动高亮时让它保持在面板可视范围内
  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const max = teams.length - 1;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (open) setActiveIndex((i) => Math.min(i + 1, max));
        else openList();
        break;
      case "ArrowUp":
        event.preventDefault();
        if (open) setActiveIndex((i) => Math.max(i - 1, 0));
        else openList();
        break;
      case "Home":
        if (open) {
          event.preventDefault();
          setActiveIndex(0);
        }
        break;
      case "End":
        if (open) {
          event.preventDefault();
          setActiveIndex(max);
        }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (open) choose(activeIndex);
        else openList();
        break;
      case "Escape":
        if (open) {
          event.preventDefault();
          setOpen(false);
          triggerRef.current?.focus();
        }
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(activeIndex) : undefined}
        data-lb="team"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={`${FOCUS} flex w-full min-w-[132px] items-center justify-between gap-2 rounded-[6px] border px-2.5 py-1 fs-14 font-semibold transition-[border-color,box-shadow] disabled:opacity-40`}
        style={{
          background: "var(--fm-hover)",
          borderColor: open ? "var(--color-brand)" : "var(--fm-line)",
          boxShadow: open ? "0 0 0 3px var(--color-brand-light)" : "none",
          color: "var(--fm-ink)",
        }}
      >
        <span className="truncate">{selectedTeam?.name ?? "选择球队"}</span>
        <ChevronDown
          aria-hidden
          className={`size-3.5 shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          style={{ color: "var(--fm-ink-3)" }}
        />
      </button>

      {open ? (
        <div
          className="lb-select-panel absolute left-0 top-full z-50 mt-1.5 w-full min-w-full"
        >
          <ul
            id={listId}
            role="listbox"
            aria-label="球队列表"
            className="fm-no-scrollbar max-h-[300px] overflow-y-auto p-1"
          >
            {teams.map((team, i) => {
              const on = i === activeIndex;
              const selected = team.id === value;
              return (
                <li
                  key={team.id}
                  ref={(el) => {
                    optionRefs.current[i] = el;
                  }}
                  id={optionId(i)}
                  role="option"
                  aria-selected={selected}
                  onClick={() => choose(i)}
                  onPointerEnter={() => setActiveIndex(i)}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 fs-14"
                  style={{
                    background: on ? "var(--fm-hover)" : "transparent",
                    color: selected ? "var(--color-brand)" : "var(--fm-ink)",
                    fontWeight: selected ? 600 : 500,
                    boxShadow: on ? "inset 2px 0 0 var(--color-brand)" : undefined,
                  }}
                >
                  <span className="truncate">{team.name}</span>
                  {selected ? (
                    <Check aria-hidden className="size-3.5 shrink-0" />
                  ) : (
                    <span aria-hidden className="w-3.5 shrink-0" />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
