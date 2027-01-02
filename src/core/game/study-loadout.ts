import {fittedLook} from "./yunxi-fittings";
import {trainingLevel} from "./combat-vitals";
import {cardRealm} from "./combat";
import { categoryOf, lessonsOf, reversedMaster, schools, type Card, type School } from "./study-catalog";
import { artTierOf, gearTierOf, tierForceCap, tierMultSmooth, artScoreOf, realmBalanceMul } from "./artifact-tier";

export const SLOT_COUNT = 5;
export const RELEASE_GRACE = 120;
export type Loadout = Record<School,string[]>;
export type ArtTone = "sun"|"tide"|"petal"|"wind"|"ink"|"frost"|"shadow"|"ember";
export type ArtEffect = {
  passive:boolean;
  hp:number;
  qi:number;
  force:number;
  guard:number;
  tone:ArtTone;
  description:string;
};
const passive = (hp:number,qi:number,guard:number,tone:ArtTone,description:string):ArtEffect =>
  ({passive:true,hp,qi,force:0,guard,tone,description});
const active = (force:number,tone:ArtTone,description:string):ArtEffect =>
  ({passive:false,hp:0,qi:0,force,guard:0,tone,description});

export const namedEffects: Record<string,ArtEffect> = {
  九阳真经: passive(36,48,3,"sun","九阳护体，真气绵长"),
  冰心诀: passive(12,32,4,"frost","寒意守心，可压焚身"),
  枯坐生息术: passive(22,14,1,"ink","静中养气，固本培元"),
  听风辨影诀: passive(8,18,4,"wind","听风辨位，卸去来劲"),
  归元吐纳法: passive(16,36,1,"tide","吐故纳新，丹田充盈"),
  静水照心诀: passive(14,26,3,"frost","心如止水，柔劲卸力"),
  听息诀: passive(14,20,2,"ink","敛息藏锋，稳住心脉"),
  凌波微步: active(0,"wind","错步避锋，提前移步更易避开来招"),
  金钟罩: passive(0,0,4,"sun","常驻护体，格挡时再卸去部分来力"),
  铁布衫: passive(0,0,3,"ink","稳住身形，格挡时削减来力"),
  穿云掌: active(7,"tide","贴身进掌，掌劲贯中门"),
  烈阳掌: active(11,"sun","掌劲灼热，蓄势后重击"),
  无相步: active(0,"wind","移形换位，借势脱战"),
  回浪剑: active(9,"tide","叠浪回锋，借剑催劲"),
  飞花剑谱: active(8,"petal","落瓣藏锋，花散剑至"),
  一阳指: active(8,"ember","指劲离手，隔空点穴"),
  飞镖: active(6,"shadow","抖腕分镖，三道寒芒"),
  雨隙指: active(7,"frost","雨线凝锋，指力贯隙"),
  缺页掌: active(8,"ink","掌意半弧，截断来势"),
  断念拳: active(12,"ember","寸劲崩发，一拳断念"),
  逆练九阳: active(16,"sun","逆阳爆发，焚身难息"),
};
export function shortArt(name:string) {
  return name.replace(/[（(][^()（）]*[+＋-]\s*\d+[^()（）]*[）)]$/u,"").trim();
}
export function effectOf(raw:string, card?:Card):ArtEffect {
  const name=shortArt(raw);
  let base:ArtEffect;
  if (Object.hasOwn(namedEffects,name)) base=namedEffects[name];
  else if (/^逆练/.test(name)) base=active(14,"ember","逆劲裂阵，心火难平");
  else if (/金钟罩|铁布衫|护身罡气|护体罡气|护身功|护体神功|护盾术/.test(name)) base=passive(0,0,3,"sun","护体卸力，格挡时减伤");
  else if (/心法|内功|内经|真经|吐纳|养气|护体|炼体/.test(name)) base=passive(16,24,2,"sun","强筋固本，真气充盈");
  else if (/降龙|亢龙|见龙|飞龙|猛虎|烈阳|昊天|重锤|霸拳|焚/.test(name)) base=active(10,"sun","刚猛厚劲，势若奔雷");
  else if (/打狗|绊字|封字|缠字|戳字|竹杖|灵箫|青竹|旋风/.test(name)) base=active(8,"wind","劲风盘卷，招随势走");
  else if (/落英|桃花|飞花|绯|红袖|春风|樱/.test(name)) base=active(8,"petal","落瓣藏锋，余势绵延");
  else if (/小李|飞刀|追风刺|暗器|毒针|袖箭|蛤蟆|灵蛇|毒|蚀骨|无影/.test(name)) base=active(8,"shadow","寒芒隐发，诡峭难防");
  else {
    const school=categoryOf(name);
    if (school==="shadow") base=active(5,"shadow","暗劲破绽");
    else if (school==="craft") base={...active(0,"ink","百工 · 固甲"),hp:4};
    else if (school==="intellect") base={...active(0,"frost","文心 · 凝神"),qi:6};
    else if (school==="sensual") base={...active(0,"petal","风月 · 化劲"),guard:1};
    else if (/步|轻功|身法|遁/.test(name)) base=active(0,"wind","闪身脱战");
    else if (/火|阳|焰|拳/.test(name)) base=active(8,"ember","蓄劲重击");
    else if (/冰|霜|雪|寒|玄冰/.test(name)) base=active(7,"frost","寒芒破空");
    else if (/剑诀|斩|无锋|青锋/.test(name)) base=active(7,"tide","锋芒连斩");
    else base=active(6,"tide","催动内力出招");
  }
  if (!card) return base;
  const hit=(Array.isArray(card.powerPanel?.arts)?card.powerPanel.arts:[]).find((a:any)=>a&&shortArt(String(a.name||""))===name);
  const m=hit?String(hit.mastery||""):"";
  // 平滑曲线（2026-12-31 第三批用户令）：
  // ① 品级倍率在区间内连续插值（评分位置决定档内深浅），显式标注取档中值；
  // ② 熟练度加成从阶梯（+2/+4/+6）变 xp 连续曲线——每一点熟练度都有意义；
  //    lesson 缺失时回退 mastery 文案档位（离散兼容）。
  const score=artScoreOf(base.force, base.hp||0, base.qi||0, base.guard||0);
  const tier=artTierOf(name,card,base);
  const mult=tierMultSmooth(tier, score);
  // 数值动态平衡（2026-12-31 第四批用户令）：境界撑不起功法品级 → 发挥打折——
  // 炼气拿传说功法只有一半威力，防「白嫖高品功法一路平推」；认不出的境界不干预。
  const balance=realmBalanceMul(cardRealm(card), tier);
  const cap=Math.round(18+(mult*balance-1)*15);
  const scaled={
    ...base,
    force:Math.min(cap,Math.round(base.force*mult*balance)),
    hp:Math.round((base.hp||0)*mult*balance),
    qi:Math.round((base.qi||0)*mult*balance),
    guard:Math.round((base.guard||0)*mult*balance),
  };
  const lesson=Array.isArray(card?.study?.lessons)
    ? (card.study.lessons as Array<{name?:string;xp?:number;need?:number}>).find(l=>l&&String(l.name||"").trim()===shortArt(name))
    : undefined;
  const masteryRatio = lesson && Number.isSafeInteger(lesson.need) && Number.isSafeInteger(lesson.xp) && (lesson.need as number)>0
    ? Math.min(1,(lesson.xp as number)/((lesson.need as number)+5))
    : (m==="化境"||m==="圆满"?1:m==="大成"||m==="炉火纯青"?0.7:m==="小成"||m==="登堂"?0.4:0);
  if(base.passive){
    const grow=(n:number)=>n>0?n+Math.round(n*masteryRatio*.5):0;
    return {...scaled,hp:grow(scaled.hp),qi:grow(scaled.qi),guard:scaled.guard?scaled.guard+Math.round(masteryRatio*3):0};
  }
  const bonus=Math.round(6*masteryRatio);
  if (!bonus) return scaled;
  return {...scaled,force:Math.min(cap,scaled.force+bonus)};
}

