import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "./route";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { appendOffscreenScene } from "@/core/game/offscreen-scene";

const h = vi.hoisted(() => ({
  ext: {} as any,
  prose: vi.fn(),
  saga: { id: "g", playAsName: "阮白", characterSheets: {
    青鸾: { aliases: ["小青"], background: "大侍女" }, 小青: { background:"误建的人" },
  } },
}));
vi.mock("@/core/llm/game-client", () => ({ getEffectiveConfig: async () => ({}), completeText:h.prose }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  gameSession: {
    findUnique: async () => ({ id:"s", sagaId:"g", saga:h.saga, currentRound:4, extensions:h.ext, updatedAt:new Date() }),
    update: async ({data}:any) => { h.ext=data.extensions; },
  },
  gameState: { findMany: async () => [{ round:4, narrative:"“小青！”青鸾应了一声。" }] },
} }));
const url = "http://localhost/api/game/world/feed?sagaId=g&sessionId=s";
function request(data:object) {
  return new NextRequest(url,{ method:"POST",body:JSON.stringify({ sagaId:"g",sessionId:"s",...data }) });
}
const a = "小青提着鞋尖，挪到窗下，对着日头看了半晌。阮白那只鞋里不知什么时候钻进一粒小石头。她把它捏在指尖，拧着眉头问：“你怎么就没硌着她呢？”";
const b = "她把那粒石头往鞋里一扔，走到门口又折回来，连着磕了三下。石头滚进了柜底。她蹲下身，趴在地上往里瞧：“你可别再出来了，我不替你求情。”";
const answer = (body:string) => JSON.stringify({title:"鞋中石",medium:"景趣",cast:["小青"],body,outcome:"石头躲进柜底。"});
beforeEach(() => {
  h.ext={offscreenConfig:{everyRounds:2,enabled:true,autoFocus:"self"}};
  h.prose.mockReset();
});
describe("幕后面板",()=>{
  it("新幕与续幕都用游戏本的笔记，一次一份，笔记不进剧情",async()=>{
    const settings = h.saga as typeof h.saga & {worldSettings?: object};
    const notes = "别用整齐的对句";
    settings.worldSettings = {proseStyle:{notes,preset:"payoff"}};
    try {
      h.prose.mockResolvedValueOnce(answer(a)).mockResolvedValueOnce(answer(b));
      const first=await (await POST(request({focus:"self",hint:"小青独处"}))).json();
      expect(first.scene).toBeTruthy();
      settings.worldSettings = {proseStyle:{notes,preset:"grim"}};
      expect((await POST(request({continueSceneId:first.scene.id}))).status).toBe(200);
      expect(h.prose.mock.calls[0][0]).toContain("【装逼打脸】");
      expect(h.prose.mock.calls[1][0]).toContain("【黑深残】");
      expect(h.prose.mock.calls[1][0]).not.toContain("【装逼打脸】");
      expect(h.prose).toHaveBeenCalledTimes(2);
      for(const [sys,user] of h.prose.mock.calls) {
        expect(sys.match(/去AI味文风模板/g)).toHaveLength(1);
        expect(sys).not.toContain(notes);
        expect(user.split(notes)).toHaveLength(2);
        expect(user.indexOf(notes)).toBeGreaterThan(user.indexOf("青鸾"));
        expect(user.lastIndexOf("第三人称")).toBeGreaterThan(user.indexOf(notes));
      }
      expect(JSON.stringify(h.ext)).not.toContain(notes);
    } finally {
      delete settings.worldSettings;
    }
  });
  it("自定义文风从本轮开头切到系统末尾，关闭去AI味后续写保留原来的身份和结果格式",async()=>{
    const state = h.saga as typeof h.saga & {worldSettings?: object};
    const key = "开篇直接写脚步声。";
    const world = (layer:string, antiAi:boolean)=>({proseStyle:{customId:"s1",antiAi,antiLayer:"depth0",customStyles:[
      {id:"s1",title:"声色",raw:key,layer},{id:"s2",title:"不选",raw:"无关模板",layer:"system"},
    ]}});
    try {
      h.prose.mockResolvedValueOnce(answer(a)).mockResolvedValueOnce(answer(b));
      state.worldSettings=world("depth1",true);
      const first=await (await POST(request({hint:"小青独处",focus:"self"}))).json();
      expect(first.scene?.cast).toEqual(["青鸾"]);
      state.worldSettings=world("system",false);
      expect((await POST(request({continueSceneId:first.scene.id}))).status).toBe(200);
      const [[s1,u1],[s2,u2]]=h.prose.mock.calls;
      expect(u1.startsWith("【声色】")).toBe(true);
      expect(u1.indexOf("v4.0.0")).toBeGreaterThan(u1.indexOf("青鸾"));
      expect(s1).not.toContain(key);
      expect(s2).toContain(key);
      expect(u2).not.toContain(key);
      expect(s2+u2).not.toContain("去AI味");
      expect(u2).toContain(a);
      expect(u2).toMatch(/第三人称.*\n请直接输出符合要求的单个 JSON 对象。$/);
      expect(s1+u1+s2+u2).not.toContain("无关模板");
      expect(JSON.stringify(h.ext)).not.toContain(key);
    } finally { delete state.worldSettings; }
  });
  it("手动引子按本书称谓找人，性情只送去写这位人物，不回填给面板",async()=>{
    const saved = h.saga as typeof h.saga & { npcMemories?: Record<string,string[]> };
    saved.npcMemories = {青鸾:["【幕后称谓】管事","【幕后性情】最怕师姐听见旧账"]};
    h.prose.mockResolvedValueOnce(answer(a));
    try {
      const added=await (await POST(request({hint:"管事独自在门廊",focus:"self"}))).json();
      expect(added.scene?.cast).toEqual(["青鸾"]);
      expect(h.prose.mock.calls[0][1]).toContain("「管事」就是「青鸾」");
      expect(h.prose.mock.calls[0][1]).toContain("最怕师姐听见旧账");
      expect(JSON.stringify(added)).not.toContain("师姐听见旧账");
      expect(JSON.stringify(h.ext)).not.toContain("师姐听见旧账");
    } finally {
      delete saved.npcMemories;
    }
  });
  it("旧档读取、关闭自动、手点新幕、续听和重开仍是一人一幕",async()=>{
    const first=await (await GET(new NextRequest(url))).json();
    expect(first.config.everyRounds).toBe(0);
    expect(first.contacts.map((c:any)=>c.name)).not.toContain("小青");
    expect((await PATCH(request({config:{enabled:false}}))).status).toBe(200);
    h.prose.mockResolvedValueOnce(answer(a)).mockResolvedValueOnce(answer(b));
    const added=await (await POST(request({hint:"小青洗鞋",focus:"self"}))).json();
    expect(added.scene).toMatchObject({cast:["青鸾"],seq:1,body:a});
    const cont=await POST(request({continueSceneId:added.scene.id}));
    expect(cont.status).toBe(200);
    const reloaded=await (await GET(new NextRequest(url))).json();
    expect(reloaded.scenes).toHaveLength(1);
    expect(reloaded.scenes[0]).toMatchObject({id:added.scene.id,body:a+"\n\n"+b,seq:1,cast:["青鸾"]});
    expect(reloaded.config.enabled).toBe(false);
    expect(h.prose).toHaveBeenCalledTimes(2);
    expect(h.ext.npcEvents).toBeUndefined();
  });
  it("网页只看小说，私事留给当事人；续听后旧记忆还在",async()=>{
    const first=JSON.stringify({...JSON.parse(answer(a+"她在意青石，也在意她的脚。")), memories:[{who:"小青",thought:"她在意青石，也在意她的脚。"}]});
    h.prose.mockResolvedValueOnce(first).mockResolvedValueOnce(answer(b));
    const added=await (await POST(request({hint:"小青洗鞋"}))).json();
    expect(added.scene).not.toHaveProperty("memories");
    expect(added.scenes[0]).not.toHaveProperty("sound");
    await POST(request({continueSceneId:added.scene.id}));
    expect(h.ext.offscreenScenes[0].memories[0]).toEqual({who:"青鸾",thought:"她在意青石，也在意她的脚。"});
    const read=await (await GET(new NextRequest(url))).json();
    expect(read.scenes[0]).not.toHaveProperty("memories");
    expect(h.prose.mock.calls[1][1]).toContain("在意青石");
  });
  it("回合结算用最新幕号，保留生成期间手点的戏和开关",async()=>{
    h.prose.mockResolvedValueOnce(answer(a));
    const manual=await (await POST(request({hint:"小青"}))).json();
    const latest=parseExtensions(h.ext);
    const auto={...manual.scene,id:"auto",seq:1,body:b};
    const merged=mergeExtensions(h.ext,{offscreenScenes:appendOffscreenScene(latest.offscreenScenes,auto)});
    expect(merged.offscreenScenes?.map(s=>[s.seq,s.body])).toEqual([[1,a],[2,b]]);
    expect(appendOffscreenScene(merged.offscreenScenes,auto)).toHaveLength(2);
  });
  it("两次续写碰在一起，旧请求不能覆盖已经保存的新段落",async()=>{
    h.prose.mockResolvedValueOnce(answer(a));
    const manual=await (await POST(request({hint:"小青"}))).json();
    h.prose.mockImplementationOnce(async()=>{
      h.ext.offscreenScenes[0].body+="另一段已保存的续写。";
      return answer(b);
    });
    const cont=await POST(request({continueSceneId:manual.scene.id}));
    expect(cont.status).toBe(409);
    expect(h.ext.offscreenScenes[0].body).toBe(a+"另一段已保存的续写。");
  });
  it("跨书、续写目标消失、模型改人均不落档",async()=>{
    expect((await POST(request({sagaId:"other"}))).status).toBe(400);
    expect((await POST(request({continueSceneId:"gone"}))).status).toBe(404);
    h.prose.mockResolvedValueOnce(answer(a).replace("小青","小红"));
    expect((await POST(request({hint:"小青"}))).status).toBe(422);
    expect(h.ext.offscreenScenes).toBeUndefined();
  });
});
