import { buildFighterProfile } from "./arena";
import { cultivationRealmOf } from "./seclusion";

export type PalaceApproach = "persuade" | "scheme" | "sneak" | "force";
type Sheet = Record<string, any>;

export interface PalaceCheckInput {
  approach: PalaceApproach;
  plan: string;
  hero: Sheet;
  guards: Sheet[];
  layer: 1 | 2 | 3;
  observed: boolean;
  vouched: boolean;
  credential: boolean;
  alert: number;
  stealth: number;
  luck: number;
  night: boolean;
  die: number;
  familiarity: number;
}

function bounded(value: unknown, cap: number, low = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(cap, Math.max(low, Math.trunc(n))) : low;
}

function artsOf(sheet: Sheet) {
  return [sheet.abilities, sheet.skills, sheet.kungfu, sheet.techniques, sheet.功法, sheet.status?.skills]
    .flat().map(a => typeof a === "string" ? a : a?.name || "").filter(Boolean);
}

// 闭关按倍数涨门槛，按对数折算功力，保留同境界差距。旧卡可直接填写境界。
function strength(sheet: Sheet) {
  const c = sheet.cultivation;
  const points = bounded(c?.points ?? sheet.cultivationPoints, 100000);
  const realm = c?.realm || sheet.realm || (typeof c === "string" && c) ||
    (points ? cultivationRealmOf(points).realm : sheet.level || "");
  const profile = buildFighterProfile("", { ...sheet, cultivation: undefined, realm, abilities: artsOf(sheet) });
  return profile.power + Math.round(4 * Math.log2(1 + points / 100));
}

function talents(hero: Sheet) {
  const arts = artsOf(hero).join(" ");
  const rhetoric = bounded(hero.eloquence ?? hero.status?.eloquence ?? hero.口才 ?? hero.status?.口才, 100);
  return {
    speech: Math.max(Math.round(rhetoric * 0.08),
      /巧舌如簧|舌灿莲花|三寸不烂之舌|纵横捭阖|舌战群儒/.test(arts) ? 8 :
      /口才|辩才|能言|善辩|游说|话术|说客|巧舌|口若悬河/.test(arts) ? 5 : 0),
    strategy: /谋略|谋划|兵法|纵横|奇谋|智计|布局|计谋|运筹|足智多谋/.test(arts) ? 4 : 0,
  };
}

// 只识别行动方向，每项至多一次。时辰、物品、人情与踩点均由外部状态认定。
export function palacePlan(text:string){
  // 否定只约束本分句，保留“别走西门，改走北门”的后半句。
  return text.slice(0,1200).normalize("NFKC").replace(/\s+/g, "")
    .split(/(?:[，。！？；、,!?;]|但是|改为|改走(?=从)|转而|而是)/u)
    .map(part=>part.replace(/(?:不愿|不会|不能|不想|不打算|不曾|不必|无需|未曾|拒绝|没人|无人|没有|绝不|不要|不用|不去|并未|别再|别去|切莫|严禁|禁止|[不别莫勿未](?=走|用|乔装|伪装|扮|假扮|易容|装成|装作|冒充|假冒|派人|带|过|查|核|引|调|支|闯|从|绕|趁|借|领罪|担责|署名|留|避|制造|破阵|夺|沿|穿|翻|混|躲|藏|跟|伪造)).*/u,""))
    .filter(part=>!/^(?:引开|调走|支开|乔装|伪装|假扮|掩护|混入|引走|查验|核对)$/.test(part))
    .join("，");
}

function tactics(text:string,credential:boolean){
  const plan=palacePlan(text);
  const pass = /令牌|腰牌|金牌|凭信|通行证|手谕|圣旨|符节|印信|诏书/.test(plan);
  const canVerify = !pass || credential || /名册|簿册|案卷|作证|求证|证人|派人.{0,8}(问|查)/.test(plan);
  return {
    cause: /军情|军报|敌情|急报|急件|密报|边关|十万火急|急诏|救驾|救命|救人|治病|诊脉|送药|送医|刺客|谋反|走水|失火|火情|灾情|赈灾|冤情|奏报|呈递|进献|押送|护送|误了|耽误|延误|若是?耽搁/.test(plan),
    verify: canVerify && /查验|核[对查实验]|验明|对照|查[阅看]名册|对暗号|过目|派人.{0,8}(问|查|验|取|通报)|请.{0,8}(查|验|通传|通报|作证)|可[向去找].{1,12}(问|证实|求证)/.test(plan),
    pledge: /领罪|担责|担当|问罪|愿受|军法|署名|愿.{0,3}担保|任凭.{0,6}处置|留[下个]?(姓名|名姓|名帖|人质|作抵押)|登记|搜身|解下.{0,4}(剑|刀|兵器)|[你您]可.{0,4}(跟随|押送|同行)/.test(plan),
    timing: /[趁待等候逢看掐借].{0,10}(换[防班岗值]|交[班接]|巡逻|空档|空隙|巡[卫兵]|更鼓|打更|开门|转身|离岗|钟响)|换[防班岗值].{0,5}(之际|前|后|间|时|空隙)/.test(plan),
    divert: /声东击西|调虎离山|引[开走离出]|调[走离开]|支[开走]|吸引.{0,6}(注意|目光)|佯攻|制造.{0,5}(混乱|骚动|声响)|打草惊蛇|分散.{0,5}注意/.test(plan),
    cover: /[假扮装伪冒]作|乔装|易容|扮成|冒充|伪装|混入|混进|藏[在入身进]|躲[进入在]|随.{0,6}(队|车|轿)|装成|扮.{0,4}(太监|宫女|内侍|侍卫|送货)|借.{0,5}(掩护|遮挡)/.test(plan),
    route: /[沿从经绕走由翻穿抄贴钻过顺攀潜入进越上].{0,8}(侧门|偏门|西门|北门|南门|东门|后门|角门|小门|地道|水道|暗渠|水渠|暗道|密道|回廊|屋[脊顶]|房[顶梁]|墙[根头角]?|偏殿|夹道|树梢|排水口|下水道)/.test(plan),
    fallback: /[若如倘万遇被].{0,12}(盘查|盘问|识破|发现|败露|察觉|露馅|拦|追).{0,12}(撤|退|逃|弃|改走|折返|躲|藏|脱身)|预留.{0,4}退路|安排.{0,5}接应/.test(plan),
    quiet: /敛息|屏息|屏住呼吸|收敛.{0,3}气息|压低.{0,3}脚步|贴墙|避开.{0,5}(火把|灯|视线|巡逻)|借.{0,4}(阴影|暗处|夜色)|隐入.{0,5}(暗|影)/.test(plan),
    breach: /破阵|破开.{0,5}(防线|阵)|擒贼先擒王|击[退倒溃].{0,4}(领头|统领|首领)|[夺缴].{0,5}(刀|剑|兵刃|兵器)|先攻.{0,4}(统领|领头|薄弱)/.test(plan),
    pass,
  };
}

