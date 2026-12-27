import { visitView } from "./town-visit";

// 一轮只抽一次。人物仍来自当前房间，事件仅提供叙事开端，结算沿用引擎。
const incidents: Record<string,string[]> = {
  market:["一张新贴的告示被雨水洇开，落款却刚补过","一枚铜钱从脚边滚过，远处有人急着找它"],
  "merchant-street":["门侧有两张货签，写着同一个单号，斤两却不同","隔壁传来讨价还价的尾声，提到这里少收了一件包裹"],
  blackmarket:["隔墙有人敲了三短一长四声，等着回应","一张折起的当票从门缝滑进来，日期是明天"],
  "erotic-shop":["一枚刻错字号的铜牌被留在手边","帘外有人问起一份迟迟没送到的订单"],
  arena:["场内忽然停鼓，看台另一头先响起喝彩","记分牌被翻到背面，露出一行被擦过的名字"],
  courtyard:["廊下响了一下，有封信从门下塞进来","门外响起轻敲，对方等了片刻又停手"],
  brothel:["一根琴弦断了，楼里传来的曲子却没停","门口的预约木签被人悄悄换了顺序"],
  dungeon:["墙后有节奏的回音，恰好错开了巡查的脚步","巡夜灯影一晃，门外传来两个人核对名册的低语"],
  workshop:["一把旧木尺背面藏着一串工匠记号","门边搁着件刚退回的木器，接缝里有张纸"],
  inn:["楼下有人朝掌柜比了个手势，又指了指楼上的房号","廊上有客人急着寻一串钥匙"],
  homes:["隔着墙，有两家人在争用同一口井","门上新贴的红纸露出一角旧姓氏"],
  manor:["门房将一封封口完好的拜帖退回，送信人没有走","一辆空车在巷口等了很久"],
  bank:["凭票上的朱印重叠了两次","隔壁有人在核对旧账，念出一个熟悉的地名"],
};

export function townEncounter(x:ReturnType<typeof visitView>, action:string, roll=Math.random()) {
  const awake = x.people.filter(n=>!x.sleeping.includes(n));
  const curious = action.includes("留意此地的动静");
  if(x.tavern&&!curious&&(x.entry.type==="inn"||awake.some(n=>action.includes(n))))return "";
  const near = awake[1] || awake[0];
  const pool = x.entry.infiltrated ? ["身后响起一声极轻的脚步，有人靠近了","附近有件东西还带着余温"] : x.closed ? ["有人在门外徘徊，瞧见紧闭的门就折回去","巡夜梆子渐近，门槛下露出半截封条"]
    : [...(incidents[x.v.venue]||[]), ...(near ? [
      near+"正为一件私事犹豫，主动试探一句，别急着说明缘由",
      near+"发现身边少了一件小东西，先按自己的性格行事"
    ]:[])];
  const chance = curious ? 1 : x.v.hot>1 ? 0.42 : 0.28;
  if (!pool.length || roll>=chance || /休息|入睡|独处|亲近|亲密/.test(action)) return "";
  return "本轮偶遇线索："+pool[Math.floor(roll/chance*pool.length)]+"。结合眼前动作自然带出一个细节，给玩家介入或离开的余地。禁止替玩家决定、擅发物品或强行唤醒睡者。";
}
