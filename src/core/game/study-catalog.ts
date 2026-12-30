export const schools = {
  martial: "武学", sensual: "风月", shadow: "暗技", craft: "百工", intellect: "文心",
};
export type School = keyof typeof schools;
export type Origin = "teach" | "manual" | "self" | "reverse" | "steal";
export type Card = Record<string, any>;
export type Lesson = {
  name: string;
  category: School;
  source: Origin;
  teacher?: string;
  book?: string;
  xp: number;
  need: number;
  stage: string;
  comment?: string;
  defect?: string;
  style?: string;
  selfCreated?: boolean;
  reverse?: boolean;
};
export function categoryOf(name: string): School {
  if (/足技|舞|魅|勾引|侍奉|仪态|腰劲|步法|眼神|声线|眼波|挑逗|风月|诱人|媚/.test(name)) return "sensual";
  if (/偷窃|开锁|施毒|下毒|用毒|伪装|跟踪|打听|刑讯|易容|暗号|行刺|潜行|暗杀|套话|窃听/.test(name)) return "shadow";
  if (/烹饪|做菜|厨|酿酒|炼丹|锻|打铁|铸|裁|制衣|针线|制香|画符|机关|织|绣/.test(name)) return "craft";
  if (/琴|棋|书法|绘画|丹青|医|辨药|阵法|谈判|账|鉴宝|估价|诗|画艺|算术|抚琴/.test(name)) return "intellect";
  return "martial";
}
export function stageOf(xp: number, need: number) {
  if (xp >= need + 5) return "炉火纯青";
  if (xp >= need) return "登堂";
  return xp > 1 ? "渐熟" : "初窥";
}
export function originOf(l: Lesson) {
  if (l.source === "teach") return l.teacher ? "受教于" + l.teacher : "旧学";
  if (l.source === "manual") return l.book ? "《" + l.book + "》" : "书授";
  if (l.source === "steal") return "偷师" + (l.teacher || "");
  return l.source === "reverse" ? "逆练" : "自悟";
}
export function lessonsOf(card?: Card): Lesson[] {
  const raw = card?.study?.lessons;
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && typeof r.name === "string" && typeof r.source === "string" &&
    Number.isSafeInteger(r.xp) && r.xp > 0 && Number.isSafeInteger(r.need) && r.need >= 2 && r.need <= 4)
    .map((r) => {
      const typed = ["teach","manual","self","reverse","steal"].includes(r.source);
      const book = r.source.match(/^《(.+)》$/)?.[1];
      const teacher = r.source.match(/^受教于(.+)$/)?.[1];
      const source = typed ? r.source : teacher || r.source === "旧学" ? "teach" : "manual";
      return { ...r, source, category: Object.hasOwn(schools,r.category) ? r.category : categoryOf(r.name),
        teacher: r.teacher || teacher, book: r.book || book || (!typed && source === "manual" ? r.source : undefined),
        stage: typed ? r.stage : stageOf(r.xp,r.need) };
    });
}
export function hasArt(card: Card, school: School, test?: RegExp) {
  return (Array.isArray(card?.abilities) ? card.abilities : []).some((name: unknown) =>
    typeof name === "string" && categoryOf(name) === school && (!test || test.test(name)));
}
export function fightingArts(card:Card):string[] {
  const learned=lessonsOf(card);
  const raw=Array.isArray(card.abilities)?card.abilities:[];
  return raw.filter((name:unknown)=>{
    if (typeof name!=="string") return false;
    const lesson=learned.find(l=>name===l.name || name.startsWith(l.name+"（"));
    if (!lesson) return true;
    return lesson.xp>=lesson.need && (lesson.category==="martial" || lesson.category==="shadow");
  });
}
export function reversedMaster(card: Card) {
  return lessonsOf(card).some((l) => l.reverse && l.xp >= l.need && l.stage === "圆满");
}
export function sceneWitnesses(sheets:Record<string,Card>, present:string[], place:string, me:string) {
  return Object.keys(sheets).filter((name) => {
    const s=sheets[name];
    if (!s || name===me || s.dead || s.away || s.alive === false || s.relationState?.dead) return false;
    const at=s.status?.location || s.location || s.place;
    return at && place ? at===place : present.includes(name);
  });
}
// 只向第一层熟人传递见闻，消息接收者不算目击者。
export function publicWitnesses(who:string[], people:string[], ext:Card|undefined, sheets:Record<string,Card>) {
  const known=new Set([...who,...people.slice(0,5)]);
  const links=Array.isArray(ext?.links)?ext.links:[];
  for (const edge of links) {
    if (!edge || !["ally","kin","sworn","master","disciple","lover"].includes(edge.bond)) continue;
    const recipient=people.includes(edge.a)?edge.b:people.includes(edge.b)?edge.a:"";
    if (recipient && Object.hasOwn(sheets,recipient) && !sheets[recipient]?.dead) known.add(recipient);
    if (known.size>=10) break;
  }
  return [...known];
}
export function studyFame(card: Card) {
  const flower = card?.study?.flower;
  return Math.min(3,Math.max(0,Number(flower?.rank)||0)) + (hasArt(card,"sensual") ? 1 : 0);
}
export function studySeed(session:string, round:number, subject:string) {
  let seed=0;
  for (const char of session + subject) seed=(seed*31 + char.charCodeAt(0)) >>> 0;
  return seed + round;
}
export const practiceAdvice: Record<School,[string,string,string]> = {
  martial:["先松肩，别把气憋在胸口。","收势慢半拍，顺着余劲再来。","这回劲走得顺，临阵也用得了。"],
  sensual:["脚背绷住，趾尖先落。","别用肩，用腰。眼神慢半拍。","衣袖落了，满座的目光还在你身上。"],
  shadow:["脚下留声了。","记住灯影，别盯着人看。","连守门的也没回头。"],
  craft:["急了，手底的火候还差些。","看准纹理再落手。","这件拿出去，敢署你的名字。"],
  intellect:["先辨真伪，别忙着落笔。","前后两处已能照应。","换一张生纸，也难不住你了。"],
};
export const reverseRisk = "此法逆经而行，成则无敌，败则疯、伤或武功尽废。是否继续？";
export const reverseWords = /逆练|倒着练|倒行经脉|逆转经脉|逆经而行|邪法速成|反图走火|强行催动|硬把热流压回|强行运功/;
export const studyWords = /请教|喂招|指点「|传授|偷师|偷学|参悟|自悟|修习|习练|修炼|练习|研读|逆练|倒着练|做一道菜|做菜|烹饪|裁件|裁衣|制衣|打铁|锻造|勾引|压制焚身|停手|换一式|风月收敛|风月放开|跟.{1,16}学/;

