// 只解释本轮模型正文中明确发给宿主的内容。商品、任务描述和人物对白没有发奖权限。
export type Grant = {
  kind: "item" | "manual" | "art" | "points" | "realm" | "buff";
  name: string;
  amount: number;
  stat?: "hp" | "qi" | "guard" | "atk" | "speed";
  duration?: number;
  source: string;
  description?: string;
  owner?: string;
  effect?: "hide"|"quiet"|"record"|"daze"|import("./world-substance").FieldItemKind;
  once?: string;
};
const stats = {气血:"hp",生命:"hp",内力:"qi",真气:"qi",防御:"guard",攻击:"atk",速度:"speed",身法:"speed"} as const;
const rejected = /(?:的条件|后再|是假|假消息|撤销|领取人|领取者|未发|未到账|想起|过去|往事|未领取|未能|未曾|尚未|没能|没有|未获|无法|不能|并非|失败|取消|撤回|收回|退回|作废|失效|过期|待领|待发|待定|需先|不足|无权|已领取过|已发放过|重复领取|曾经?|回忆|昨日|上次|预告|预计|预览|预期|预发|有望|有机会|的机会|的资格|概率|可能|假如|如果|倘若|只要|将获|将会|将发|将奖励|即将|可以|可获|可领|请领|请先|才能|即可|有机会|完成后|达成后|奖励池|任选|是否|[?？]|模拟|测试|玩笑|幻想|模仿|假装|伪造|冒充|据说|梦见|梦中|幻觉|复述|示例|念道|说道|喊道|写着|骗你)/;
const clean = (s:string) => s.replace(/[「」『』《》【】\[\]：:]/g,"").trim();
const units = "枚颗粒把本件个张份套瓶块支柄册卷面道";
const qty = "[0-9一二三四五六七八九十两]+";
const beforeName = new RegExp("^("+qty+")["+units+"]");
const afterName = new RegExp("(?:[×xX*]\\s*("+qty+")|("+qty+")["+units+"])$");
function quantity(s: string) {
  if (/^\d+$/.test(s)) return Number(s);
  const digit = (v:string) => "零一二三四五六七八九".indexOf(v.replace("两","二"));
  if (!s.includes("十")) return digit(s);
  const [a,b]=s.split("十");
  return (a ? digit(a) : 1)*10 + (b ? digit(b) : 0);
}

export function parseGrant(line:string,source:string):Grant | undefined {
  const detail=line.match(/(?:（|\()([^（）()]{1,140})[）)]$/);
  if (detail && !/回合/.test(detail[1])) {
    const base=parseGrant(line.slice(0,detail.index),source);
    if (base) return {...base,description:detail[1]};
    return;
  }
  const raw=line.normalize("NFKC").trim().replace(/^(?:你|宿主)?(?:已|成功)?(?:获得了?|得到|领取了?|获赠|奖励|发放|解锁|习得了?|学会了?)?\s*[:：]?\s*/,"");
  if (!raw || rejected.test(raw) || /^(?:无|空|已发放|已到账|已领取|任务完成|发放成功|奖励到账|到账|已入账|已存入|已放入|领取成功|恭喜|暂无|无奖励|请查看|存入背包|你|他|她|若|待|可在|条件|目标|宿主|任务|提示|提示音|惩罚|内容|效果|下次|扣除|失去|消耗|需求|需要|归属|赠给|发给|给了|收件人|接收人|转交|发放给)(?:$|[:：]|.*背包|.*[你他她])/.test(raw)) return;
  const points=raw.match(/^(?:修为|功力)(?:点数?|值)?\s*[:：]?\s*(?:增加|提升|增长|\+)?\s*(\d{1,7})(?:年|点)?(?:修为)?$/) || raw.match(/^(\d{1,7})(?:年|点)修为$/);
  if (points) return Number(points[1]) ? {kind:"points",name:"修为",amount:Number(points[1]),source} : undefined;
  const realm=raw.match(/^(?:境界(?:提升|突破)?|突破)(?:至|到|为)?[:：]?\s*(.{1,20})$/);
  if (realm) return {kind:"realm",name:clean(realm[1]),amount:1,source};
  const buff=raw.match(/^(?:(?:增益|状态|buff|永久)[:：]?)?(.*?)(气血|生命|真气|内力|速度|身法|攻击|防御)(?:上限|力)?\s*(?:\+|提升|增加)\s*(\d{1,4})(?:[ (]*(?:持续)?(\d{1,4})回合\)?)?$/i);
  if (buff && Number(buff[3])) return {kind:"buff",name:clean(buff[1])||buff[2],stat:stats[buff[2] as keyof typeof stats],amount:Number(buff[3]),duration:buff[4]? Math.max(1,Number(buff[4])):undefined,source};
  if (/^(?:修为|功力|境界|增益|状态|buff|已|请|可领取|成功发放|领取|发放|任务|条件|需要|若|恭喜|你|他|她|当你|奖励|宿主)|获得|给了|发给|将于|发放至|存入|背包|[\-+%]/i.test(raw)) return;
  const manual=/^(?:秘籍|功法秘籍|残卷|秘笈|书册)|(?:秘籍|秘笈|残卷)$/.test(raw);
  const art=!manual && /^(?:功法|技能|被动|武学|灌顶|直接掌握|掌握|习得|学会)|^(?:学会|习得)/.test(line.replace(/^(?:获得|奖励)[:：]?/,"").trim());
  const value=clean(raw.replace(/^(?:物品|道具|装备|丹药|法宝|功法秘籍|秘籍|秘笈|书册|技能|功法|被动|武学|灌顶|直接掌握|掌握|习得|学会)[:：]?\s*/,"").replace(/(?:》|」)(?:秘籍|秘笈|残卷)$/, "》"));
  const count=value.match(beforeName) || value.match(afterName);
  const amount=count ? quantity(count[1]||count[2]) : 1;
  const name=(count ? value.replace(count[0],"") : value).trim();
  if (!Number.isSafeInteger(amount) || amount<1 || amount>99999 || !/^[\p{L}\d· _-]{1,36}$/u.test(name) || /^\d+$/.test(name) || name in Object.prototype) return;
  return {kind:manual?"manual":art?"art":"item",name,amount,source};
}

