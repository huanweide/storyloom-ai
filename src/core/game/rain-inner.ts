import { applyRelationDelta } from "./relation-state";
import { relationFor, type RainState } from "./rain-house";
import { streetAlive } from "./town-residents";
import { spend } from "./rain-service";
import { rainPost } from "./workshop-presence";
import { workshopCity } from "./workshop-site";
import { now } from "./rain-books";

import { awayOnVisit } from "./cast-world";
import { TOWER_OWNER } from "./rain-names";
export {TOWER_OWNER};

export function separateKeeper(s: RainState) {
  const keeper=s.sheets.九娘;
  if (keeper?.origin !== "brothel-seed") return;
  if (["掌事","楼主","听雨楼楼主","听雨楼 · 楼主"].includes(keeper.role)) keeper.role="青楼掌事";
  if (keeper.title === "听雨楼 · 楼主") keeper.title="青楼 · 掌事";
  if (keeper.rainArt==="折扇截刃") {
    delete keeper.rainArt;
    delete keeper.rainPresence;
    delete keeper.rainPower;
    delete keeper.rainWords;
    if (keeper.portrait==="/portraits/rain-inner/jiuniang.webp") delete keeper.portrait;
  }
}

const residents = [
  {
    name:TOWER_OWNER, role:"楼主", age:32, gender:"女", art:"shenzhaowei", skill:"折扇截刃",
    appearance:"绯衣金线，乌发玉簪。眉目明艳，黑骨扇下系着歪耳白兔。",
    personality:"出手极快，护短。喜欢捏糖兔，偏把两只耳朵捏得一长一短。",
    speech:"处置楼务言简意赅，私下爱同人赌一碟糖霜。",
    background:"当年凭一柄黑骨扇，独自守过听雨楼的长阶。",
    want:"查清冒用楼印的人", greeting:"沈照微合扇，夹住窗外飞来的袖箭。她低头看了眼扇坠。“坏了，小兔的耳朵又折了。”",
    reply:"“你看出这是一只兔子了？”她把扇坠藏回袖中。“燕拾非说我捏的是羊。”",
    action:"试招",
  },
  {
    name:"林照雪",role:"护法",age:29,gender:"女",art:"lin",skill:"断水刀",
    appearance:"雪青窄袖，银护腕压住刀鞘。",personality:"沉默寡言，护送同伴从不失约。",
    speech:"先说去路，再报刀数。",background:"曾是押镖人，记得沿河每一处渡口。",
    want:"守住楼梯最后一级",greeting:"林照雪将刀柄转向自己，空出你身前的座位。",
    reply:"“怕人跟着就走西廊。我的刀认得自己人。”",action:"借护送",
  },
  {
    name:"裴砚",role:"掌印",age:32,gender:"男",art:"pei",skill:"双面篆",
    appearance:"青黑锦袍，腰间一方金印。",personality:"较真，遇旧案能熬一宿。",
    speech:"说话总留半句给人接。",background:"从前替钱庄辨票，曾为一张假契追到关外。",
    want:"寻回失窃的铜模",greeting:"裴砚把两张印纸对着灯叠在一起。",
    reply:"“瞧印角那一点缺口。真印是崩的，假印是刻的。”",action:"验印",
  },
  {
    name:"温芷",role:"医师",age:28,gender:"女",art:"wen",skill:"回春针",
    appearance:"豆青衣袖，手边放着一只绣药囊。",personality:"温和细心，见伤者必问清原委。",
    speech:"轻声慢语，问诊从不含糊。",background:"出身江南医馆，曾随行商穿过北地。",
    want:"给跑夜路的孩子备齐伤药",greeting:"温芷把茶盏推远，先替你搭了脉。",
    reply:"“少喝一杯凉茶，夜里就能少疼上一阵。”",action:"调息",
  },
  {
    name:"燕拾",role:"耳目",age:24,gender:"男",art:"yan",skill:"踏瓦无声",
    appearance:"乌青短衣，高束马尾，腕上只系一颗哑铃。",personality:"机敏，常拿楼里的猫替自己作证。",
    speech:"话说得快，笑起来先露一颗虎牙。",background:"沿街递信长大，闭眼也摸得清屋脊。",
    want:"查出谁在后门递假帖",greeting:"一截湿瓦摆到案上，燕拾正坐在窗框上晃脚。",
    reply:"“昨夜那人从屋顶走的。你猜怎么着？整条街的猫都醒了。”",action:"探信",
  },
];