const names = { persuade: "游说", scheme: "布计", sneak: "潜入", force: "强闯" };

/** 只结算这一道关卡。骰点、守卫名单和准备状态由调用方提供，失败不在这里扣资源。 */
export function palaceCheck(input: PalaceCheckInput) {
  const { approach, guards, hero, observed, vouched, credential, night } = input;
  const p = tactics(input.plan, credential);
  const { speech, strategy } = talents(hero);
  const strongest = guards.reduce((best, guard) => Math.max(best, strength(guard)), 0);
  const alert = bounded(input.alert, 5);
  const familiar = bounded(input.familiarity, 100);
  const pressure = 3 * (input.layer - 1) + Math.min(6, guards.length) + 2 * alert;
  const dc = 13 + pressure + (approach === "force" ? 2 : Math.min(4, Math.floor(strongest / 22)));
  let total = bounded(input.die, 20, 1);
  const parts = [`骰${total}`];
  const add = (label: string, points: number) => {
    if (!points) return;
    total += points;
    parts.push(`${label}${points > 0 ? "+" : ""}${points}`);
  };
  add("气运", bounded(input.luck, 3));
  let tip: string;
  switch (approach) {
    case "persuade":
      add("口才", speech);
      add("相识", Math.floor(familiar / 25));
      add("递话", vouched ? 4 : 0);
      add("凭信", credential ? 5 : 0);
      add("事由", p.cause ? 3 : 0);
      add("核验", p.verify ? 3 : 0);
      add("担责", p.pledge ? 2 : 0);
      if (!p.cause && !p.verify && !credential && !vouched) add("空口无据", -8);
      tip = p.pass && !credential ? "手里缺可查验的凭信" :
        !p.cause ? "说明进宫所为何事" : !p.verify ? "告诉守卫能找谁核验" :
        !p.pledge ? "交代有误由谁担责" : !vouched ? "先托人递话" :
        !credential ? "备好凭信" : "同守卫多打几次交道";
      break;
    case "scheme":
      add("谋略", strategy);
      add("相识", Math.floor(familiar / 50));
      add("递话", vouched ? 2 : 0);
      add("凭信", credential ? 2 : 0);
      add("换防情报", observed ? 4 : 0);
      add("时机", p.timing ? 1 : 0);
      add("调离", p.divert ? 3 : 0);
      add("掩护", p.cover ? 3 : 0);
      add("路线", p.route ? 3 : 0);
      add("退路", p.fallback ? 2 : 0);
      if (!p.divert && !p.cover && !p.route) add("缺少行动", -8);
      tip = !observed ? "先观察换防" : !p.divert ? "设法调离守卫" :
        !p.cover ? "安排身份或遮蔽物作掩护" : !p.route ? "选定从哪儿进去" :
        !p.fallback ? "留好被识破后的退路" : !vouched ? "先争取内应递话" :
        !credential ? "备好凭信" : "等守卫松懈些再动手";
      break;
    case "sneak":
      add("身法", bounded(input.stealth, 9));
      add("夜色", night ? 3 : 0);
      add("换防情报", observed ? 4 : 0);
      add("时机", p.timing ? 2 : 0);
      add("路线", p.route ? 2 : 0);
      add("掩护", p.cover || p.divert ? 2 : 0);
      add("隐蔽", p.quiet ? 2 : 0);
      tip = !observed ? "先观察换防" : !night ? "等到入夜" : !p.route ? "选好潜入路线" :
        !p.quiet ? "想办法避开耳目" : !p.cover && !p.divert ? "找个掩护" :
        !p.timing ? "挑个守卫换岗的空隙" : "等守卫松懈些再动手";
      break;
    case "force":
      add("战力差", Math.round((strength(hero) - Math.max(10, strongest)) / 2));
      add("破阵", p.breach ? 3 : 0);
      add("趁隙", observed && p.timing ? 2 : 0);
      tip = !p.breach ? "想好如何破阵或缴械" : !observed ? "先观察换防再找空隙" : "先提高修为";
      break;
  }
  const ok = total >= dc;
  const hint = ok ? "" : `差${dc - total}点，${alert >= 3 ? "守卫正警觉，" : ""}${tip}`;
  const line = `${names[approach]}${ok ? "过关" : "受阻"} ${total}/${dc} · ${parts.join(" ")}${hint ? " · " + hint : ""}`;
  return { ok, line, total, dc, parts, hint };
}