/**
 * 确定性拉丁字母人名音译（客户端可用，无依赖）。
 *
 * 词典（lib/zhPlayers.ts 的 ZH_PLAYERS）优先；词典未命中时由本文件兜底。
 * 目标是“可读、接近中文媒体叫法”，不做语言学精确转写：
 *   - 先 fold：小写、去重音/特殊字母、统一葡萄牙语鼻化元音；
 *   - 再用按语言覆盖的最长匹配音节表逐段拼接；
 *   - 名字分段：空格用 `·` 连接，连字符各段也用 `·` 连接，介词/助词与后一段连写；
 *   - 约 360 条 OVERRIDES 修正高频错译/常见首名，不收录五大联赛大词典。
 */

/* ---------------- folding & language detection ---------------- */
function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/ão/g, "ang")
    .replace(/ãe/g, "aing")
    .replace(/õe/g, "oing")
    .replace(/ñ/g, "ny")
    .replace(/ç/g, "q")
    .replace(/ş/g, "x")
    .replace(/ğ/g, "")
    .replace(/ı/g, "i")
    .replace(/ø/g, "oe")
    .replace(/å/g, "o")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ß/g, "ss")
    .replace(/ł/g, "w")
    .replace(/đ|ð/g, "d")
    .replace(/þ/g, "th")
    .replace(/č|ć/g, "ch")
    .replace(/š/g, "sh")
    .replace(/ž/g, "zh")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}
function isVowel(c: string): boolean { return "aeiouy".includes(c); }

const AR_TOKENS = new Set("mohamed mohammed muhammad mohammad ahmed ahmad ali omar youssef yusuf ibrahim khalid said hamza bilal karim amir samir nasser salem salah hassan hussein husain abdallah abdullah abdellah abdel abdelkader abdelhamid abdelrahman zakaria zaki anouar anwar yassine yassin yacine amine imad issam hicham rachid reda sofiane sofyan soufiane mehdi mahdi nabil nassim fouad othmane othman osmane ismail mustapha moustapha riad riyad walid waleed yahya ayoub idriss idrissa driss hamid hachem houcine hocine".split(/\s+/));
const AFR_TOKENS = new Set("moussa mamadou mouhamed mouhamadou habibou daouda ibrahima abdoulaye abdou ousmane oumar oumou sekou lassine lassana sadio salif souleymane souleyman cheikh babacar papisse pape mame koffi kouadio yao kouassi konan amadou amara mamady oumarou issa issoufou adama alassane boubacar mahamadou modibo soumaila tiecoura yacouba drissa siaka seydou mory fode kekuta".split(/\s+/));
const FIRST_LANG: Record<string, Set<string>> = {
  nl: new Set("davy daley youri maarten owen jurrien jeremy jorthy".split(" ")),
  fr: new Set("jean pierre claude andre michel antoine theo rayan rayane adrien julien olivier gabriel emmanuel sebastien christophe stephane philippe frederic laurent thierry didier mathieu nicolas maxime alexandre benjamin samuel louis hugo lucas enzo nathan yanis noah".split(" ")),
  es: new Set("sergio javier miguel angel adrian marcos carlos diego juan jose manuel daniel alejandro pablo alvaro raul ruben ivan oscar aitor iker unai mikel ander eneko javi nacho gonzalo rodrigo fernando alberto antonio francisco joaquin cristian cesar".split(" ")),
  pt: new Set("joao joão pedro lucas gabriel rafael thiago tiago bruno andre carlos diego fabio felipe gustavo leonardo marcos matheus miguel paulo ricardo roberto rodrigo sergio vinicius afonso duarte goncalo guilherme henrique jorge lourenco nuno rui vasco".split(" ")),
  de: new Set("leon lukas jonas felix maximilian moritz niklas tim jan florian tobias sebastian fabian dominik simon daniel david michael andreas stefan thomas philipp alexander christian martin julian marco marc erik sven lars jannik nico timo".split(" ")),
  it: new Set("marco luca matteo andrea alessandro lorenzo davide simone federico gabriele riccardo tommaso francesco antonio giuseppe giovanni stefano nicola pietro salvatore vincenzo emanuele fabio massimo alberto roberto daniele enrico paolo sergio".split(" ")),
  nordic: new Set("erling kasper victor viktor magnus emil anders frederik gustav henrik jakob jascha joakim jonas karl linus mads mikael nils oskar oscar rasmus sander sebastian simon sofus storm sven thor tobias valdemar viggo".split(" ")),
  slavic: new Set("luka marko nikola stefan milan ivan petar jovan filip tomas jakub kamil piotr wojciech pawel mateusz lukasz michal adam daniel jan martin david ondrej vojtech patrik robert marek roman sergej aleksandar".split(" ")),
  tr: new Set("hakan ilkay emre mehmet mustafa ahmet burak can cem deniz efe emir eren furkan gokhan halil ismail kerem kaan mert onur omer ozan serkan suat tolga ugur umut volkan yusuf".split(" ")),
};
function detectLang(tokens: string[]): string {
  const raw = tokens.join(" ");
  const folded = tokens.map(fold);
  const last = folded[folded.length - 1].replace(/-/g, "");
  const first = folded[0];
  if (/[ñ]/.test(raw)) return "es";
  if (/[ãõ]/.test(raw)) return "pt";
  if (/[øåæ]/.test(raw)) return "nordic";
  if (/[łżźśćń]/.test(raw)) return "slavic";
  if (/[čšžćđ]/.test(raw)) return "slavic";
  if (/[ışğ]/.test(raw)) return "tr";
  if (/[ß]/.test(raw)) return "de";
  if (/[œ]/.test(raw)) return "fr";
  if (/(^| )(van|von|der|den|ter|ten)( |$)/.test(raw.toLowerCase())) return "nl";
  if (/(^| )(al|el|bin|ibn|abd|abdul|abu)( |$)/.test(raw.toLowerCase())) return "ar";
  // strong surname patterns first
  if (/(dijk|dyk|veld|laan|huis|stra|bergh|burg|bos|sma|straat)$/.test(last)) return "nl";
  if (/(sson|gaard|gård|ström|strom|qvist|kvist|dahl|lund|holm|sund|nes|vik)$/.test(last)) return "nordic";
  if (/(ić|vić|ević|ović|ski|sky|ska|cki|czyk|wicz|czak|enko|sz|cz|rz)$/.test(last)) return "slavic";
  if (/(inho|inha|eiro|eira|ão|ães|oes)$/.test(last)) return "pt";
  if (/(ez|az|ado|ido|ero|era|illo|illa|iño|iña)$/.test(last)) return "es";
  if (/(eau|eux|oux|ault|aud|ier|ien|ard|ille|et|ot)$/.test(last)) return "fr";
  if (/(ini|etti|ucci|one|ello|aldi|azzi|ano|ito|ieri|aglia)$/.test(last)) return "it";
  if (/(mann|burg|stein|stadt|feld|wald|hoff|bauer|meier|schmidt|schneider|fischer|weber|wagner|becker|schulz|koch|richter|klein|wolf|braun|lehmann)$/.test(last)) return "de";
  if (/(aa|ee|oo|uu|ij)/.test(last)) return "nl";
  // first-name hints
  for (const [lang, set] of Object.entries(FIRST_LANG)) if (set.has(first)) return lang;
  if (AR_TOKENS.has(first) || AR_TOKENS.has(last)) return "ar";
  if (AFR_TOKENS.has(first)) return "en";
  return "en";
}