export function artRows(card:Card) {
  const panelArts=Array.isArray(card.powerPanel?.arts)?card.powerPanel.arts.map((a:any)=>typeof a?.name==="string"?a.name:""):[];
  const roster=[card.abilities,card.moves,panelArts].flatMap(a=>Array.isArray(a)?a:[]);
  const rows: { name:string; label:string; category:School; passive:boolean }[]=[];
  const lessons=lessonsOf(card);
  for (const raw of roster) {
    if (typeof raw!=="string" || !raw.trim()) continue;
    const label=shortArt(raw);
    if (rows.some(row=>row.label===label)) continue;
    const l=lessons.find(x=>x.name===label);
    if (l && l.xp<l.need) continue;
    rows.push({name:raw,label,category:l?.category || categoryOf(label),passive:effectOf(raw).passive});
  }
  return rows;
}

export function currentSlots(card:Card):Loadout {
  const rows=artRows(card);
  const slots={} as Loadout;
  for (const key of Object.keys(schools) as School[]) {
    const pool=rows.filter(r=>r.category===key&&!r.passive).map(r=>r.name);
    const saved=card.study?.loadout?.[key];
    const list:string[]=Array.isArray(saved)?saved.filter(n=>pool.includes(n)):pool;
    slots[key]=[...new Set(list)].slice(0,SLOT_COUNT);
  }
  return slots;
}
export function changeSlots(card:Card,key:School,names:string[],revision:number) {
  if (!Object.hasOwn(schools,key) || !Array.isArray(names) || names.length>SLOT_COUNT || new Set(names).size!==names.length)
    throw Error("每门最多五式，不能重复。");
  const pool=artRows(card).filter(r=>r.category===key&&!r.passive);
  if (!names.every(n=>pool.some(r=>r.name===n))) throw Error("只能携带本门已登堂的招式。");
  if ((card.study?.slotRevision||0)!==revision) throw Error("出战栏已变，请重开本事页。");
  card.study={...card.study,loadout:{...card.study?.loadout,[key]:[...names]},slotRevision:revision+1};
}
export function activeMoves(card:Card) {
  const s=currentSlots(card);
  return [...s.martial,...s.shadow];
}

