#!/usr/bin/env node
/**
 * 清理 players.zh_name 里被欧美音译器硬译出来的「拼音乱码」。
 *
 * 背景：上游 FotMob 对没有中文词条的中国球员/教练返回汉语拼音（如 "Shuai Pei"、
 * "Xu Haoyang"）。旧版 lib/zhPlayers.ts 在词典未命中时直接走 translitName()，
 * 把这些拼音当欧洲名逐音节硬译，于是 `players.zh_name` 里写作「舒阿伊·佩」
 * 「克斯乌·哈奥扬」「兹杭·吉亚明」等。lib/zhPlayers.ts 现在有拼音守卫
 * （isPinyinName），新入库不会再写这种值；本脚本负责把**历史脏缓存**清掉：
 * 命中「拼音名字 + zh_name 是乱码特征」时，把 zh_name 改回上游拉丁原名
 * （拼音本身可读，且与页面现在的展示一致）。
 *
 * 用法（项目根目录执行，Node 22+，需要 node:sqlite）：
 *   node scripts/fix-pinyin-player-names.mjs                 # 正式清理全部命中
 *   node scripts/fix-pinyin-player-names.mjs --dry           # 只看统计和样例，不写库
 *   node scripts/fix-pinyin-player-names.mjs --dry --limit=300   # 最多处理 300 条命中
 *   node scripts/fix-pinyin-player-names.mjs --db=/path/to/onefootball.db
 *
 * 参数：
 *   --db=<path>   数据库路径，默认 <repo>/.data/onefootball.db
 *   --dry         只扫描 + 打印，不写库
 *   --limit=<n>   最多处理前 n 条命中（灰度用）；扫描/统计仍按全表
 *
 * 注意：本文件是 .mjs（服务器上 `node scripts/...` 直接跑、不依赖 tsx），
 * 不能 import TypeScript，所以下面的拼音判定是从 lib/zhPlayers.ts 复制的**纯字符串逻辑**。
 * ⚠️ 同步位置：lib/zhPlayers.ts 里的 PINYIN_SYLLABLES / CHINESE_SURNAMES /
 * NON_PINYIN_PARTICLES / NON_PINYIN_GIVEN_NAMES / minSyllableCount / isGivenNamePart /
 * isPinyinName。改动其中任何一处，请同步另一处。
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

// ─────────────────────────────────────────────────────────────────────────────
// 以下拼音判定逻辑与 lib/zhPlayers.ts 保持一致（见上方同步说明）。
// ─────────────────────────────────────────────────────────────────────────────

/** 合法拼音音节（不带声调；含 lv/lyu/nv 等 ü 的 ASCII 写法）。 */
const PINYIN_SYLLABLES = new Set(
  `
a ai an ang ao
ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo
da dai dan dang dao de dei deng di dia dian diao die ding diu dong dou du duan dui dun duo
e ei en eng er
fa fan fang fei fen feng fo fou fu
ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
ka kai kan kang kao ke ken keng kong kou ku kua kuai kuan kuang kui kun kuo
la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun luo lv lve lyu
ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue nuo nv nve
o ou
pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo
ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
wa wai wan wang wei wen weng wo wu
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo
  `
    .trim()
    .split(/\s+/),
);

/** 常见中文姓氏拼音（含复姓）。上游词序不稳定，姓可能在第一段，也可能在最后一段。 */
const CHINESE_SURNAMES = new Set(
  `
an ba bai bao bi bian bu
cai cao cen chai chang che chen cheng chi chu cui
dai dan deng di diao ding dong dou du duan
fan fang fei feng fu
gan gao ge geng gong gou gu guan guang guo
han hao he hou hu hua huai huan huang hui huo
ji jia jian jiang jiao jin jing ju
kan kang ke kong ku kuai kuang kui
lai lan lang lao lei leng li lian liang liao lin ling liu long lou lu luo lv lyu
ma mai man mao mei meng mi miao min ming mo mou mu
ni nie ning niu nong nu
ou
pan pang pei peng pi piao ping
qi qian qiao qin qiu qu quan que
ran rao ren rong ruan
sha shan shang shao she shen sheng shi shou shu shuai shuang shui si song su sun suo
tan tang tao teng tian tong tu
wan wang wei wen weng wu
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
yan yang yao ye yi yin ying yong you yu yuan yue yun
zang zeng zhai zhan zhang zhao zhen zheng zhi zhong zhou zhu zhuang zhuo zi zong zou zu zuo
dongfang gongsun huangfu murong ouyang shangguan sima xiahou yuchi zhuge
  `
    .trim()
    .split(/\s+/),
);