/* ---------------- tables ---------------- */
const ONSETS: string[] = ["", "b", "p", "m", "f", "d", "t", "n", "l", "g", "k", "h", "j", "ch", "sh", "s", "z", "r", "v", "y", "w", "c"];
const CV: Record<string, string> = {
  "": "阿埃伊奥乌", b: "巴贝比博布", p: "帕佩皮波普", m: "马梅米莫穆", f: "法费菲福富",
  d: "达德迪多杜", t: "塔特蒂托图", n: "纳内尼诺努", l: "拉莱利洛卢", g: "加格吉戈古",
  k: "卡凯基科库", h: "哈赫希霍胡", j: "贾杰吉乔朱", ch: "查切奇乔丘", sh: "沙谢希肖舒",
  s: "萨塞西索苏", z: "扎泽齐佐祖", r: "拉雷里罗鲁", v: "瓦韦维沃武", y: "亚耶伊约尤", w: "瓦韦威沃伍",
  c: "卡塞西科库",
};
const N: Record<string, string> = {
  a: "安班潘曼凡丹坦南兰甘坎汉詹钱尚桑赞兰万扬万坎",
  e: "恩本彭门芬登滕嫩伦根肯亨詹琴申森曾伦文延温森",
  i: "因宾平明芬丁廷宁林金金欣金钦辛辛津林温因温辛",
  o: "昂邦蓬蒙丰东通农隆贡孔洪琼琼雄松宗龙冯永翁孔",
  u: "温本蓬蒙丰敦通嫩伦贡昆洪君春顺孙尊伦文云温昆",
};
const NG: Record<string, string> = {
  a: "昂邦庞芒方当唐南朗冈康杭詹昌尚桑臧朗旺扬王康",
  e: "恩本彭蒙冯登滕嫩伦根肯亨詹曾申森曾伦翁延翁曾",
  i: "英宾平明芬丁廷宁林金金欣金钦辛辛津林温英温辛",
  o: "翁邦蓬蒙丰东通农隆贡孔洪琼琼雄松宗龙冯永翁孔",
  u: "翁本蓬蒙丰敦通嫩伦贡昆洪君春顺孙尊伦文云翁孔",
};
const DIPH: Record<string, string[]> = {
  ai: "艾,拜,派,迈,法伊,戴,泰,奈,莱,盖,凯,海,贾伊,柴,沙伊,赛,宰,赖,瓦伊,亚伊,怀,凯".split(","),
  ei: "埃,贝,佩,梅,费,德伊,特伊,内,雷,盖伊,凯,黑,杰伊,切伊,谢伊,塞,泽伊,雷,维,耶伊,韦,塞".split(","),
  au: "奥,鲍,保,毛,福,道,陶,瑙,劳,高,考,豪,乔,曹,绍,绍,曹,劳,沃,尧,沃,考".split(","),
  ou: "欧,博,波,莫,福,杜,图,努,卢,古,库,胡,朱,丘,舒,苏,祖,鲁,沃,尤,沃,库".split(","),
  oi: "奥伊,博伊,波伊,莫伊,福伊,多伊,托伊,诺伊,洛伊,戈伊,科伊,霍伊,乔伊,乔伊,肖伊,索伊,佐伊,罗伊,沃伊,约伊,沃伊,科伊".split(","),
  eu: "厄,伯,珀,默,弗,德,特,讷,勒,格,克,赫,热,舍,舍,瑟,泽,雷,弗,耶,韦,克".split(","),
};
const RIME_TAIL: Record<string, string> = { ia: "亚", io: "奥", iu: "乌", ua: "阿", ue: "埃", uo: "奥", ui: "伊" };
const CHAR: Record<string, string> = { a: "阿", b: "布", c: "克", d: "德", e: "埃", f: "夫", g: "格", h: "赫", i: "伊", j: "杰", k: "克", l: "尔", m: "姆", n: "恩", o: "奥", p: "普", q: "克", r: "尔", s: "斯", t: "特", u: "乌", v: "夫", w: "沃", x: "克斯", y: "伊", z: "兹" };

