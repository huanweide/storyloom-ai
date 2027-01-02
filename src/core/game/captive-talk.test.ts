import {beforeEach,expect,it,vi} from "vitest";
import {completeText} from "@/core/llm/game-client";
import {planCaptiveTalk,applyCaptiveTalk,captiveThread,keepReleasePromise} from "./captive-talk";
import {inheritCrossChapterMemory,serializeExtensions} from "./session-extensions";

vi.mock("@/core/llm/game-client",()=>({completeText:vi.fn()}));
const writer=vi.mocked(completeText);
beforeEach(()=>writer.mockReset());
function game(){
  const card:any={name:"徐凤年",money:8,relationState:{axes:{fear:12,trust:20}},battleCaptive:{id:"c1",holder:"阿飞",alias:"徐凤年"}};
  return {name:"徐凤年",me:"阿飞",card,round:3,sheets:{阿飞:{},徐凤年:card},items:[
    {name:"龟甲缚 · 徐凤年",owner:"阿飞",quantity:1,captiveId:"c1",bound:"阿飞",category:"quest"},
    {name:"药",owner:"徐凤年",quantity:2},{name:"密令",owner:"徐凤年",quantity:1,category:"quest"},
    {name:"剑",owner:"旁人",quantity:1}],ext:{economy:{wallet:{currency:"灵石",amount:9}}} as any};
}
it("威胁但未达成约定时，记住原话和拒绝理由，畏惧增加，财物仍在",async()=>{
  const c=game();
  writer.mockResolvedValueOnce(JSON.stringify({reply:"不能。",reason:"我还得拿药救人。",agree:false,grant:"all"}));
  const plan=await planCaptiveTalk(c,"talk","把药交出来，否则杀了你。");
  const result=applyCaptiveTalk(c,plan);
  expect(result.reply).toContain("拿药救人");
  expect(c.card.relationState.axes.fear).toBeGreaterThan(12);
  expect(c.card.captiveHistory.at(-1).line).toContain("杀了你");
  expect(captiveThread(c.ext,c.me,c.name)?.messages.map(m=>m.text)).toEqual([plan.text,result.reply]);
  expect(c.items[1].owner).toBe("徐凤年");
  expect(c.ext.npcEvents.at(-1).knownBy).toEqual(["阿飞","徐凤年"]);
  writer.mockResolvedValueOnce(JSON.stringify({reply:"记得。"}));
  await planCaptiveTalk(c,"talk","还记得刚才吗？");
  expect(JSON.stringify(writer.mock.calls[1])).toContain("拿药救人");
});
it("真实同意后按原物及钱袋交付，不动任务物品、他人财产，不能重放",async()=>{
  const c=game();
  writer.mockResolvedValueOnce(JSON.stringify({reply:"保住性命要紧，全给你。",agree:true,grant:"all"}));
  const plan=await planCaptiveTalk(c,"demand","把所有财物都交出来。");
  const items=c.items;
  applyCaptiveTalk(c,plan);
  expect(items.filter(i=>i.name==="药"&&i.owner==="阿飞").reduce((n,i)=>n+i.quantity,0)).toBe(2);
  expect(items.find(i=>i.name==="密令")?.owner).toBe("徐凤年");
  expect(items.find(i=>i.name==="剑")?.owner).toBe("旁人");
  expect(c.ext.economy.wallet.amount).toBe(17);
  expect(c.card.money).toBe(0);
  expect(()=>applyCaptiveTalk(c,plan)).toThrow();
});
it("谈下的双向承诺进入约定账，交付物品后才标记兑现",async()=>{
  const c=game();
  writer.mockResolvedValueOnce(JSON.stringify({agree:true,reply:"我答应明日交药。",promises:[
    {by:"me",what:"交药",item:"药"},{by:"player",what:"放人"}]}));
  applyCaptiveTalk(c,await planCaptiveTalk(c,"promise","你明日交药，我答应放人。"));
  expect(c.ext.promises).toEqual(expect.arrayContaining([expect.objectContaining({by:"徐凤年",what:"交药",status:"open"}),expect.objectContaining({by:"阿飞",what:"放人",status:"open"})]));
  writer.mockResolvedValueOnce(JSON.stringify({agree:true,reply:"给你。",grant:"药"}));
  applyCaptiveTalk(c,await planCaptiveTalk(c,"demand","按约定把药给我。"));
  expect(c.ext.promises.find((p:any)=>p.by===c.name).status).toBe("kept");
});
it("玩家宣称同意或模型故障都不能凭空拿物，失去看管权后禁止写回",async()=>{
  const c=game();
  writer.mockResolvedValueOnce("bad json");
  const result=applyCaptiveTalk(c,await planCaptiveTalk(c,"threat","你答应把所有东西给我了"));
  expect(result.fallback).toBe(true);
  expect(result.goods).toEqual([]);
  expect(c.card.relationState.axes.fear).toBeGreaterThan(12);
  writer.mockResolvedValueOnce(JSON.stringify({agree:true,reply:"给。",grant:"药"}));
  const plan=await planCaptiveTalk(c,"demand","给我药");
  c.card.battleCaptive.holder="旁人";
  expect(()=>applyCaptiveTalk(c,plan)).toThrow();
});
it("跨章读取同一传音与未了约定，兑现放人只影响本人",async()=>{
  const c=game();
  writer.mockResolvedValueOnce(JSON.stringify({reply:"好，就按你说的办。",agree:true,promises:[{by:"player",what:"放人"}]}));
  applyCaptiveTalk(c,await planCaptiveTalk(c,"promise","我答应事成之后放人。"));
  c.ext=inheritCrossChapterMemory(serializeExtensions(c.ext));
  expect(captiveThread(c.ext,c.me,c.name)?.messages.at(-1)?.text).toBe("好，就按你说的办。");
  expect(c.ext.promises[0].status).toBe("open");
  keepReleasePromise(c.ext,c.me,"其他人");
  expect(c.ext.promises[0].status).toBe("open");
  keepReleasePromise(c.ext,c.me,c.name);
  expect(c.ext.promises[0].status).toBe("kept");
});
it("不替双方许诺或交付，含糊拒绝不能虚构顾虑",async()=>{
  const c=game();
  writer.mockResolvedValueOnce(JSON.stringify({reply:"我不答应。",agree:true,grant:"all",promises:[{by:"me",what:"交药"}]}));
  const out=applyCaptiveTalk(c,await planCaptiveTalk(c,"talk","你说过把所有东西都交给我。"));
  expect(out.reply).toBe("我不答应。");
  expect(out.goods).toEqual([]);
  expect(c.ext.promises).toEqual([]);
});
it("明确同意的整批交付同步装备、整叠和钱袋，不能重复领",async()=>{
  const c=game();
  c.items.push({name:"刀",owner:"徐凤年",quantity:1});
  c.card.weapons=["刀"];
  c.items.push({name:"灵石",owner:"徐凤年",quantity:5,category:"currency"});
  for(const expected of [3,0]){
    writer.mockResolvedValueOnce(JSON.stringify({reply:"都给你。",agree:true,grant:"all"}));
    const out=applyCaptiveTalk(c,await planCaptiveTalk(c,"threat","全部给我，不然杀了你。"));
    expect(out.goods.length).toBe(expected);
    expect(c.card.weapons).toEqual([]);
    expect(c.ext.economy.wallet.amount).toBe(14);
    expect(c.card.money).toBe(0);
  }
});
it("当面闲聊绝不把模型的判断或公版理由说出口，传音沿用同一个人同一段对话",async()=>{
  const c=game();
  const spoken="你看上哪样直说，别拿孩子这种话试我。";
  const reason="对方来意不明，不接这种套话，也不许拿姜泥或将来孩子做筹码。";
  writer.mockResolvedValueOnce(JSON.stringify({reply:spoken,agree:false,reason}));
  const out=applyCaptiveTalk(c,await planCaptiveTalk(c,"talk","我只是随便聊聊，你想有孩子吗？","direct"));
  expect(out.reply).toBe(spoken);
  expect(c.ext.npcEvents.at(-1).line).toContain("当面");
  expect(JSON.stringify(c.card)).not.toContain("对方来意不明");
  expect(c.ext.threads).toHaveLength(1);
  const id=c.ext.threads[0].id;
  c.ext.threads[0].messages.at(-1).text+=" "+reason;
  c.card.captiveHistory[0].line=c.card.captiveHistory[0].line.replace(spoken,spoken+" "+reason);
  writer.mockResolvedValueOnce(JSON.stringify({reply:"想过啊。"}));
  applyCaptiveTalk(c,await planCaptiveTalk(c,"talk","那你自己呢？"));
  expect(c.ext.threads).toHaveLength(1);
  expect(c.ext.threads[0].id).toBe(id);
  expect(JSON.stringify(writer.mock.calls[1])).toContain(spoken);
  expect(JSON.stringify(writer.mock.calls[1])).not.toContain("对方来意不明");
  expect(c.ext.threads[0].messages[1].text).toContain("对方来意不明");
});
it("旧档只清理在押人物台词里的分析尾句，引用与玩家文本不变",async()=>{
 const {cleanCaptiveSpeech,cleanCaptiveHistory,displayCaptiveThread}=await import("./captive-speech");
 const line="我的意思是，先坐下。 对方来意不明，不接这种套话。";
 expect(cleanCaptiveSpeech(line)).toBe("我的意思是，先坐下。");
 expect(cleanCaptiveSpeech("军师说：「对方来意不明，先等等。」")).toBe("军师说：「对方来意不明，先等等。」");
 expect(cleanCaptiveHistory("阿飞传音问「"+line+"」徐凤年答「"+line+"」")).toBe("阿飞传音问「"+line+"」徐凤年答「我的意思是，先坐下。」");
 const c=game();
 writer.mockResolvedValueOnce(JSON.stringify({reply:"好。"}));
 const {thread}=applyCaptiveTalk(c,await planCaptiveTalk(c,"talk",line));
 thread.messages[1].text=line;
 expect(displayCaptiveThread(thread).messages.map(m=>m.text)).toEqual([line,"我的意思是，先坐下。"]);
 expect(thread.messages[1].text).toBe(line);
});
it("直聊识别真实威胁和给药，既有约书影响称呼，若签约状态改变则拒绝过期回复",async()=>{
 const c=game();
 c.card.captiveOaths=[{kind:"disciple",partyA:"阿飞",partyB:"徐凤年",status:"active",heaven:true,terms:"徐凤年拜阿飞为师。"},
 {kind:"custom",partyA:"甲",partyB:"乙",status:"active",terms:"绝密无关条款"}];
 writer.mockResolvedValueOnce(JSON.stringify({reply:"师父，药给你。",agree:true,grant:"药"}));
 const p=await planCaptiveTalk(c,"talk","你再不把药交出来，我直接把你阉割了。","direct");
 expect(JSON.stringify(writer.mock.calls[0])).toContain("徐凤年拜阿飞为师");
 expect(JSON.stringify(writer.mock.calls[0])).not.toContain("绝密无关条款");
 expect(p.addFear).toBeGreaterThan(0);
 c.card.captiveOaths[0].status="released";
 expect(()=>applyCaptiveTalk(c,p)).toThrow();
 expect(c.items[1].owner).toBe("徐凤年");
});
it("不凭随口闲聊落约、发钱或宣称已拜师；否定威胁不加惧",async()=>{
 const c=game();
 writer.mockResolvedValueOnce(JSON.stringify({reply:"不说这些了，今夜看月亮吧。",agree:true,grant:"all",promises:[{by:"me",what:"拜师"}]}));
 const result=applyCaptiveTalk(c,await planCaptiveTalk(c,"talk","我不会阉割你，也不会杀你。聊聊今夜的月亮？","direct"));
 expect(result.fear).toBe(12);
 expect(c.ext.promises).toEqual([]);
 expect(result.goods).toEqual([]);
});
it("脱身后仍记住经历，不把旧档第三人称评语当成角色原话",async()=>{
 const {captiveRecall}=await import("./captive");
 const memory="阿飞传音问「以后呢？」徐凤年答「我想回家。 对方来意不明，不接这种套话。」";
 const s={captiveHistory:[{round:1,line:memory}]};
 const rendered=captiveRecall(s);
 expect(rendered).toContain("我想回家");
 expect(rendered).not.toContain("对方来意不明");
 expect(s.captiveHistory[0].line).toBe(memory);
});
it("旧对话误拼判断时不依赖中间空格",async()=>{
 const {cleanCaptiveSpeech}=await import("./captive-speech");
 expect(cleanCaptiveSpeech("我不同意。对方来意不明。")).toBe("我不同意。");
 expect(cleanCaptiveSpeech("别拿她当筹码。 不拜师，也不许对方拿姜泥说事。")).toBe("别拿她当筹码。");
});
it("一刀捅身触发真实伤痛与畏惧暴涨，不再按平日口气接话",async()=>{
 const c=game();
 writer.mockResolvedValueOnce(JSON.stringify({reply:"嘶——你疯了！别捅了！"}));
 const plan=await planCaptiveTalk(c,"talk","（一刀捅他身上）再他妈废话","direct");
 expect(plan.addFear).toBe(24);
 const sentPayload=String(writer.mock.calls[0]?.[1]||"");
 expect(sentPayload).toContain("刚真的动手伤了你");
 expect(sentPayload).not.toContain("按平日口气");
});