/** 明显是欧美姓名成分的音节（西/法/葡/荷语介词与后缀）。 */
const NON_PINYIN_PARTICLES = new Set([
  "abd",
  "abdul",
  "abu",
  "bou",
  "das",
  "de",
  "dei",
  "del",
  "della",
  "delle",
  "den",
  "der",
  "dos",
  "ibn",
  "ii",
  "iii",
  "iv",
  "jr",
  "junior",
  "mac",
  "mc",
  "ould",
  "sr",
  "st",
  "ten",
  "ter",
  "van",
  "von",
]);

/** 常见英文名（同时也是合法拼音音节）：出现在「名字」位置时不做守卫。 */
const NON_PINYIN_GIVEN_NAMES = new Set(["ben"]);

/** 一个 token 最少能切成几个拼音音节；切不出来返回 -1。 */
function minSyllableCount(token) {
  const length = token.length;
  const inf = Number.POSITIVE_INFINITY;
  const dp = new Array(length + 1).fill(inf);
  dp[0] = 0;
  for (let end = 1; end <= length; end++) {
    // 最长拼音音节是 6 个字母（zhuang/shuang/chuang）。
    for (let start = Math.max(0, end - 6); start < end; start++) {
      if (dp[start] + 1 >= dp[end]) continue;
      if (PINYIN_SYLLABLES.has(token.slice(start, end))) dp[end] = dp[start] + 1;
    }
  }
  return Number.isFinite(dp[length]) ? dp[length] : -1;
}

/** 各段是否都像拼音名字（1~2 个音节、总音节不超过 3，排除 4 音节的欧美名）。 */
function isGivenNamePart(syllableCounts, tokens) {
  if (syllableCounts.length === 0 || syllableCounts.length > 2) return false;
  let total = 0;
  for (let i = 0; i < syllableCounts.length; i++) {
    const count = syllableCounts[i];
    if (count < 1 || count > 2) return false;
    if (NON_PINYIN_GIVEN_NAMES.has(tokens[i])) return false;
    total += count;
  }
  return total <= 3;
}

/** 判断是否汉语拼音名字（与 lib/zhPlayers.ts 的 isPinyinName 相同）。 */
function isPinyinName(name) {
  if (!name) return false;
  const trimmed = name.trim();
  if (!/^[A-Za-z][A-Za-z ]*$/.test(trimmed)) return false;

  const tokens = trimmed.toLowerCase().split(/\s+/);
  if (tokens.length < 2 || tokens.length > 3) return false;

  const syllableCounts = [];
  for (const token of tokens) {
    if (token.length < 2 || NON_PINYIN_PARTICLES.has(token)) return false;
    const count = minSyllableCount(token);
    if (count < 1) return false;
    syllableCounts.push(count);
  }

  const surnameFirst =
    CHINESE_SURNAMES.has(tokens[0]) &&
    isGivenNamePart(syllableCounts.slice(1), tokens.slice(1));
  const surnameLast =
    CHINESE_SURNAMES.has(tokens[tokens.length - 1]) &&
    isGivenNamePart(syllableCounts.slice(0, -1), tokens.slice(0, -1));
  return surnameFirst || surnameLast;
}

// ─────────────────────────────────────────────────────────────────────────────
// 脏缓存特征
// ─────────────────────────────────────────────────────────────────────────────

/**
 * zh_name 命中所属特征才算「音译乱码」，避免误改正确的词典中文名
 * （例："Xiangxin Wei" 的 zh_name 是词典值「魏祥鑫」，必须保留）。
 *
 * 主要特征是间隔号「·」：translitName 会把拼音拆成「名·姓」硬译，
 * 而中文姓名（词典/媒体译名）不会带间隔号；全库 511 条脏 zh_name 中 510 条含「·」。
 * 后面一组多字音译音节簇是兜底，覆盖没带间隔号的少数情况（如 "Di Gao"→「迪加奥」）。
 */
const GARBAGE_ZH_PATTERN =
  /·|克斯|兹杭|兹希|兹亨|兹哈|兹胡|兹赫|兹汉|兹海|舒阿|利乌|君哈奥|吉亚|哈奥|亚恩|克伊|卡奥|库伊|库奥|卢奥|巴奥|古奥|加奥|查奥|沙奥|夸恩|蒂亚|迪亚|鲁伊|谢伊|斯伊|胡阿|尤阿|阿伊|埃·|·埃/;