function guardNasal(w: string, j: number): boolean {
  const c = w[j];
  return !c || !isVowel(c);
}
function guardClosed(w: string, j: number): boolean {
  const c = w[j];
  return !c || !isVowel(c);
}
type RuleGuard = (w: string, j: number) => boolean;
type LangRule = [src: string, dst: string, guard?: RuleGuard];
type Rule = { src: string; dst: string; guard?: RuleGuard };
function mk(src: string, dst: string, guard?: RuleGuard): Rule { return { src, dst, guard }; }

const BASE: Rule[] = [];
for (let oi = 0; oi < ONSETS.length; oi++) {
  const o = ONSETS[oi];
  for (let vi = 0; vi < 5; vi++) BASE.push(mk(o + "aeiou"[vi], CV[o][vi]));
}
for (const [table, coda] of [[N, "n"], [NG, "ng"]] as [Record<string, string>, string][]) {
  for (let vi = 0; vi < 5; vi++) {
    const v = "aeiou"[vi];
    for (let oi = 0; oi < ONSETS.length; oi++) BASE.push(mk(ONSETS[oi] + v + coda, table[v][oi], guardNasal));
  }
}
for (const [rime, row] of Object.entries(DIPH)) {
  for (let oi = 0; oi < ONSETS.length; oi++) BASE.push(mk(ONSETS[oi] + rime, row[oi]));
}
for (const [rime, tail] of Object.entries(RIME_TAIL)) {
  for (let oi = 0; oi < ONSETS.length; oi++) {
    const o = ONSETS[oi];
    const i = "aeiou".indexOf(rime[0]);
    BASE.push(mk(o + rime, CV[o][i] + tail));
    BASE.push(mk(o + rime + "n", CV[o][i] + tail + "恩", guardNasal));
    BASE.push(mk(o + rime + "ng", CV[o][i] + tail + "恩", guardNasal));
  }
}
for (const d of ["bb", "cc", "dd", "ff", "gg", "ll", "mm", "nn", "pp", "rr", "ss", "tt", "vv", "zz"]) {
  const dst = { bb: "布", cc: "克", dd: "德", ff: "夫", gg: "格", ll: "尔", mm: "姆", nn: "恩", pp: "普", rr: "尔", ss: "斯", tt: "特", vv: "夫", zz: "兹" }[d]!;
  BASE.push(mk(d, dst, (w, j) => !w[j] || !isVowel(w[j])));
  for (let vi = 0; vi < 5; vi++) BASE.push(mk(d + "aeiou"[vi], CV[d[0]][vi]));
}
const CHUNKS: [string, string][] = [
  ["tsch", "奇"], ["sch", "施"], ["tch", "奇"], ["sh", "什"], ["ch", "奇"], ["ph", "夫"], ["ck", "克"], ["qu", "克"],
  ["gn", "尼"], ["kn", "恩"], ["wr", "尔"],
  ["theo", "特奥"], ["tho", "托"], ["tha", "塔"], ["the", "特"], ["thi", "蒂"], ["thu", "图"], ["thy", "蒂"], ["th", "斯"],
  ["phi", "菲"], ["phe", "费"], ["pha", "法"], ["pho", "福"], ["phu", "富"],
  ["qua", "夸"], ["que", "克"], ["qui", "基"], ["quo", "科"],
  ["gua", "瓜"], ["gue", "格"], ["gui", "吉"], ["guo", "戈"],
  ["cka", "卡"], ["cke", "克"], ["cki", "基"], ["cko", "科"], ["cku", "库"],
  ["tsi", "齐"], ["tsa", "察"], ["tse", "采"], ["tso", "措"], ["tsu", "楚"], ["ts", "茨"],
  ["ssen", "森"], ["ssan", "桑"], ["ssin", "辛"], ["sson", "松"],
  ["mann", "曼"], ["burg", "堡"], ["berg", "贝格"], ["stein", "施泰因"], ["stadt", "施塔特"], ["feld", "费尔德"], ["wald", "瓦尔德"],
  ["hoff", "霍夫"], ["bauer", "鲍尔"], ["meier", "迈尔"], ["schmidt", "施密特"], ["schneider", "施耐德"],
  ["fischer", "菲舍尔"], ["weber", "韦伯"], ["wagner", "瓦格纳"], ["becker", "贝克"], ["hoffmann", "霍夫曼"], ["schulz", "舒尔茨"],
  ["koch", "科赫"], ["richter", "里希特"], ["klein", "克莱因"], ["wolf", "沃尔夫"], ["neumann", "诺伊曼"],
  ["schwarz", "施瓦茨"], ["zimmermann", "齐默尔曼"], ["braun", "布劳恩"], ["lange", "朗格"], ["lehmann", "莱曼"],
  ["gaard", "高"], ["gård", "高"], ["strøm", "斯特伦"], ["ström", "斯特伦"], ["lund", "伦德"],
  ["holm", "霍尔姆"], ["dahl", "达尔"], ["qvist", "奎斯特"], ["kvist", "奎斯特"],
  ["ović", "奥维奇"], ["ević", "耶维奇"], ["čić", "契奇"], ["vić", "维奇"], ["ić", "伊奇"], ["ski", "斯基"], ["sky", "斯基"],
  ["ska", "斯卡"], ["cki", "茨基"], ["czyk", "奇克"], ["wicz", "维奇"], ["czak", "恰克"], ["enko", "恩科"],
  ["dijk", "戴克"], ["dyk", "戴克"], ["veld", "费尔德"], ["huis", "赫斯"], ["laan", "兰"], ["straat", "斯特拉特"],
  ["tion", "申"], ["sion", "申"], ["ture", "彻"], ["sure", "热"],
  ["son", "森"], ["ton", "顿"], ["ham", "汉姆"], ["ley", "利"], ["ford", "福德"], ["wood", "伍德"],
  ["worth", "沃思"], ["field", "菲尔德"], ["stone", "斯通"], ["bridge", "布里奇"], ["well", "韦尔"], ["shaw", "肖"],
  ["flo", "弗洛"], ["fla", "弗拉"], ["fle", "弗莱"], ["fli", "弗利"], ["flu", "弗卢"],
  ["fro", "弗罗"], ["fra", "弗拉"], ["fre", "弗雷"], ["fri", "弗里"], ["fru", "弗鲁"],
  ["phli", "菲利"], ["phlo", "弗洛"], ["phla", "弗拉"],
  ["fl", "弗"], ["fr", "弗"], ["phl", "弗利"], ["vr", "弗"], ["vl", "弗"],
];
for (const [src, dst] of CHUNKS) {
  const needsGuard = /[aeiouy]/.test(src) && /[bcdfghjklmnpqrstvwxz]$/.test(src);
  BASE.push(mk(src, dst, needsGuard ? guardClosed : undefined));
}
for (const [src, dst] of [["nya", "尼亚"], ["nye", "涅"], ["nyi", "尼"], ["nyo", "尼奥"], ["nyu", "纽"], ["ny", "尼"]] as [string, string][]) BASE.push(mk(src, dst));
const IT: LangRule[] = [
  ["ch", "克"], ["gh", "格"], ["gli", "利"], ["gn", "尼"], ["sce", "谢"], ["sci", "希"], ["sch", "斯"],
  ["ce", "切"], ["ci", "奇"], ["ge", "杰"], ["gi", "吉"], ["che", "凯"], ["chi", "基"], ["ghe", "盖"], ["ghi", "吉"],
  ["zio", "齐奥"], ["zia", "齐亚"], ["zzi", "齐"], ["zza", "扎"], ["zze", "泽"], ["zzo", "佐"], ["zzu", "祖"],
  ["ggio", "焦"], ["ggia", "贾"], ["ggi", "吉"], ["gge", "杰"], ["gg", "格"], ["cc", "克"],
  ["j", "伊"], ["w", "瓦"], ["y", "伊"], ["z", "茨"],
];
const ES: LangRule[] = [
  ["ñ", "尼"], ["ll", "利"], ["rr", "尔"],
  ["lla", "利亚"], ["lle", "耶"], ["lli", "利"], ["llo", "略"], ["llu", "柳"],
  ["rra", "拉"], ["rre", "雷"], ["rri", "里"], ["rro", "罗"], ["rru", "鲁"],
  ["gue", "格"], ["gui", "吉"], ["güe", "圭"], ["güi", "圭"], ["que", "克"], ["qui", "基"],
  ["ge", "赫"], ["gi", "希"], ["ce", "塞"], ["ci", "西"], ["j", "赫"], ["z", "斯"], ["v", "贝"], ["h", ""], ["y", "伊"], ["q", "斯"],
];
const PT: LangRule[] = [
  ["ão", "昂"], ["ãe", "昂"], ["õe", "翁"], ["ç", "斯"], ["ch", "什"], ["x", "什"], ["lh", "利"], ["nh", "尼"],
  ["j", "若"], ["ge", "热"], ["gi", "吉"], ["gue", "格"], ["gui", "吉"], ["que", "克"], ["qui", "基"], ["h", ""], ["v", "维"], ["z", "斯"],
  ["qa", "萨"], ["qe", "塞"], ["qi", "西"], ["qo", "索"], ["qu", "苏"], ["q", "斯"],
  ["inho", "伊尼奥"], ["inha", "伊尼亚"], ["eiro", "埃罗"], ["eira", "埃拉"],
];
const FR: LangRule[] = [
  ["eaux", "奥"], ["eau", "奥"], ["eux", "厄"], ["aux", "奥"], ["ille", "伊"], ["ouille", "乌伊"], ["aille", "艾"], ["euil", "厄伊"],
  ["œu", "厄"], ["eu", "厄"], ["oi", "瓦"], ["ai", "埃"], ["ei", "埃"], ["au", "奥"], ["ou", "乌"], ["ui", "于伊"],
  ["an", "昂"], ["en", "昂"], ["on", "翁"], ["in", "安"], ["ain", "安"], ["ein", "安"], ["un", "安"],
  ["gn", "尼"], ["ch", "什"], ["j", "日"], ["ge", "热"], ["gi", "吉"], ["qu", "克"], ["que", "克"], ["qui", "基"],
  ["h", ""], ["r", "尔"], ["z", "兹"], ["x", "克斯"], ["qa", "萨"], ["qe", "塞"], ["qi", "西"], ["qo", "索"], ["q", "斯"],
];
const DE: LangRule[] = [
  ["tsch", "奇"], ["sch", "施"], ["chs", "克斯"], ["ch", "希"], ["ck", "克"], ["tz", "茨"], ["ei", "艾"], ["eu", "奥伊"], ["äu", "奥伊"],
  ["ie", "伊"], ["aa", "阿"], ["ee", "埃"], ["oo", "奥"], ["au", "奥"], ["ä", "埃"], ["ö", "厄"], ["ü", "于"], ["ß", "斯"],
  ["z", "茨"], ["w", "维"], ["v", "夫"], ["j", "伊"], ["y", "于"], ["r", "尔"], ["th", "特"], ["dt", "特"],
  ["h", "", (w: string, j: number) => isVowel(w[j - 2] || "")],
];
const NL: LangRule[] = [
  ["ij", "埃"], ["oe", "乌"], ["uu", "于"], ["aa", "阿"], ["oo", "奥"], ["ee", "埃"], ["ie", "伊"],
  ["sch", "斯赫"], ["ch", "赫"], ["gh", "赫"], ["th", "特"], ["qu", "克"], ["c", "克"], ["k", "克"], ["j", "伊"],
  ["w", "维"], ["v", "夫"], ["z", "斯"], ["g", "赫"], ["h", "赫"], ["dijk", "戴克"], ["dyk", "戴克"], ["veld", "费尔德"],
  ["berg", "贝赫"], ["burg", "堡"], ["huis", "赫斯"], ["laan", "兰"], ["straat", "斯特拉特"],
];
const NORDIC: LangRule[] = [
  ["kj", "舍"], ["sj", "舍"], ["skj", "舍"], ["tj", "舍"], ["dj", "伊"], ["gj", "伊"], ["hj", "伊"], ["lj", "利"],
  ["ø", "厄"], ["å", "奥"], ["æ", "埃"], ["ö", "厄"], ["ä", "埃"], ["ü", "于"], ["øj", "厄伊"], ["ej", "埃"],
  ["gaard", "高"], ["gård", "高"], ["strøm", "斯特伦"], ["ström", "斯特伦"], ["berg", "贝里"], ["borg", "堡"],
  ["lund", "伦德"], ["holm", "霍尔姆"], ["dahl", "达尔"], ["qvist", "奎斯特"], ["kvist", "奎斯特"], ["sson", "松"], ["sen", "森"], ["son", "松"],
  ["j", "伊"], ["w", "瓦"], ["v", "夫"], ["z", "斯"], ["y", "于"],
];
const SLAVIC: LangRule[] = [
  ["szcz", "什奇"], ["sz", "什"], ["cz", "奇"], ["rz", "日"], ["ż", "日"], ["ź", "日"], ["ś", "希"], ["ć", "奇"], ["ń", "尼"],
  ["ł", "乌"], ["ą", "昂"], ["ę", "恩"], ["ó", "乌"], ["č", "奇"], ["š", "什"], ["ž", "日"], ["đ", "吉"], ["dž", "吉"],
  ["lj", "利"], ["nj", "尼"], ["dj", "吉"], ["tj", "蒂"], ["hj", "希"],
  ["ovich", "奥维奇"], ["evich", "耶维奇"], ["chich", "契奇"], ["shich", "希奇"], ["vich", "维奇"], ["ich", "伊奇"],
  ["ović", "奥维奇"], ["ević", "耶维奇"], ["ić", "伊奇"], ["vić", "维奇"], ["čić", "契奇"], ["šić", "希奇"],
  ["ski", "斯基"], ["sky", "斯基"], ["ska", "斯卡"], ["cki", "茨基"], ["czak", "恰克"], ["czyk", "奇克"], ["wicz", "维奇"], ["enko", "恩科"],
  ["ov", "奥夫"], ["ev", "耶夫"], ["j", "伊"], ["y", "伊"], ["c", "茨"], ["z", "兹"], ["s", "斯"], ["v", "夫"], ["w", "乌"], ["h", "赫"],
];
const TR: LangRule[] = [
  ["c", "吉"], ["q", "奇"], ["x", "什"], ["oe", "厄"], ["ue", "于"], ["j", "日"], ["y", "伊"], ["g", "格"], ["k", "克"],
  ["s", "斯"], ["z", "兹"], ["v", "夫"], ["h", "赫"], ["oğlu", "奥卢"], ["oglu", "奥卢"], ["ci", "吉"], ["cı", "吉"], ["lı", "勒"], ["li", "利"], ["lu", "卢"],
];
const AR: LangRule[] = [
  ["abdul", "阿卜杜勒"], ["abd", "阿卜德"], ["mohamed", "穆罕默德"], ["muhammad", "穆罕默德"], ["mohammed", "穆罕默德"],
  ["ahmed", "艾哈迈德"], ["ahmad", "艾哈迈德"], ["hassan", "哈桑"], ["hussein", "侯赛因"], ["husain", "侯赛因"], ["ali", "阿里"],
  ["omar", "奥马尔"], ["youssef", "优素福"], ["yusuf", "优素福"], ["ibrahim", "易卜拉欣"], ["khalid", "哈立德"], ["said", "赛义德"],
  ["hamza", "哈姆扎"], ["bilal", "比拉勒"], ["karim", "卡里姆"], ["amir", "阿米尔"], ["samir", "萨米尔"], ["nasser", "纳赛尔"],
  ["salem", "萨利姆"], ["salah", "萨拉赫"], ["kh", "赫"], ["gh", "加"], ["dh", "德"], ["th", "斯"], ["sh", "什"], ["ch", "什"], ["q", "克"],
];
const LANG: Record<string, LangRule[]> = { it: IT, es: ES, pt: PT, fr: FR, de: DE, nl: NL, nordic: NORDIC, slavic: SLAVIC, tr: TR, ar: AR };
function rulesFor(lang: string): Rule[] {
  const map = new Map<string, Rule>();
  for (const [src, dst, guard] of LANG[lang] || []) map.set(src, { src, dst, guard });
  for (const r of BASE) if (!map.has(r.src)) map.set(r.src, r);
  return [...map.values()].sort((a, b) => b.src.length - a.src.length);
}
const RULES = new Map<string, Rule[]>();
function rules(lang: string): Rule[] {
  const cached = RULES.get(lang);
  if (cached) return cached;
  const made = rulesFor(lang);
  RULES.set(lang, made);
  return made;
}
function translitWord(word: string, lang: string): string {
  const w = fold(word);
  const rs = rules(lang);
  let out = "", i = 0;
  while (i < w.length) {
    let hit: Rule | null = null;
    for (const r of rs) {
      if (!w.startsWith(r.src, i)) continue;
      if (r.guard && !r.guard(w, i + r.src.length)) continue;
      hit = r;
      break;
    }
    if (hit) { out += hit.dst; i += hit.src.length; }
    else { out += CHAR[w[i]] || ""; i++; }
  }
  return out;
}

