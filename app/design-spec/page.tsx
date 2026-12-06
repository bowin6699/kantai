import type { Metadata } from "next";
import "./b-spec.css";

export const metadata: Metadata = {
  title: "设计规范 · 看台",
  description:
    "看台（THE STAND）B「控制台」皮肤的设计令牌与组件规格：表面/线条、语义色、字号阶梯、间距尺、圆角与描边、组件样例。",
  robots: { index: true, follow: true },
};

/* ---------------------------------- 数据 ---------------------------------- */

/** 表面与线条：全部读 app/b-console.css 里已有的 --b-* 变量。 */
const SURFACES: Array<[string, string, string]> = [
  ["--b-bg", "页面底色", "浅灰机柜底（日间 #e6ebec / 夜间 #07090b）"],
  ["--b-surface", "面板底", "卡片、面板、表格的默认底色"],
  ["--b-surface-2", "次级底", "分组头、悬停行、空位节点"],
  ["--b-screen", "屏幕底", "工具条、控件槽、等宽标注条"],
  ["--b-line", "发丝线", "1px 分隔线、面板边框"],
  ["--b-line-2", "外描边", "输入框、空位节点的可见边"],
  ["--b-text", "主文字", "标题、核心数值"],
  ["--b-text-2", "次级文字", "正文、按钮文字"],
  ["--b-text-3", "弱文字", "说明、时间、来源"],
  ["--b-text-4", "最弱文字", "占位、脚注、kicker"],
];

/** 语义色：荧光青 = 主强调；数据绿 = 正向数据；酒红只留给直播与错误。 */
const SEMANTIC: Array<[string, string, string, string]> = [
  ["--b-accent", "accent", "荧光青（文字/描边）", "选中态、更优侧标记、kicker 强调"],
  ["--b-accent-fill", "accent-fill", "荧光青填充", "主按钮、选中阵型、已上场的节点"],
  ["--b-accent-tint", "accent-tint", "荧光青浅底", "选中行、当前频道底"],
  ["--b-data", "data", "数据绿（文字）", "正向数据、评分 ≥8"],
  ["--b-data-fill", "data-fill", "数据绿填充", "数值条右段、B 侧标记"],
  ["--b-live", "live", "酒红", "仅直播标记与错误信息"],
  ["--b-live-tint", "live-tint", "酒红浅底", "直播徽标、错误提示底"],
  ["--b-amber", "amber", "琥珀", "关注星标、榜单第一"],
  ["--b-warn", "warn", "警示文字", "降级数据、缺少字段"],
  ["--b-on-accent", "on-accent", "强调底上的字", "荧光青实底上的深字（浅/深两套都 ≥4.5:1）"],
  ["--b-inv", "inv", "反色块", "状态栏、机柜铭牌"],
  ["--b-inv-text", "inv-text", "反色块文字", "铭牌上的浅字"],
];

/** 字号阶梯：只允许这 8 档，值来自 globals.css 的 --fs-*。 */
const TYPE_SCALE: Array<[string, string, string]> = [
  ["--fs-10", "角标 / kicker", "红牌、未读点；B 皮肤的 10px 大写边注与节标"],
  ["--fs-12", "次要说明", "表头、分组标、日期、来源、脚注"],
  ["--fs-13", "辅助说明", "面板标题、辅助句（字重 500–700）"],
  ["--fs-14", "正文", "列表、按钮、表格数据（行高 1.6）"],
  ["--fs-15", "主导航", "顶部导航（字重 600）"],
  ["--fs-16", "小标题", "卡片标题、队名、球员名"],
  ["--fs-20", "区块标题", "区块标题（600–800）、评分大数字"],
  ["--fs-24", "页面标题", "页面大标题（700–800）"],
];

