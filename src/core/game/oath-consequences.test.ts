import {eventBondScore} from "./bond-stage";
import {custodyStamp} from "./captive-news";
import { describe,expect,it } from "vitest";
import { breakOath, oathPrompt, recordOathAction, revealOath } from "./oath-consequences";
import { adjustRepute, reputeOf } from "./reputation";
import { eventsOf } from "./world-memory";

function game(terms="阿飞应允：我不卖你。",heaven=false){
  const oath:any={id:"x",partyA:"阿飞",partyB:"徐凤年",kind:"custom",terms,heaven,status:"active",round:1,knownBy:["阿飞","徐凤年"]};
  const sheets:Record<string,any>={阿飞:{},徐凤年:{captiveOaths:[oath]},徐骁:{},茶客:{}};
  const ext:any={repute:adjustRepute(undefined,{name:"阿飞",fame:40}).book};
  return {oath,sheets,ext,me:"阿飞",name:"徐凤年",round:2};
}
describe("签约后按各自的条款与证据行动",()=>{
  it("无人见证的背弃留给当事人，知情后分别记住，不改名声和关系分",()=>{
    const c=game();
    const before=structuredClone(c.ext.repute);
    c.sheets.徐骁.personality="极重信义，最恨伪君子";
    c.sheets.茶客.personality="生意人，唯利是图";
    breakOath(c,"x","我决定不再遵守此约",["徐凤年"]);
    expect(c.sheets.徐骁.oathOpinions).toBeUndefined();
    expect(c.sheets.徐凤年.oathOpinions[0].by).toBe("阿飞");
    expect(eventBondScore(c.ext.npcEvents,"阿飞","徐凤年")).toBe(0);
    expect(c.oath.status).toBe("broken");
    expect(eventsOf(c.ext.npcEvents,"徐骁")).toEqual([]);
    expect(reputeOf(c.ext.repute,"阿飞").standing??0).toBe(0);
    revealOath(c,"x","徐骁");
    expect(eventsOf(c.ext.npcEvents,"徐骁").at(-1)?.line).toContain("失信");
    expect(c.ext.repute).toEqual(before);
    expect(c.sheets.徐骁.oathOpinions[0].opinion).toContain("伪君子");
    expect(c.sheets.茶客.oathOpinions).toBeUndefined();
    revealOath(c,"x","徐骁");
    expect(c.sheets.徐骁.oathOpinions).toHaveLength(1);
    revealOath(c,"x","茶客");
    expect(c.sheets.茶客.oathOpinions[0].opinion).toContain("担保");
    expect(c.ext.repute).toEqual(before);
    expect(()=>breakOath(c,"x","重复",[])).toThrow();
  });
  it("看过旧约不等于看见后来违约，见过买卖也不等于知晓约文",()=>{
    const c=game();
    revealOath(c,"x","茶客");
    recordOathAction(c,"sell",["徐骁"]);
    expect(c.oath.status).toBe("broken");
    expect(c.oath.breach.witnessedBy).toEqual(["阿飞","徐凤年"]);
    expect(eventsOf(c.ext.npcEvents,"茶客").every(e=>e.kind!=="promise_broken")).toBe(true);
    expect(reputeOf(c.ext.repute,"阿飞").standing??0).toBe(0);
    revealOath(c,"x","茶客");
    expect(c.sheets.茶客.oathOpinions[0].by).toBe("阿飞");
    expect(c.sheets.徐骁.oathOpinions).toBeUndefined();
    expect(reputeOf(c.ext.repute,"阿飞").standing??0).toBe(0);
  });
  it.each([["sell","我不会转卖徐凤年"],["kill","绝不杀你"],["castrate","不得阉割对方"]] as const)("普通约 %s 遇明确处置、见证和知约三者齐备才记失信", (action,promise)=>{
    const c=game("阿飞应允："+promise);
    revealOath(c,"x","徐骁");
    recordOathAction(c,action,["徐骁"]);
    expect(c.oath.breach.by).toBe("阿飞");
    expect(c.sheets.徐骁.oathOpinions[0].by).toBe("阿飞");
    expect(reputeOf(c.ext.repute,"阿飞").standing??0).toBe(0);
  });
  it.each(["徐凤年应允：不会杀你。","徐凤年不再追究阿飞此次擒拿之事。","阿飞应允：你若交钱，我就不杀你。","阿飞应允：不杀你的弟弟。","阿飞应允：不杀他人。","阿飞应允：不杀你，除非你背叛。"])("不替模糊、条件、他人的约定自动执法 %s",terms=>{
    const c=game(terms,true);
    recordOathAction(c,"kill",["徐骁"]);
    expect(c.oath.status).toBe("active");
  });
  it("天道誓约拒绝直接毁约，先核完所有约书再改，不影响无关行动",()=>{
    const c=game("阿飞应允：绝不转卖你。",true);
    c.sheets.徐凤年.captiveOaths.unshift({...c.oath,id:"plain",heaven:false});
    expect(()=>breakOath(c,"x","反悔",[])).toThrow("天道");
    expect(()=>recordOathAction(c,"sell",[])).toThrow("天道");
    expect(()=>recordOathAction(c,"kill",[])).not.toThrow();
    expect(c.sheets.徐凤年.captiveOaths[0].status).toBe("active");
  });
  it("第三人不能代毁或展示。换成乙方时仍可对自己承担的条款背约",()=>{
    const c=game("徐凤年应允：不再追究。");
    expect(()=>breakOath({...c,me:"茶客"},"x","无关",[])).toThrow();
    expect(()=>revealOath({...c,me:"茶客"},"x","徐骁")).toThrow();
    breakOath({...c,me:"徐凤年",name:"阿飞"},"x","今日起我要重新追究",["徐骁"]);
    expect(c.oath.breach.by).toBe("徐凤年");
    expect(c.sheets.徐骁.oathOpinions[0].by).toBe("徐凤年");
    expect(reputeOf(c.ext.repute,"徐凤年").standing??0).toBe(0);
  });
  it("脱身后同地重逢带回约文与名分，旁人不知，知约的亲友不被当事人的条款束缚",()=>{
    const c=game("徐凤年拜阿飞为师，阿飞收徐凤年为徒。\n徐凤年应允：我不再追究。");
    c.oath.kind="disciple";
    expect(oathPrompt({...c,present:["茶客"]})).toBe("");
    const words=oathPrompt({...c,present:["徐凤年","茶客"]});
    expect(words).toContain("我不再追究");
    expect(words).toContain("师父");
    expect(words).not.toContain("茶客");
    revealOath(c,"x","徐骁");
    expect(oathPrompt({...c,present:["徐骁"]})).toContain("亲友");
    c.oath.status="released";
    expect(oathPrompt({...c,present:["徐骁","徐凤年"]})).toBe("");
  });
});
it("放人后出示、毁约仍使回合快照失效",()=>{
  const c=game();
  const old=custodyStamp(c.sheets);
  revealOath(c,"x","徐骁");
  expect(custodyStamp(c.sheets)).not.toBe(old);
  const shown=custodyStamp(c.sheets);
  breakOath(c,"x","我反悔了。",[]);
  expect(custodyStamp(c.sheets)).not.toBe(shown);
});
it.each([["sell","不再转卖"],["kill","不再杀害徐凤年"],["sell","绝不再将你转卖"]] as const)("天道誓言禁止与表态相悖的 %s 处置", (action,term)=>{
  const c=game("阿飞应允："+term,true);
  expect(()=>recordOathAction(c,action,[])).toThrow("天道");
});
it.each([["不杀你。若你逃走，我会追捕。","kill"],["不得杀害或转卖你","sell"],["不得杀害或转卖你","kill"],["不杀你、不转卖你。","sell"]] as const)("独立禁令不受下一句条件影响，识别并列禁令：%s / %s",(line,op)=>{
 const c=game("阿飞应允："+line,true);
 expect(()=>recordOathAction(c,op,[])).toThrow("天道誓言");
 expect(c.oath.status).toBe("active");
});
it("独自撕毁时远方签署人既没有经历也看不到违约，给他看证据才知情",async()=>{
 const {oathList}=await import("./captive-oath");
 const c=game();c.sheets.徐凤年.location="别处";
 breakOath(c,"x","不想再遵守",[]);
 expect(c.oath.breach.witnessedBy).toEqual(["阿飞"]);
 expect(eventsOf(c.ext.npcEvents,"徐凤年")).toEqual([]);
 expect(c.sheets.徐凤年.oathOpinions).toBeUndefined();
 expect(oathList(c.sheets,"徐凤年")[0].status).toBe("active");
 revealOath(c,"x","茶客");
 expect(c.sheets.徐凤年.oathOpinions).toBeUndefined();
 revealOath(c,"x","徐凤年");
 expect(oathList(c.sheets,"徐凤年")[0].status).toBe("broken");
 expect(c.sheets.徐凤年.oathOpinions[0].by).toBe("阿飞");
});
it("非当事人只在本人获得证据后才会在对话里记起",async()=>{
 const {privateOathVoice}=await import("./oath-opinion");
 const c=game();
 c.sheets.徐骁.personality="正直，极重信义";
 breakOath(c,"x","改主意了",["徐骁"]);
 expect(privateOathVoice(c.sheets,"徐骁","阿飞")).toContain("伪君子");
 expect(privateOathVoice(c.sheets,"茶客","阿飞")).toBe("");
 expect(privateOathVoice(c.sheets,"徐骁","茶客")).toBe("");
 expect(oathPrompt({...c,present:["徐骁","茶客"]})).toContain("伪君子");
});
