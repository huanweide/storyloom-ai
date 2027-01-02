import { describe, it, expect } from "vitest";
import { buildOffscreenScenePrompt, normalizeOffscreenScenes, parseOffscreenSceneAnswer } from "./offscreen-scene";
import { personalRecall, visibleReactions, listeningContext, readSceneSound } from "./offscreen-memory";
import { inheritCrossChapterMemory, parseExtensions, serializeExtensions } from "./session-extensions";

const prose = "小青把鞋捧到鼻尖，心想：原来她说的是真的。她又拿起一只。院里没人，她自己问自己：“还有一只呢？”鞋底下露出一片小小的花瓣，她把它揣进了袖子。她幻想阮白来找她。真来了，她才舍不得把花还回去。";
const response = {
  title: "花瓣", cast: ["小青"], body: prose, medium: "景趣", place: "水房", outcome:"花瓣收进袖里。",
  memories: [{who:"小青", fact:"我把花瓣藏在袖里", thought:"她幻想阮白来找她。真来了，她才舍不得把花还回去。", cue:"被问到鞋时摸一下袖口"},
    {who:"阮白",fact:"我知道她的心事"}, {who:"旁人",fact:"我在听"}],
  audible:"还有一只呢？",
};
const opts = { round:3, sessionId:"s", playerName:"阮白", allowedNames:["青鸾"], addresses:new Map([["小青","青鸾"]]) };
function stored() {
  const scene = parseOffscreenSceneAnswer(JSON.stringify(response),opts)!;
  const data = serializeExtensions({causality:[],declaredFacts:[],goals:[],offscreenScenes:[scene]});
  return parseExtensions(data).offscreenScenes!;
}
describe("幕后是主角不知道的私事",()=>{
  it.each(["self","auto","world"] as const)("新幕和续写都用贴身的第三人称，旧稿不决定新段人称 %s",focus=>{
    const input={round:3,playerName:"阮白",focus,cast:[{name:"青鸾"}]};
    const old={...stored()[0],body:"我把那双鞋提了起来。"};
    for(const pr of [buildOffscreenScenePrompt(input),buildOffscreenScenePrompt({...input,continueFrom:old})]){
      expect(pr.system).toContain("第三人称");
      expect(pr.system).not.toMatch(/第一人称心声|第一人称，具体到/);
      expect(pr.user).toContain("第三人称");
    }
  });
  it("新幕的私念必须原样出现在正文，旧幕记忆保留",()=>{
    const trail = "她会应的。她更怕的是应完了，还想听他再叫一声。";
    const old = {...response, body:prose + "她不肯往下想了。", memories:[{who:"青鸾",fact:"她藏好花瓣。",thought:trail}]};
    const accepted = parseOffscreenSceneAnswer(JSON.stringify(old),opts)!;
    expect(accepted.body).toBe(old.body);
    expect(accepted.memories?.[0].thought).toBeUndefined();
    expect(accepted.memories?.[0].fact).toBe("她藏好花瓣。");
    const complete = parseOffscreenSceneAnswer(JSON.stringify({...old, body:prose + trail}),opts)!;
    expect(complete.memories?.[0].thought).toBe(trail);
    const archived = normalizeOffscreenScenes([{...accepted,memories:old.memories}])[0];
    expect(archived.memories?.[0].thought).toBe(trail);
  });
  it("摘录末尾误把逗号收成句号，只还原正文原字，不补写心声", () => {
    const line = "掌柜盼着那姑娘明儿还来赊账";
    const body = prose + line + "，提笔又记两文。";
    const parse = (thought:string) => parseOffscreenSceneAnswer(JSON.stringify({
      ...response, body, memories:[{who:"青鸾",fact:"她收好了账本。",thought}],
    }), opts)!;
    const next = parse(line + "。");
    expect(next.memories?.[0].thought).toBe(line);
    expect(next.body).toBe(body);
    expect(parse(line + "还要天天来。").memories?.[0].thought).toBeUndefined();
    expect(parse("赊账。").memories?.[0].thought).toBeUndefined();
  });
  it("正文示例区分性格，不预设发火或套具体人物",()=>{
    const {system}=buildOffscreenScenePrompt({round:3,playerName:"甲",cast:[{name:"店家"}]});
    expect(system).toContain("巡夜");
    expect(system).toContain("掌柜");
    expect(system).toContain("剑客");
    expect(system).toContain("怨气");
    expect(system).toContain("逐字摘录");
    expect(system).not.toMatch(/小青|青鸾|墨渊|神君|阮白|她怕自己会应/);
  });
  it("可以纯内心，无需偷听或被撞破",()=>{
    const {system}=buildOffscreenScenePrompt({round:3,playerName:"阮白",focus:"self",cast:[{name:"青鸾"}]});
    expect(system).toContain("主角不知道");
    expect(system).toContain("独白");
    expect(system).not.toMatch(/逼她自己圆场|挑一个出人意料的岔子/);
    expect(system).toContain("memories");
  });
  it("小名归到本人，亲历和幻想分开，不能给不在场的人添加记忆",()=>{
    const scenes=stored();
    expect(scenes[0].memories).toEqual([{...response.memories[0],who:"青鸾"}]);
    expect(inheritCrossChapterMemory({offscreenScenes:scenes}).offscreenScenes?.[0].memories).toEqual(scenes[0].memories);
    expect(normalizeOffscreenScenes(scenes)).toEqual(scenes);
  });
  it("只有本人能记起私念，普通正文只看得见在场者的外在反应",()=>{
    const rows=stored();
    expect(personalRecall(rows,"小青",opts.addresses).join("")).toContain("幻想阮白");
    expect(personalRecall(rows,"阮白")).toEqual([]);
    expect(personalRecall(rows,"墨渊")).toEqual([]);
    expect(visibleReactions(rows,["青鸾"],"阮白")).toContain("摸一下袖口");
    expect(visibleReactions(rows,["青鸾"],"阮白")).not.toMatch(/幻想|花瓣|袖里/);
    expect(visibleReactions(rows,["墨渊"],"阮白")).toBe("");
    expect(visibleReactions(rows,["青鸾"],"青鸾")).toBe("");
  });
  it("只有主动折返的当前回合能尝试听，不能抓取别人的心声",()=>{
    const rows=stored();
    const listen={action:"折回去偷听",sessionId:"s",round:3,player:"阮白",place:"廊下"};
    expect(listeningContext(rows,listen)).toContain("还有一只呢");
    expect(listeningContext(rows,listen)).not.toMatch(/幻想|花瓣|真的/);
    expect(listeningContext(rows,{...listen,action:"我走了"})).toBe("");
    expect(listeningContext(rows,{...listen,action:"我不想偷听"})).toBe("");
    for (const patch of [{round:4},{sessionId:"另一章"},{player:"青鸾"}]) {
      expect(listeningContext(rows,{...listen,...patch})).not.toContain("还有一只呢");
    }
  });
  it("说出口的话可摘录，心声、预想、无声和虚构的台词不行",()=>{
    const text="“今儿风大。”她低声说。又想：明日姑娘要是问“闻了没有”呢。";
    expect(readSceneSound(text,"","s",2)?.line).toBe("今儿风大。");
    expect(readSceneSound(text,"闻了没有","s",2)).toBeUndefined();
    for(const line of ["她心想：“这可不成。”","“这可不成。”她暗想。","她只在心里说：“这可不成。”","她叹了一口气。"]){
      expect(readSceneSound(line,"这可不成。","s",2)).toBeUndefined();
      expect(readSceneSound(line,"","s",2)).toBeUndefined();
    }
  });
  it("脑中排演的低声回答不在现场响起，真开口以后才有声音",()=>{
    const line="姑娘下回要洗，喊奴婢就是，别在广场上。";
    const future="真到了那一步，她大概会先把布绞干、叠齐，递回去，低声补一句：“"+line+"”";
    expect(readSceneSound(future,"","s",9)).toBeUndefined();
    expect(readSceneSound(future,line,"s",9)).toBeUndefined();
    expect(readSceneSound("她先会垂下眼，凑近些，低声说：“是。”","是。","s",9)).toBeUndefined();
    expect(readSceneSound(future+"。她把布放回篮里，低声说：“收工了。”","","s",9)?.line).toBe("收工了。");
  });
  it("多人同幕也各记各的，别把一人的幻想传给另一人",()=>{
    const raw={...response,body:prose+"墨渊在担心自己的事。",cast:["青鸾","墨渊"],memories:[...response.memories,{who:"墨渊",thought:"墨渊在担心自己的事。"}]};
    const scene=parseOffscreenSceneAnswer(JSON.stringify(raw),{...opts,allowedNames:["青鸾","墨渊"]})!;
    expect(personalRecall([scene],"墨渊").join("")).toContain("担心自己的事");
    expect(personalRecall([scene],"青鸾").join("")).toContain("幻想阮白");
    expect(personalRecall([scene],"墨渊").join("")).not.toContain("幻想阮白");
    expect(personalRecall([scene],"青鸾").join("")).not.toContain("担心自己的事");
  });
});