export function parseReceipts(text:string,names:string[],hero:string) {
  const grants:Grant[]=[];
  const seen=new Set<string>();
  const mentions:string[]=[];
  const safe=text.replace(/“[^”]*”|"[^"]*"|‘[^’]*’/g,"");
  for (const paragraph of safe.split(/[。\n]/).slice(-180)) {
    const line=paragraph.trim().normalize("NFKC").replace(/^【(叮[^】]+)】$/,"$1");
    if (!line || line.length>600) continue;
    const box=line.match(/【([^】]{1,48})】/);
    const named=names.find(n=>box?.[1]===n || box?.[1].startsWith(n+"·") || line.startsWith(n+"提示") || line.startsWith(n+"发放"));
    const chime=/(?:^|[，,:：!])\s*叮+(?:咚)?[!:,，、\s—~]+/.test(line);
    const generic=/^【系统(?:提示|奖励|通知|播报|结算)?】/.test(line);
    if (!named && !chime && !generic) continue;
    mentions.push(line);
    const source=named || (names.length===1 ? names[0] : "");
    const evidence=line.replace(/\([^()]*\)/g,s=>/未领取|待发|失败|取消|撤销|预览/.test(s)?s:"");
    if (!source || rejected.test(evidence) || /(?:发给|奖励给|转交给|发放给|归属|发放至|送至)(?!你|宿主)/.test(evidence)) continue;
    let body=line.replace(/^.*?叮+(?:咚)?[!:,，、\s—~]+/,"").trim();
    if (box) {
      if (!named && !generic) continue;
      body=body.slice(body.indexOf("】")+1);
    }
    else if (named) body=body.slice(named.length).replace(/^提示[:：]?\s*/,"");
    const paid=box?.[1]===source+"·发放";
    body=body.replace(/^[:：\s]+/,"").replace(/^(?:任务完成|任务成功|签到成功|挑战成功|达成成就|恭喜)[!,:，\s]*/,"");
    body=body.replace(/^(?:宿主|你)[,!]+/,"");
    if (body.startsWith(hero)) body=body.slice(hero.length);
    const once=body.match(/^((?:首次|首通|首杀|新手礼包|唯一)[^:!，,;]{0,32})[:!，,;]/);
    if (once) body=body.slice(once[0].length);
    const prefix=body.match(/^(?:你|宿主)?(?:已|成功)?(?:获得了?|得到|领取了?|获赠|奖励(?:已发放|发放成功|发放完毕|已到账|到账)?|发放(?:奖励)?|解锁|已到账|到账|收获)[:!,，\s]*/);
    if (!prefix && !paid && !once && !/^(?:修为|境界|掌握|学会|习得|灌顶)/.test(body)) continue;
    body=body.slice(prefix?.[0].length||0).replace(/(?:已放入|已存入|已收入|已进入|已发放至)(?:你的|宿主)?背包.*$/,"");
    body=body.replace(/\([^()]*\)/g,s=>s.replace(/[,、;!]/g,"，"));
    for (const part of body.split(/[;、]|[,，](?=\s*(?:物品|道具|装备|丹药|法宝|功法|秘籍|掌握|增益|状态|修为|境界|获得|奖励|技能|[「《]))/).slice(0,16)) {
      const grant=parseGrant(part.split(/[!,]/)[0].trim(),source);
      if (!grant) continue;
      const key=[source,grant.kind,grant.name,grant.stat].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      if (once) grant.once=once[1]+"|"+key;
      grants.push(grant);
    }
  }
  return {grants,mentions};
}