/** 间距尺：--sp-1…--sp-10（4…64），B 皮肤下不再加自定义间距。 */
const SPACING: Array<[string, string, string]> = [
  ["--sp-1", "4px", "图标与文字、标签内衬"],
  ["--sp-2", "8px", "控件内间距、行内分隔"],
  ["--sp-3", "12px", "面板内边距、网格间距"],
  ["--sp-4", "16px", "页面左右留白（--page-gutter）"],
  ["--sp-5", "20px", "页头内边距上缘"],
  ["--sp-6", "24px", "大区块间距"],
  ["--sp-7", "32px", "章节之间的呼吸"],
  ["--sp-8", "40px", "页脚上方"],
  ["--sp-9", "48px", "移动端分节"],
  ["--sp-10", "64px", "桌面端分节"],
];

/** 规则清单：B 皮肤的全部硬约束。 */
const RULES: Array<[string, string]> = [
  ["圆角", "只用 --b-radius = 2px。头像、徽标、面板、按钮一律方角；圆只留给球员头像之外的圆形语义（本皮肤不使用）。"],
  ["描边", "1px 发丝线（--b-line / --b-line-2）划结构，不用投影表达层级；浮层也用 1px 线 + 屏幕底。"],
  ["阴影", "无阴影、无渐变。--sh-* 只在旧页面残留，B 页面不新增。"],
  ["数字", "等宽字体 + font-variant-numeric: tabular-nums；评分两位小数，时间带 ′。"],
  ["kicker", "10px / 800 / letter-spacing .16em / 大写；前面用 <b> 标章节号（CH 07），用 · 分隔。"],
  ["颜色纪律", "荧光青 = 交互与主强调；数据绿 = 正值；酒红仅直播与错误。同一屏最多两个色相。"],
  ["动效", "只动 transform / opacity，时长 120–240ms，缓动 --ease-out；prefers-reduced-motion 时关闭。"],
  ["悬停", "行/卡片换 --b-surface-2 底；键换描边为荧光青；不缩放（B 皮肤不用 scale）。"],
];

/** 组件样例里的键。 */
const BUTTONS: Array<[string, string]> = [
  ["b2-spec-btn", "默认键"],
  ["b2-spec-btn is-primary", "主键（荧光青实底）"],
  ["b2-spec-btn is-ghost", "幽灵键（只留描边）"],
  ["b2-spec-btn is-danger", "危险键（酒红描边）"],
];

/* -------------------------------- 小组件 -------------------------------- */

function Section({
  no,
  title,
  sub,
  children,
}: {
  no: string;
  title: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="b2-spec-sec">
      <div className="b2-spec-sec-head">
        <span className="b2-spec-kicker">
          <b>{no}</b> · {title}
        </span>
        {sub ? <span className="b2-spec-sec-sub">{sub}</span> : null}
      </div>
      <div className="b2-spec-sec-body">{children}</div>
    </section>
  );
}

/** 色板格：色块直接用变量填，验证明暗两套都成立。 */
function Swatch({ token, use, note, kind }: {
  token: string;
  use?: string;
  note?: string;
  kind: "surface" | "semantic";
}) {
  const chip =
    kind === "semantic" ? `b2-spec-chip b2-spec-chip-${token.replace("--b-", "")}` : "b2-spec-chip";
  return (
    <div className="b2-spec-swatch">
      <span className={chip} style={{ background: `var(${token})` }} aria-hidden />
      <span className="b2-spec-swatch-name">{token}</span>
      {use ? <span className="b2-spec-swatch-use">{use}</span> : null}
      {note ? <span className="b2-spec-swatch-note">{note}</span> : null}
    </div>
  );
}

/* --------------------------------- 页面 ---------------------------------- */