function armorSources(card:Card,bag:Card[]) {
  const worn=card.attire?.worn || {};
  const bonuses=new Map<string,number>();
  function apply(item:Card,fromBag:boolean) {
    if (!item || item.damaged || item.equipped===false || item.quantity<=0 || item.craft?.durability<=0) return;
    if (fromBag && (item.residentId || item.hidden || (item.owner && ![card.name,"主角","你","玩家","player"].includes(item.owner)))) return;
    const slot=item.craft?.slot || item.slot;
    const equipped=item.craft ? worn[slot]?.itemId===item.craft.id && worn[slot]?.state!=="off" :
      fromBag ? item.equipped===true : true;
    if (!equipped) return;
    if (slot==="held" || /weapon|consumable|currency|quest/.test(item.category||"")) return;
    const armor=slot==="armor" || item.category==="armor" || /甲|铠|护心镜|护胸/.test(item.name||"");
    const def=Math.min(12,Math.max(0,Math.floor(Number(item.effect?.def)||0)));
    if (!armor&&!def) return;
    const key=armor?"armor":slot||item.name;
    bonuses.set(key,Math.max(bonuses.get(key)||0,(armor?18:0)+def*2));
  }
  for (const source of [card.equipment,card.gear,card.items]) {
    for (const i of Array.isArray(source)?source:source?[source]:[]) {
      if (typeof i==="string") apply({name:i},false);
      else if (source!==card.items || i?.equipped) apply(i,false);
    }
  }
  if (worn.armor?.name && !worn.armor.itemId && worn.armor.state!=="off") apply({...worn.armor,slot:"armor"},false);
  for (const item of bag) apply(item,true);
  return [...bonuses.values()].reduce((a,b)=>a+b,0);
}
function realmVitalsBonus(realmRaw:unknown) {
  const r=String(realmRaw||"").trim();
  if (!r) return {hp:0,qi:0};
  if (/神君|魔尊|仙尊|大帝|天尊|渡劫|大乘|圣人|半神|真神|域主/.test(r)) return {hp:120,qi:60};
  if (/合体|炼虚|化神|大能|元婴|大宗师|传奇/.test(r)) return {hp:80,qi:42};
  if (/金丹|灵寂|真君|真人|宗师|大导师|序列[0-4一二三四]/.test(r)) return {hp:48,qi:28};
  if (/筑基|先天|高阶|序列[5-7五六七]/.test(r)) return {hp:24,qi:14};
  return {hp:0,qi:0};
}
export function gearBonuses(card:Card, bag:Card[] = []) {
  const worn=card.attire?.worn || {};
  let hp=0, qi=0, atk=0, def=0, speed=0;
  let maxGlow=0;
  const seen=new Set<string>();
  function visit(item:Card, fromBag:boolean) {
    if (!item || item.damaged || item.equipped===false || item.quantity<=0 || item.craft?.durability<=0) return;
    if (typeof item.durability==="number" && item.durability<=0) return;
    if (fromBag && (item.residentId || item.hidden || (item.owner && ![card.name,"主角","你","玩家","player"].includes(item.owner)))) return;
    const slot=item.craft?.slot || item.slot;
    const equipped=item.craft ? worn[slot]?.itemId===item.craft.id && worn[slot]?.state!=="off" :
      fromBag ? item.equipped===true : true;
    if (!equipped) return;
    if (/consumable|currency|quest|manual/.test(item.category||"")) return;
    const eff=item.effect && typeof item.effect==="object" ? item.effect : null;
    if (!eff) return;
    const key=item.fieldItemId || item.craft?.id || `${slot||""}:${item.name||""}`;
    if (seen.has(key)) return;
    seen.add(key);
    // 品级体系（2026-12-31 用户令）：数值按品级倍率放大，单件上限随 glow 放宽——
    // 未标注品级的旧物品推断为凡品（mult=1，上限不变），零回归。
    const tier=gearTierOf(item);
    if (tier.glow>maxGlow) maxGlow=tier.glow;
    const up=(base:number)=>Math.round(base*(1+tier.glow*0.6));
    const scaled=(v:number)=>Math.round(Math.max(0,Number(v)||0)*tier.mult);
    hp+=Math.max(0,Math.min(up(45),scaled(eff.hp)));
    qi+=Math.max(0,Math.min(up(30),scaled(eff.qi)));
    atk+=Math.max(0,Math.min(up(14),scaled(eff.atk)));
    def+=Math.max(0,Math.min(up(12),scaled(eff.def)));
    speed+=Math.max(0,Math.min(up(4),scaled(eff.speed)));
  }
  for (const source of [card.equipment,card.gear,card.items]) {
    for (const i of Array.isArray(source)?source:source?[source]:[]) {
      if (i && typeof i==="object" && (source!==card.items || i?.equipped)) visit(i,false);
    }
  }
  for (const item of bag) visit(item,true);
  const aggregateUp=(base:number)=>Math.round(base*(1+maxGlow*0.35));
  return {
    hp:Math.min(aggregateUp(80),hp),
    qi:Math.min(aggregateUp(50),qi),
    atk:Math.min(aggregateUp(16),atk),
    def:Math.min(aggregateUp(18),def),
    speed:Math.min(aggregateUp(8),speed),
    /** 本套装备里最高特效等级（出场炫光用） */
    maxGlow,
  };
}
export function battleStats(card:Card, bag:Card[] = []) {
  const fashion=fittedLook(card.battleFashion);
  const armor=armorSources(card,bag);
  const gear=gearBonuses(card,bag);
  const realm=realmVitalsBonus(cardRealm(card));
  const equipped=Object.values(currentSlots(card)).flat();
  const passives=artRows(card).filter(r=>r.passive).map(r=>r.name);
  const supreme=reversedMaster(card);
  let hp=100+trainingLevel(card)*6+armor+gear.hp+realm.hp+(supreme?108:0), qi=40+gear.qi+realm.qi+(supreme?36:0), guard=Math.min(12,Math.floor(gear.def/3));
  for (const name of [...passives,...equipped]) {
    const e=effectOf(name,card);
    hp+=e.hp;
    qi+=e.qi;
    guard+=e.guard;
  }
  const bonus = {hp:fashion?.hp??0,qi:0,guard:fashion?.guard??0,atk:0,speed:fashion?.speed??0};
  for (const effect of Array.isArray(card.boonEffects) ? card.boonEffects : []) {
    const stat = effect?.stat as keyof typeof bonus;
    if (Object.hasOwn(bonus,stat) && Number.isFinite(effect.amount)) bonus[stat]+=effect.amount;
  }
  if (card.relicState?.effect==="困倦迟钝") bonus.speed-=8;
  if (card.relicState?.effect==="短暂分神") bonus.speed-=2;
  if (card.relicState?.effect==="身形隐去") bonus.speed+=6;
  return {hp:hp+bonus.hp,qi:qi+bonus.qi,armor,guard:guard+bonus.guard,passives,
    atkBonus:gear.atk+bonus.atk,speedBonus:gear.speed+bonus.speed};
}
export function previewArt(card:Card,bag:Card[],name:string) {
  const copy={...card,abilities:[name,...(Array.isArray(card.abilities)?card.abilities:[])],
    study:{...card.study,lessons:lessonsOf(card).filter(l=>l.name!==shortArt(name))}};
  const school=categoryOf(name);
  if (!effectOf(name).passive && copy.study.loadout?.[school] && copy.study.loadout[school].length<SLOT_COUNT) {
    copy.study.loadout={...copy.study.loadout,[school]:[...new Set([...copy.study.loadout[school],name])]};
  }
  return battleStats(copy,bag);
}
export function canRelease(outsideMs:number,started:number,now:number) {
  return outsideMs>=0 && outsideMs<=RELEASE_GRACE && started===now;
}
export function impactOf(move:{effect?:string;damage?:number;move:string;phase?:string}) {
  if (/闪避|落空|未中/.test(move.effect||"")) return "evade";
  if (/破防/.test(move.effect||"") || move.phase==="break") return "hit";
  if (/反击|对轰|追击|反震/.test(move.effect||"") && (move.damage||0)>0) return "hit";
  if (/招架|格挡|防御|护住|挡刀/.test(move.effect||"")) return "guard";
  return (move.damage||0)>0?"hit":"quiet";
}