// 旧存档允许同名异人。只把专用身份匹配的卡当成本人，不改已有游医或自建角色。
export function courtKey(s:RainState,name:string) {
  if (name===TOWER_OWNER) {
    const assigned=Object.keys(s.sheets).find(k=>s.sheets[k]?.office?.owner);
    if (assigned) return assigned;
  }
  const art=residents.find(x=>x.name===name)?.art;
  if(!art)return name;
  const found=Object.keys(s.sheets).find(k=>s.sheets[k]?.origin==="rain-inner" && s.sheets[k]?.rainIdentity===art);
  if(found)return found;
  if(name!==s.me && (!Object.hasOwn(s.sheets,name) || (s.sheets[name]?.origin==="rain-inner" && !s.sheets[name].rainIdentity)))return name;
  let key=name+"（听雨楼）",n=1;
  while(Object.hasOwn(s.sheets,key) || key===s.me)key=name+"（听雨楼"+(++n)+"）";
  return key;
}
export function present(s: RainState, name: string) {
  const p = s.sheets[name];
  const city = workshopCity(s.ext);
  const local = p?.office?.owner ? !p.status?.location || p.status.location==="听雨楼·楼主内室" : p?.origin === "rain-inner"
    ? p.city === city && p.status?.location === "听雨楼·楼主内室"
    : rainPost(s,name,city) || (p?.origin==="brothel-seed" && city==="落石镇" &&
        String(p.status?.location || "").startsWith("青楼·") && !p.city && !p.location && !p.place);
  return name !== s.me && !!p && !awayOnVisit(p,s.ext.clock) && streetAlive(p) && !p.away && !p.absent && !p.missing && !p.unavailable &&
    !p.travelling && !p.imprisoned && !p.status?.imprisoned && !p.status?.dead && !p.status?.away &&
    !p.status?.missing && !p.trainingState?.fainted && !p.rainCareer?.seat &&
    local;
}

export function seatCourt(s: RainState) {
  for (const person of residents) {
    const { role, art, want, skill, age, gender, appearance, personality, speech, background } = person;
    const name=courtKey(s,person.name);
    const old = s.sheets[name];
    if (old?.office?.owner) {
      old.rainIdentity=art;
      old.rainArt=old.abilities?.[0]||"";
      continue;
    }
    if (old && old.origin !== "rain-inner") continue;
    const owner=person.name===TOWER_OWNER;
    const born = {
      name, role:owner ? "听雨楼楼主" : role, age, gender, appearance, personality, speech, background,
      faction:"听雨楼", townRoom:"rain-inner",
      realm:owner ? "大宗师巅峰" : name==="林照雪" ? "宗师" : "先天",
      weapons:owner ? ["黑骨扇"] : name==="林照雪" ? ["断水刀"] : [],
      abilities:owner ? [skill,"听雨辨位","飞花摘叶","分水拂穴","踏雪无痕"] : [skill],
      ...(owner ? {arenaRank:"A",traits:["绝世扇法","护短","爱捏糖兔"]} : {}),
      origin:"rain-inner", city:workshopCity(s.ext), townVenue:"brothel",
      status:{location:"听雨楼·楼主内室",mood:"在值"}, title:"听雨楼 · " + role,
      core:{want, fear:"旧案重演", toward:"看你办事的分寸"},
      pursuit:{what:want,step:0,of:4,since:s.round,place:"听雨楼·楼主内室"},
      live:true, portrait:portrait(art),
    };
    s.sheets[name] = {
      ...born, ...old, rainArt:skill, rainIdentity:art,
      abilities:[...new Set([...(old?.abilities || born.abilities),...(owner ? ["眼神","腰劲","勾引"] :
        art==="wen" ? ["医理","毒理","调息","侍奉"] : art==="lin" ? ["拆招","步法","足技"] : [])])],
      ...(!old?.portrait || old.portrait===formerPortrait(art) ? {portrait:portrait(art)} : {}),
    };
  }
}