export default function DesignSpecPage() {
  const surfaces = SURFACES;
  const semantic = SEMANTIC;

  return (
    <div className="fm-page b2-spec">
      <header className="b2-ph">
        <div className="b2-ph-main">
          <p className="b2-ph-kicker">
            <b>CH 00</b>
            <span aria-hidden>·</span>
            <i>看台 THE STAND</i>
          </p>
          <h1>设计规格手册</h1>
          <p className="b2-ph-sub">
            B「控制台」皮肤的全部令牌与组件规格。所有取值定义在 <code>app/b-console.css</code> 与{" "}
            <code>app/globals.css</code>，组件只引用变量；本页是内部参考页，只展示、不新增设计。
          </p>
        </div>
        <div className="b2-ph-kpis">
          <div className="b2-ph-kpi">
            <small>令牌组</small>
            <strong>04</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>字号档</small>
            <strong>08</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>间距档</small>
            <strong>10</strong>
          </div>
          <div className="b2-ph-kpi">
            <small>圆角</small>
            <strong>2PX</strong>
          </div>
        </div>
      </header>

      <Section no="01" title="表面与线条" sub="机柜底 / 面板 / 屏幕底 / 发丝线">
        <div className="b2-spec-grid">
          {surfaces.map(([token, use, note]) => (
            <Swatch key={token} token={token} use={use} note={note} kind="surface" />
          ))}
        </div>
        <p className="b2-spec-note">
          层次靠「底色差一档 + 1px 线」建立，不叠加阴影；面板之间用 --b-line 直接拼接，方角接缝。
        </p>
      </Section>

      <Section no="02" title="语义色" sub="荧光青 / 数据绿 / 酒红的分工">
        <div className="b2-spec-grid">
          {semantic.map(([token, name, chipLabel, note]) => (
            <Swatch
              key={token}
              token={token}
              use={`${name} · ${chipLabel}`}
              note={note}
              kind="semantic"
            />
          ))}
        </div>
        <div className="b2-spec-legend">
          <span className="b2-spec-tag">交互 = 荧光青</span>
          <span className="b2-spec-tag is-data">正向数据 = 数据绿</span>
          <span className="b2-spec-tag is-live">直播 / 错误 = 酒红</span>
        </div>
        <p className="b2-spec-note">
          酒红只出现在直播标记与错误信息里；「右侧更优」「负值」在 B 皮肤下改用数据绿与弱文字，不再借用酒红。
        </p>
      </Section>

      <Section no="03" title="字号阶梯" sub="只允许 8 档">
        <div className="b2-spec-type">
          {TYPE_SCALE.map(([token, role, usage]) => (
            <div key={token} className="b2-spec-type-row">
              <span className="b2-spec-type-sample" style={{ fontSize: `var(${token})` }}>
                看台 The Stand 42
              </span>
              <span className="b2-spec-type-token">{token}</span>
              <span className="b2-spec-type-role">{role}</span>
              <span className="b2-spec-type-use">{usage}</span>
            </div>
          ))}
        </div>
        <p className="b2-spec-note">
          字号写成 <code>var(--fs-N)</code>（globals.css 里是 calc(Npx × --fm-fs)），跟随「外观 → 字号」整体缩放；不写 13px 这类散值。
        </p>
      </Section>

      <Section no="04" title="间距尺" sub="--sp-1 … --sp-10">
        <div className="b2-spec-ruler">
          {SPACING.map(([token, px, use]) => (
            <div key={token} className="b2-spec-ruler-row">
              <span className="b2-spec-ruler-token">{token}</span>
              <span className="b2-spec-ruler-bar" style={{ width: `var(${token})` }} aria-hidden />
              <span className="b2-spec-ruler-px">{px}</span>
              <span className="b2-spec-ruler-use">{use}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section no="05" title="圆角 / 描边 / 数字" sub="B 皮肤的三条硬规则">
        <div className="b2-spec-samples">
          <div className="b2-spec-sample">
            <span className="b2-spec-sample-label">圆角 2px</span>
            <span className="b2-spec-box" aria-hidden />
            <p className="b2-spec-sample-note">
              面板、按钮、头像框一律 var(--b-radius)；不用圆胶囊、不用大圆角。
            </p>
          </div>
          <div className="b2-spec-sample">
            <span className="b2-spec-sample-label">1px 发丝线</span>
            <span className="b2-spec-box is-line" aria-hidden />
            <p className="b2-spec-sample-note">
              结构由 1px 线划分（--b-line / --b-line-2），不使用投影或渐变。
            </p>
          </div>
          <div className="b2-spec-sample">
            <span className="b2-spec-sample-label">等宽数字</span>
            <span className="b2-spec-nums">
              7.59 <span>′</span> 980 <span>′</span> 42
            </span>
            <p className="b2-spec-sample-note">
              数字用等宽字体 + tabular-nums，评分保留两位小数，时间带 ′。
            </p>
          </div>
        </div>
      </Section>

      <Section no="06" title="组件样例" sub="按钮 / 输入 / 面板 / 标签">
        <div className="b2-spec-demo">
          <span className="b2-spec-kicker">BUTTON</span>
          <div className="b2-spec-demo-row">
            {BUTTONS.map(([cls, label]) => (
              <span key={cls} className={cls}>
                {label}
              </span>
            ))}
            <span className="b2-spec-btn is-disabled">禁用</span>
          </div>
        </div>

        <div className="b2-spec-demo">
          <span className="b2-spec-kicker">INPUT</span>
          <div className="b2-spec-demo-row">
            <label className="b2-spec-field">
              <span className="b2-spec-field-label">球员搜索</span>
              <span className="b2-spec-input">
                <input
                  readOnly
                  placeholder="比如：萨卡"
                  aria-label="示例输入框（只读）"
                  className="b2-spec-input-el"
                />
              </span>
            </label>
            <label className="b2-spec-field">
              <span className="b2-spec-field-label">焦点态</span>
              <span className="b2-spec-input is-focus">
                <input
                  readOnly
                  placeholder="键盘焦点环 = 1px 荧光青内描边"
                  aria-label="示例焦点态输入框（只读）"
                  className="b2-spec-input-el"
                />
              </span>
            </label>
          </div>
          <p className="b2-spec-note">
            输入外壳 36px 高、2px 方角、--b-screen 底；聚焦时 1px 荧光青内描边（不是 4px 光晕）。
          </p>
        </div>

        <div className="b2-spec-demo">
          <span className="b2-spec-kicker">PANEL / TAG</span>
          <div className="b2-spec-panel">
            <div className="b2-spec-panel-head">
              <span className="b2-spec-kicker">
                <b>PANEL</b> · 面板头
              </span>
              <span className="b2-spec-tag">34px</span>
            </div>
            <div className="b2-spec-panel-body">
              <div className="b2-spec-kv">
                <span>进球</span>
                <strong>09</strong>
              </div>
              <div className="b2-spec-kv">
                <span>xG</span>
                <strong>8.09</strong>
              </div>
              <div className="b2-spec-kv">
                <span>评分</span>
                <strong className="is-data">7.59</strong>
              </div>
            </div>
          </div>
          <div className="b2-spec-demo-row">
            <span className="b2-spec-tag">中性标签</span>
            <span className="b2-spec-tag is-accent">荧光青</span>
            <span className="b2-spec-tag is-data">数据绿</span>
            <span className="b2-spec-tag is-live">酒红（仅直播）</span>
            <span className="b2-spec-tag is-mono">CH 07</span>
          </div>
        </div>

        <div className="b2-spec-demo">
          <span className="b2-spec-kicker">BAR / ROW</span>
          <div className="b2-spec-bar" aria-hidden>
            <span style={{ width: "62%" }} />
            <span />
          </div>
          <div className="b2-spec-row">
            <span className="b2-spec-row-a">厄德高</span>
            <span className="b2-spec-row-mid">射门</span>
            <span className="b2-spec-row-b">萨卡</span>
          </div>
          <p className="b2-spec-note">
            对比条按两侧数值占比绘制：左段荧光青、右段数据绿；行悬停换 --b-surface-2 底。
          </p>
        </div>
      </Section>

      <Section no="07" title="规则清单" sub="照做即可，不必再讨论">
        <ul className="b2-spec-rules">
          {RULES.map(([k, v], i) => (
            <li key={k} className="b2-spec-rule">
              <span className="b2-spec-rule-n" aria-hidden>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="b2-spec-rule-t">{k}</span>
              <span className="b2-spec-rule-d">{v}</span>
            </li>
          ))}
        </ul>
      </Section>

      <p className="b2-spec-foot">
        内部参考页 · 令牌与类名以 app/b-console.css、app/globals.css 为准；改动设计先改令牌，再改页面。
      </p>
    </div>
  );
}
