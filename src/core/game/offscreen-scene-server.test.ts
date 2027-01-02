import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateOffscreenSceneForSession } from "./offscreen-scene-server";
import { completeText } from "@/core/llm/game-client";
import { normalizeOffscreenScenes } from "./offscreen-scene";
vi.mock("@/core/llm/game-client", () => ({ completeText: vi.fn() }));
vi.mock("./battle-store", () => ({ readBattles: async () => [{ title:"无关的旧战",status:"finished" }] }));
vi.mock("@/lib/prisma", () => ({ prisma: { gameSagaChapter: { findMany: async () => [] } } }));

const body = "小青把两只鞋摆回原位，匀出半寸，瞧瞧，又把那半寸收了回来。她拿起左边那只嗅了一下。“姑娘真讲究呀。”门外咳了一声。她把那鞋供到案头，声气一下甜了三分：“奴婢说，姑娘真讲究呀。”";
const answer = { title:"差半寸", cast:["小青"], body, medium:"景趣", outcome:"左鞋上了供桌。" };
const options = {
  sagaId:"saga", sessionId:"s", round:5, playerName:"阮白", focus:"self" as const,
  hint:"我的侍女小青怎么洗我的鞋？她在背后怎么骂我？", ext:{},
  narrative:"旧事".repeat(800)+"“小青，”阮白把鞋往青鸾手边一递，“洗好送来。”青鸾低声答道：“姑娘放心。”",
  sheets: { 阮白:{ isPlayer:true }, 小青:{ title:"世家嫡女", personality:"懒骨头" },
    青鸾:{aliases:["小青"], background:"大侍女",personality:"寡言守礼，认死理",speech:"奴婢",relationNote:"贴身护卫"} },
};
describe("幕后实际生成入口", () => {
  beforeEach(() => { vi.mocked(completeText).mockReset().mockResolvedValue(JSON.stringify(answer)); });
  it("文风对所有人物生效，独处时的性情只给指定角色，称谓也能点中本人",async()=>{
    const npcMemories = {
      叶执: ["【幕后称谓】楼主", "【幕后性情】表面惜字如金，私下最怕输给师弟", "不准误读的普通记录"],
      其他人: ["【幕后性情】另一个人的私事"],
    };
    const sceneInput={ ...options, playerName:"客人", narrative:"楼上静了。", hint:"楼主一个人回房", npcMemories,
      sheets:{叶执:{role:"掌柜"},其他人:{},主角:{}} };
    const line="叶执在楼上数钱，铜板一枚一枚码进抽屉里。别人赌上十回，他在旁边笑十回。自己这一注投下去，连绳头上的铜钱都要咬一口，才想起这是他自家的银号。";
    vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({...answer,body:line,cast:["楼主"]}));
    const result=await generateOffscreenSceneForSession(sceneInput);
    expect(result?.cast).toEqual(["叶执"]);
    const [sys, first]=vi.mocked(completeText).mock.calls[0];
    expect(sys).toContain("脏话");
    expect(sys).toContain("气味");
    expect(sys).not.toMatch(/小青|青鸾|墨渊|阮白|亵裤|洗鞋|绿帽|石楠花/);
    expect(first).toContain("私下最怕输给师弟");
    expect(first).not.toMatch(/另一个人的私事|不准误读的普通记录/);
    await generateOffscreenSceneForSession({...sceneInput,hint:"其他人独自数钱"});
    expect(vi.mocked(completeText).mock.calls[1][1]).not.toContain("怕输给师弟");
    await generateOffscreenSceneForSession({...sceneInput,hint:"",continueFrom:result!});
    expect(vi.mocked(completeText).mock.calls[2][1]).toContain("私下最怕输给师弟");
    await generateOffscreenSceneForSession({...sceneInput,npcMemories:undefined});
    expect(vi.mocked(completeText).mock.calls[3][1]).not.toContain("怕输给师弟");
  });
  it("正文写清感官的具体联想和最难承认的愿望，传入在场和被谈及人物的性别",async()=>{
    await generateOffscreenSceneForSession({...options, npcMemories:{青鸾:["【幕后性情】面冷心热"]}, sheets:{
      ...options.sheets, 青鸾:{...options.sheets.青鸾,gender:"女"}, 叶执:{gender:"男",role:"掌柜"},
    }});
    const [system,user]=vi.mocked(completeText).mock.calls[0];
    expect(user).toMatch(/青鸾（[^）]*女/);
    expect(user).toMatch(/叶执（[^）]*男/);
    expect(system).toContain("具体名词");
    expect(user).toContain("第三人称");
    expect(user).not.toContain("第一人称心声");
    expect(user).not.toContain("她的原称或本名");
  });
  it("只写一人独处时，想到别人不带出第二人的私设和记忆",async()=>{
    const input={...options, hint:"只写小青独处，她想着楼主究竟怎么打算",
      sheets:{...options.sheets,叶执:{role:"掌柜"}},
      npcMemories:{叶执:["【幕后称谓】楼主","【幕后性情】藏了一个旧香囊"]}};
    const result=await generateOffscreenSceneForSession(input);
    expect(result?.cast).toEqual(["青鸾"]);
    const user=vi.mocked(completeText).mock.calls[0][1];
    expect(user).toContain("【点名人物】青鸾。");
    expect(user).not.toMatch(/旧香囊|【点名人物】.*叶执/);
    vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({...answer,cast:["叶执","小青"]}));
    expect(await generateOffscreenSceneForSession(input)).toBeNull();
  });
  it("独自前往不等于整场独角戏，明确会面要保留双方",async()=>{
    const input={...options, hint:"小青独自去见叶执，两人说话",sheets:{...options.sheets,叶执:{role:"掌柜"}}};
    vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({...answer,cast:["小青","叶执"]}));
    const result=await generateOffscreenSceneForSession(input);
    expect(result?.cast).toEqual(["青鸾","叶执"]);
  });
  it("不猜同一个称谓的两位主人，不给江湖戏注入对主角的私念",async()=>{
    const npcMemories={青鸾:["【幕后称谓】总管","【幕后性情】怕阮白问起碧玉簪"],另一位:["【幕后称谓】总管"]};
    const input={...options,npcMemories,sheets:{...options.sheets,另一位:{}},focus:"world" as const,hint:"总管的心事"};
    await generateOffscreenSceneForSession(input);
    const user=vi.mocked(completeText).mock.calls[0][1];
    expect(user).not.toMatch(/「总管」就是|碧玉簪/);
  });
  it("单人新幕认昵称、沿用原文声气，不夹带无关战报与错误卡", async () => {
    const scene = await generateOffscreenSceneForSession(options);
    expect(scene).toMatchObject({ cast:["青鸾"], body, medium:"景趣" });
    const [system,user] = vi.mocked(completeText).mock.calls[0];
    expect(system).toContain("景趣");
    expect(system).toContain("两面");
    expect(system).not.toContain(options.hint);
    for (const fact of [options.hint, "「小青」就是「青鸾」", "姑娘放心", "贴身护卫", "寡言守礼"]) expect(user).toContain(fact);
    expect(user).not.toMatch(/世家嫡女|无关的旧战|懒骨头/);
  });
  it("续旧幕认回本名，接末尾，不把原来的暗谋再记一遍", async () => {
    const old = { ...answer, body:"灯火".repeat(2999)+"门闩响了。", seq:4, round:2, id:"old", createdAt:1, turns:[], focus:"self" as const, hint:options.hint, plot:{owner:"青鸾",target:"某地",goal:"查旧案"} };
    const scene = await generateOffscreenSceneForSession({...options, continueFrom:normalizeOffscreenScenes([old])[0], hint:undefined});
    expect(scene).toMatchObject({id:"old",seq:4,cast:["青鸾"]});
    const stored = normalizeOffscreenScenes([scene])[0];
    expect(stored.body).toMatch(/门闩响了。\n\n小青/);
    expect(stored.body?.endsWith(body)).toBe(true);
    expect(vi.mocked(completeText).mock.calls[0][1]).toContain(options.hint);
  });
  it("别名点将优先于资料完整度，禁止同一人拆成两人对戏、临场改名或遗漏",async () => {
    const crowd = Object.fromEntries(Array.from({length:13},(_,i)=>["旁人"+i,{ title:"大侠", speech:"好", personality:"热心",faction:"名门" }]));
    const input = {...options,sheets:{...crowd,...options.sheets}};
    for (const wrong of [{cast:["旁人2"]}, { cast:["小青","翠儿"] }, {body:"小青转身把鞋递给青鸾。"+body}, { body:"小青对青鸾说：“你来洗。”"+body }]) {
      vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({...answer,...wrong}));
      expect(await generateOffscreenSceneForSession(input)).toBeNull();
    }
    expect((await generateOffscreenSceneForSession(input))?.cast).toEqual(["青鸾"]);
  });
  it("引子点名后不能只在名单写她，正文换成其他人",async()=>{
    const fake = { ...answer, body: body.replace("小青","另一个丫鬟") };
    vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify(fake));
    expect(await generateOffscreenSceneForSession(options)).toBeNull();
  });
  it("独角戏的牢骚不落暗谋，江湖戏不带主角原文",async()=>{
    vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({...answer, plot:{owner:"青鸾",target:"阮白",goal:"多骂两声"}}));
    expect((await generateOffscreenSceneForSession(options))?.plot).toBeUndefined();
    await generateOffscreenSceneForSession({...options,focus:"world",hint:"小青独自坐在廊下"});
    expect(vi.mocked(completeText).mock.calls[1][1]).not.toContain("阮白把鞋");
  });
});