/* ---------------- overrides & name assembly ---------------- */
const OVERRIDES: Record<string, string> = {
  // 常见首名/姓氏修正（音译引擎在这些词上容易多拼一个音节）
  jimmy: "吉米", christopher: "克里斯托弗", anthony: "安东尼", jesus: "赫苏斯",
  fitzgerald: "菲茨杰拉德", fitz: "菲茨", anastasia: "阿纳斯塔西娅", glenn: "格伦",
  hirokazu: "弘和", md: "穆罕默德", muhammad: "穆罕默德", mohammed: "穆罕默德", mohammad: "穆罕默德",
  williams: "威廉姆斯", patrick: "帕特里克", jonathan: "乔纳森", gabriel: "加布里埃尔",
  miguel: "米格尔", francisco: "弗朗西斯科", antonio: "安东尼奥", jose: "何塞",
  manuel: "曼努埃尔", fernando: "费尔南多", carlos: "卡洛斯", pedro: "佩德罗",
  mbappe: "姆巴佩", thuram: "图拉姆", haaland: "哈兰德", odegaard: "厄德高", griezmann: "格列兹曼",
  lewandowski: "莱万多夫斯基", szczesny: "什琴斯尼", modric: "莫德里奇", kovacic: "科瓦契奇", dzeko: "哲科",
  calhanoglu: "恰尔汗奥卢", gundogan: "京多安", kimmich: "基米希", rudiger: "吕迪格", muller: "穆勒",
  neuer: "诺伊尔", kroos: "克罗斯", messi: "梅西", ronaldo: "罗纳尔多", benzema: "本泽马", mane: "马内",
  drogba: "德罗巴", etoo: "埃托奥", kane: "凯恩", sterling: "斯特林", rashford: "拉什福德", saka: "萨卡",
  rice: "赖斯", white: "怀特", stones: "斯通斯", foden: "福登", bellingham: "贝林厄姆", jude: "裘德",
  jean: "让", pierre: "皮埃尔", claude: "克洛德", andre: "安德烈", michel: "米歇尔", eusebio: "欧塞比奥",
  blind: "布林德", daley: "戴利", klaassen: "克拉森", berghuis: "贝尔赫斯", wijndal: "温达尔", paes: "帕斯",
  baas: "巴斯", gaaei: "加埃伊", mokio: "莫基奥", gloukh: "格卢赫", bounida: "布尼达", ouazane: "瓦扎内",
  steven: "史蒂文", davy: "戴维", owen: "欧文", maarten: "马尔滕", jorthy: "乔尔蒂", oscar: "奥斯卡",
  rayane: "拉扬", abdellah: "阿卜杜拉", lucas: "卢卡斯", rosa: "罗萨", anton: "安东", youri: "尤里",
  habibou: "哈比布", mouhamadou: "穆哈马杜", diallo: "迪亚洛", samuel: "萨穆埃尔", antoine: "安托万",
  rabillard: "拉比拉尔", nicolas: "尼古拉", kocik: "科奇克", dame: "达梅", gueye: "盖耶", louis: "路易",
  mafouta: "马富塔", buades: "布阿德斯", edwin: "埃德温", quarshie: "夸尔希", ewan: "埃万", hatfout: "哈特富特",
  raul: "拉乌尔", torrente: "托伦特", vercruysse: "费尔克鲁伊塞", rossignol: "罗西尼奥尔", daouda: "达乌达",
  traore: "特拉奥雷", theo: "特奥", eyoum: "埃尤姆", bamba: "巴姆巴", joao: "若昂", almeida: "阿尔梅达",
  bourabaa: "布拉巴", vagner: "瓦格纳", kharroubi: "哈鲁比", martin: "马丁", marcos: "马科斯", leonardo: "莱昂纳多",
  tolu: "托卢", arokodare: "阿罗科达雷", simon: "西蒙", adingra: "阿丁格拉", torrents: "托伦茨",
  tsigankov: "齐甘科夫", sofyan: "索菲安", amrabat: "阿姆拉巴特", kasper: "卡斯珀", dolberg: "多尔贝里",
  viktor: "维克托", gyokeres: "约克雷斯", angel: "安赫尔", virgil: "维吉尔",
  marc: "马克", stegen: "施特根", kylian: "基利安", erling: "埃尔林", wojciech: "沃伊切赫", luka: "卢卡",
  mateo: "马特奥", mohamed: "穆罕默德", hakan: "哈坎", ilkay: "伊尔卡伊", bukayo: "布卡约", aaron: "亚伦",
  adam: "亚当", adrian: "阿德里安", alan: "艾伦", alex: "亚历克斯", andrew: "安德鲁", ben: "本", callum: "卡勒姆",
  charlie: "查理", chris: "克里斯", connor: "康纳", daniel: "丹尼尔", david: "大卫", dean: "迪恩", declan: "德克兰",
  elliot: "埃利奥特", ethan: "伊桑", george: "乔治", harry: "哈里", jack: "杰克", jacob: "雅各布", jake: "杰克",
  james: "詹姆斯", jamie: "杰米", joe: "乔", john: "约翰", jordan: "乔丹", josh: "乔什", kai: "凯", kyle: "凯尔",
  lewis: "刘易斯", liam: "利亚姆", luke: "卢克", mark: "马克", mason: "梅森", matt: "马特", michael: "迈克尔",
  nathan: "内森", oliver: "奥利弗", peter: "彼得", reece: "里斯", ryan: "瑞安", sam: "萨姆", scott: "斯科特",
  sean: "肖恩", tom: "汤姆", tyler: "泰勒", will: "威尔", william: "威廉",
  kevin: "凯文", enzo: "恩佐", qalhanolu: "恰尔汗奥卢", gundoan: "京多安", simpson: "辛普森",
  pusey: "普西", jay: "杰伊", lenny: "伦尼", ricardo: "里卡多", alexandre: "亚历山大",
  edoardo: "爱德华多", ezechiel: "埃泽基尔", isaac: "艾萨克", julio: "胡利奥", mouhamed: "穆罕默德",
  santiago: "圣地亚哥", roberto: "罗伯托", gonzalez: "冈萨雷斯", inigo: "伊尼戈", hugo: "乌戈",
  bruyne: "布劳内", jahmai: "贾迈", behrens: "贝伦斯", hennes: "亨内斯", ukko: "乌科",
  phliponeau: "菲利波诺", jong: "容", goncalo: "贡萨洛", floriani: "弗洛里亚尼",
  alexander: "亚历山大", alexandru: "亚历山德鲁", alvin: "阿尔文", brown: "布朗", browne: "布朗",
  garcia: "加西亚", carles: "卡莱斯", christian: "克里斯蒂安", cristian: "克里斯蒂安", darwin: "达尔文",
  djibril: "吉布里尔", terzic: "特尔齐奇", ellery: "埃勒里", balcombe: "巴尔科姆", ewen: "埃文",
  frank: "弗兰克", lampard: "兰帕德", franz: "弗朗茨", gaby: "加比", giovani: "乔瓦尼", jorge: "豪尔赫",
  juan: "胡安", julian: "朱利安", justin: "贾斯廷", kayne: "凯恩", kyllian: "基利安", leopold: "利奥波德",
  lemke: "莱姆克", mikel: "米克尔", mensah: "门萨", oumar: "乌马尔", ousmane: "乌斯曼", pablo: "巴勃罗",
  paolo: "保罗", promise: "普罗米斯", rafel: "拉斐尔", robert: "罗伯特", himbert: "安贝尔", sergej: "谢尔盖",
  souleymane: "苏莱曼", steeve: "史蒂夫", victor: "维克托", ximo: "希莫", yoann: "约安", yves: "伊夫",
  zaid: "扎伊德", teixeira: "特谢拉", smith: "史密斯", johnson: "约翰逊", wilson: "威尔逊", robinson: "罗宾逊",
  anderson: "安德森", thompson: "汤普森", taylor: "泰勒", walker: "沃克", wright: "赖特", green: "格林",
  hall: "霍尔", wood: "伍德", clarke: "克拉克", harris: "哈里斯", young: "扬", king: "金",
  robben: "罗本", sneijder: "斯内德", persie: "佩西",
  vincent: "文森特", kompany: "孔帕尼", dembele: "登贝莱", diego: "迭戈", simeone: "西蒙尼",
  francesco: "弗朗切斯科", luis: "路易斯", enrique: "恩里克", alessandro: "亚历山德罗",
  joseph: "约瑟夫", adolf: "阿道夫", hutter: "许特", rosenior: "罗塞尼尔", maddy: "马迪",
  matthias: "马蒂亚斯", sebastian: "塞巴斯蒂安", hoeness: "赫内斯", jaissle: "耶斯勒",
  matthews: "马修斯", campbell: "坎贝尔", cole: "科尔", augustin: "奥古斯丁", delbecque: "德尔贝克",
  darryl: "达里尔", orlando: "奥兰多", marvin: "马文", albert: "阿尔伯特", millgramm: "米尔格拉姆",
  evan: "埃文", adleff: "阿德莱夫", hauer: "豪尔", kucuk: "屈丘克", jacquet: "雅凯", jeremy: "杰里米",
  gill: "吉尔", hidalgo: "伊达尔戈", bissouma: "比苏马", martinez: "马丁内斯",
  joang: "若昂", maximilian: "马克西米利安", lukasz: "卢卡什", florian: "弗洛里安", francis: "弗朗西斯",
  nicholas: "尼古拉斯", marcel: "马塞尔", raphael: "拉斐尔", jonah: "乔纳", nahuel: "纳韦尔",
  ismael: "伊斯梅尔", stephane: "斯特凡", yacouba: "雅库巴", harold: "哈罗德", noa: "诺亚",
  adrien: "阿德里安", remy: "雷米", timothe: "蒂莫泰", yvann: "伊万", klaas: "克拉斯", baack: "巴克",
  sy: "西", caio: "卡约", henrique: "恩里克", kehrer: "凯雷尔", dies: "迪斯", janse: "扬瑟",
  edvardsen: "埃德瓦尔森", bouwman: "鲍曼", oppegard: "奥佩高", cissokho: "西索科", christ: "克里斯",
  bryan: "布莱恩", danois: "达努瓦", dioubate: "迪乌巴特", devernois: "德韦尔努瓦", khoudda: "胡达",
  schnellbacher: "施内尔巴赫", maurice: "毛里斯", zimmerschied: "齐默希德", gunther: "京特", djuric: "久里奇",
  philippe: "菲利普", murcy: "穆尔西", beach: "比奇", videira: "维德拉", lauray: "洛雷", ulrich: "乌尔里希",
  schubert: "舒伯特", mailly: "马伊", jofre: "若弗雷", kuqukxahin: "屈丘克沙欣",
  valverde: "巴尔韦德", federico: "费德里科", hoejlund: "霍伊伦", rasmus: "拉斯穆斯",
  cunha: "库尼亚", matheus: "马特乌斯", khephren: "凯夫伦", khephrenthuramulien: "凯夫伦·图拉姆",
};
const PARTICLES: Record<string, string> = {
  van: "范", von: "冯", de: "德", der: "德", den: "登", ter: "特尔", ten: "滕", di: "迪", da: "达",
  dos: "多斯", das: "达斯", del: "德尔", della: "德拉", delle: "德莱", dei: "代", la: "拉", le: "勒",
  bin: "本", bint: "宾特", ibn: "伊本", al: "阿尔", el: "埃尔", ben: "本", abd: "阿卜杜勒", abdul: "阿卜杜勒",
  abu: "阿布", bou: "布", ould: "乌尔德", st: "圣",
};
export function translitName(name: string): string {
  if (!name) return "";
  if (/[\u4e00-\u9fff]/.test(name)) return name;
  const clean = name.trim().replace(/[.]/g, "");
  const fullKey = fold(clean).replace(/-/g, "").replace(/\s+/g, "");
  if (OVERRIDES[fullKey]) return OVERRIDES[fullKey];
  const tokens = clean.split(/\s+/);
  const lang = detectLang(tokens);
  const parts = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const low = fold(raw);
    if (PARTICLES[low] !== undefined && i < tokens.length - 1) {
      parts.push(PARTICLES[low] + translitName(tokens[i + 1]).replace(/·/g, ""));
      i++;
      continue;
    }
    if (low === "jr" || low === "junior") { parts.push("儒尼奥尔"); continue; }
    if (low === "sr") { parts.push("老"); continue; }
    const suffixes: Record<string, string> = { ii: "二世", iii: "三世", iv: "四世" };
    if (suffixes[low]) { parts.push(suffixes[low]); continue; }
    const segs = raw.replace(/[’']/g, "").split("-");
    const zh = segs.map((s) => OVERRIDES[fold(s)] || translitWord(s, lang)).filter(Boolean).join("·");
    if (zh) parts.push(zh);
  }
  return parts.join("·");
}