function portrait(art:string) {
  return "/portraits/rain-inner/" + art + ".webp";
}

function formerPortrait(art:string) {
  const map:Record<string,string>={
    shenzhaowei:"spare-red-heroine",lin:"spare-white-swordswoman",pei:"spare-cold-swordsman",
    wen:"wenlan",yan:"spare-young-swordsman",
  };
  return "/portraits/ancient/" + map[art] + ".webp";
}

export function courtView(s: RainState) {
  const spies=s.sheets[s.me]?.rainCareer?.tower?.hq?.spies as {agent:string;due:number}[]|undefined;
  return residents.map(p=>({...p,name:courtKey(s,p.name),label:p.name})).filter(p => present(s,p.name) && !spies?.some(t=>t.agent===p.name && t.due>now(s)) && s.sheets[p.name].rainIdentity === p.art).map(p => ({
    name:p.name, label:s.sheets[p.name]?.office?.owner?p.name:p.label, role:p.role, art:p.art,
    action:s.sheets[p.name]?.office?.owner?"过招":p.action,
    skill:s.sheets[p.name]?.office?.owner?s.sheets[p.name].rainArt:p.skill,
    greeting:s.sheets[p.name]?.office?.owner?p.name+"望向你。":p.greeting, last:s.sheets[p.name].rainWords?.[s.me]?.line as string | undefined,
    acted:s.sheets[p.name].rainWords?.[s.me]?.used === now(s),
    image:s.sheets[p.name]?.office?.owner?String(s.sheets[p.name].portrait||""):portrait(p.art),
  }));
}

export function speak(s: RainState, name: string, input: string, special: boolean) {
  const person = residents.find(p => courtKey(s,p.name) === name);
  if (!person || !courtView(s).some(p=>p.name === name)) throw Error("座位空着。");
  const card = s.sheets[name];
  const old = card.rainWords?.[s.me] || {};
  const question = String(input || "").trim().slice(0,100);
  if (special && old.used === now(s)) throw Error("这一班已经请过了。");
  let line = person.reply;
  if (!special && question) {
    if (/密单|悬赏|假印|接单/.test(question)) {
      line = person.name === "裴砚" ? person.reply : "“案头的印泥还湿着。先去找裴砚对印。”";
    } else if (/追|麻烦|躲/.test(question)) {
      line = person.name === "林照雪" ? person.reply : "“有人盯上你了？找照雪，先把尾巴甩掉。”";
    } else if (person.name === TOWER_OWNER && !/兔|扇|糖/.test(question)) {
      line = "沈照微轻敲扇骨。“" + question.slice(0,24) + "……这话我记住了。你若出事，亮我的印。”";
    }
    line = "你问「" + question + "」 " + line;
  }
  if (special && person.name === TOWER_OWNER) {
    spend(s.sheets[s.me],3);
    line = "你才拔出半寸，扇骨已抵住腕脉。沈照微噗嗤一笑。“这局算我赢，糖兔归我。”";
  }
  if (card.office?.owner) {
    line=special ? name+"在案前接了你一招。" : name+"听完"+(question?"「"+question+"」":"你的话")+"，把手里的事暂且搁下。";
  }
  if (special && person.name === "温芷") {
    spend(s.sheets[s.me],-18);
    line = "温芷起针，你的肩背慢慢松了。";
  }
  const first = old.met !== now(s);
  if (first) card.relationState = applyRelationDelta(relationFor(s,name),{trust:1,affection:1},"内室夜谈").next;
  card.rainWords = {...card.rainWords,[s.me]:{line,met:now(s),used:special ? now(s) : old.used}};
  return line;
}