// ─────────────────────────────────────────────────────────────────────────────
// CLI
// ─────────────────────────────────────────────────────────────────────────────

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = "scripts/fix-pinyin-player-names.mjs";

function usage() {
  console.log(`用法: node ${SCRIPT} [--db=<path>] [--dry] [--limit=<n>]

  --db=<path>   数据库路径（默认 ${join(ROOT, ".data", "onefootball.db")}）
  --dry         只扫描并打印统计/样例，不写库
  --limit=<n>   最多处理前 n 条命中（灰度用），默认不限制
  -h, --help    显示本帮助`);
}

function parseArgs(argv) {
  const options = { db: join(ROOT, ".data", "onefootball.db"), dry: false, limit: Infinity };
  for (const arg of argv) {
    if (arg === "--dry") {
      options.dry = true;
    } else if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    } else if (arg.startsWith("--db=")) {
      const value = arg.slice("--db=".length).trim();
      if (!value) throw new Error("--db= 后面需要数据库路径");
      options.db = resolve(process.cwd(), value);
    } else if (arg.startsWith("--limit=")) {
      const value = arg.slice("--limit=".length).trim();
      if (!/^\d+$/.test(value) || Number(value) < 1) {
        throw new Error(`--limit 需要正整数，收到: ${value}`);
      }
      options.limit = Number(value);
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`✖ ${error.message}\n`);
    usage();
    process.exit(1);
  }

  if (!existsSync(options.db)) {
    console.error(`✖ 数据库不存在: ${options.db}`);
    process.exit(1);
  }

  const db = new DatabaseSync(options.db, options.dry ? { readOnly: true } : {});

  try {
    const hasPlayers = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'players'")
      .get();
    if (!hasPlayers) {
      console.error(`✖ ${options.db} 里没有 players 表`);
      process.exit(1);
    }

    const rows = db
      .prepare(
        "SELECT id, name, zh_name FROM players WHERE name IS NOT NULL AND trim(name) <> '' ORDER BY id",
      )
      .all();

    const hits = [];
    for (const row of rows) {
      if (!row.zh_name) continue;
      if (!GARBAGE_ZH_PATTERN.test(row.zh_name)) continue;
      if (!isPinyinName(row.name)) continue;
      hits.push({ id: row.id, name: row.name, oldZh: row.zh_name });
    }

    const targets = hits.slice(0, options.limit);

    console.log(`数据库: ${options.db}`);
    console.log(`模式: ${options.dry ? "dry-run（只读，不写库）" : "写入"}`);
    console.log(`扫描 players: ${rows.length} 行`);
    console.log(`拼音名字命中: ${rows.filter((row) => row.name && isPinyinName(row.name)).length} 条`);
    console.log(`乱码 zh_name 命中: ${hits.length} 条`);
    console.log(`本次处理: ${targets.length} 条${options.limit !== Infinity ? `（--limit=${options.limit}）` : ""}`);
    console.log("");

    if (targets.length > 0) {
      console.log(`样例（最多 20 条，旧 zh_name → 新 zh_name）:`);
      for (const hit of targets.slice(0, 20)) {
        console.log(`  #${hit.id}  ${hit.name}  |  ${hit.oldZh}  →  ${hit.name}`);
      }
      console.log("");
    }

    let updated = 0;
    if (targets.length > 0 && !options.dry) {
      const update = db.prepare("UPDATE players SET zh_name = ? WHERE id = ?");
      // 不更新 updated_at：它表示上游数据刷新时间（同步/排序会用到），
      // zh_name 是派生缓存，改它不影响 ingest 的 COALESCE 回填逻辑。
      db.exec("BEGIN");
      try {
        for (const hit of targets) {
          updated += update.run(hit.name, hit.id).changes;
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }

    if (options.dry) {
      console.log(`dry-run: 将更新 ${targets.length} 条（未写库）`);
    } else {
      console.log(`已更新: ${updated} 条（应为 ${targets.length}）`);
      const remaining = hits.length - updated;
      if (remaining > 0) {
        console.log(`剩余未处理: ${remaining} 条${options.limit !== Infinity ? "（受 --limit 限制）" : ""}`);
      }
    }
  } finally {
    db.close();
  }
}

main();