const visuals = ["attack", "ranged", "hidden", "guard", "light"] as const;
export type ArtVisual = typeof visuals[number];
const translations: Record<string, ArtVisual> = {
  近战:"attack", 攻击:"attack", 远程:"ranged", 远攻:"ranged",
  暗器:"hidden", 防御:"guard", 轻功:"light",
};

export function readVisual(raw: unknown): ArtVisual | undefined {
  if (typeof raw !== "string") return;
  const key = raw.trim().replace(/类$/, "");
  if (Object.hasOwn(translations, key)) return translations[key];
  return visuals.find(v => v === key);
}

// 只在收到新战报时抽一次，重绘与慢放沿用本击结果。分类不参与伤害结算。
export function visualFor(art: string, contact: ReturnType<typeof impactOf>, hint?: unknown, random = Math.random): ArtVisual {
  if (contact === "guard") return "guard";
  if (contact === "evade") return "light";
  const name = shortArt(art);
  if (/一阳指|雨隙指|六脉神剑|指劲|剑气|气箭|隔空|远射|远攻|弓箭|掌风|弹指|降龙|亢龙|箫音|气劲/.test(name)) return "ranged";
  if (/小李|暗器|暗镖|飞镖|飞刀|飞针|银针|毒针|袖箭|袖弩|追风刺|暴雨梨花|透骨钉|流星镖/.test(name)) return "hidden";
  if (/轻功|身法|步法|凌波|踏雪|无相步|水上漂|飞檐|遁法|步$/.test(name)) return "light";
  if (/挡|盾|铁布衫|金钟罩|护体|护身|防御|卸力|招架/.test(name)) return "guard";
  if (/回浪剑|飞花剑谱|逆练九阳|缺页掌|断念拳|直拳|打狗|绊字|封字|缠字|戳字|竹杖|灵蛇杖|直刺/.test(name)) return "attack";
  const model = readVisual(hint);
  if (model) return model;
  if (/剑|拳|刀|斩|掌|枪|锤|爪|棍|踢|肘|鞭/.test(name)) return "attack";
  return visuals[Math.floor(random()*visuals.length)];
}
