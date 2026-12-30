import {arts,hear,type Scene} from "./rain-auction-social";
import type {RainLot} from "./rain-auction";

// 每件暗拍只验封一次。干预改变对手的应价或本场资格，不代替玩家递价。
export function checkSeals(scene:Scene,lot:RainLot,verb:"intercept"|"feint",seat:string|undefined) {
  const {c,label,present}=scene;
  if(!lot.sealed)return "这是明拍，席间没有封标。";
  if(lot.seller===c.me)return "寄主不得碰自己的标书。";
  if(lot.interference)return "这件已验封，不能再换标。";
  if(!seat || !lot.seats.includes(seat) || !present.includes(seat))return "席上找不到这封标书。";
  const skills=new Set(arts(c).filter(s=>/易容|巧手|伪装|妙手|偷窃|机关|暗手|移花接木/.test(s)));
  const watch=present.find(n=>n!==c.me && /巡捕|密探|暗探/.test(c.sheets[n]?.role));
  const guard=watch||present.find(n=>n!==c.me&&/守卫|护院|巡守/.test(c.sheets[n]?.role));
  const distracted=guard && scene.state.reactions.some(x=>x.person===guard && x.day===scene.day && ["困倦","失态","分心","退让"].includes(x.stance));
  const skill=skills.size+Number(label(c.me)!==c.me||distracted);
  const caught=!skills.size || skill<(watch?3:guard?2:1);
  const agent=guard?label(guard):"拍卖主人";
  if(caught) {
    lot.interference={kind:"caught"};
    const line=agent+"查出封口有异，当场收走"+label(c.me)+"这轮的号牌。";
    hear(scene,"auction_seal",line,seat,{reactionMode:"查场",nextHint:"本场不能再递价"});
    if (guard) {
      scene.state.reactions=scene.state.reactions.filter(x=>x.person!==guard || x.day!==scene.day);
      scene.state.reactions.push({person:guard,day:scene.day,stance:"目击",note:line});
    }
  } else {
    lot.interference={kind:verb,seat};
    const line=verb==="intercept"?label(seat)+"那封标书没能入匣。":label(seat)+"听了假标传出的虚价，又改了一次封书。";
    hear(scene,"auction_seal",line,seat,{reactionMode:verb==="intercept"?"缺标":"改标"},[c.me]);
  }
  return "";
}

