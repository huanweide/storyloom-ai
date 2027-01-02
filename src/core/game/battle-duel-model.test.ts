import { expect, it, vi } from "vitest";
import { begin, resolveExchange, step, type Context } from "./battle-exchange";

const model = vi.hoisted(() => vi.fn());
vi.mock("@/core/llm/game-client", () => ({
  getEffectiveConfig: async()=>({baseURL:"http://127.0.0.1",architectModel:"test-fixture"}),
  completeText:model,
}));
function game() {
  const c:Context={
    sagaId:"test",sessionId:"s",round:1,me:"沈青",items:[],
    sheets:{沈青:{place:"渡口",speed:20,abilities:["穿云掌"],ultimateLine:"未公开宣言"},陆云:{place:"渡口",speed:16,abilities:["落叶掌"]}},
    ext:{places:{current:"渡口"},partyMembers:[]},
  };
  const b=begin(c,{left:[c.me],right:["陆云"],mode:"spar"});
  b.queue=["p0","p1"];
  return {c,b};
}
it("生产入口一次请求兼顾角色应对与句意分类，模型不能直接裁决胜负",async()=>{
  const {c,b}=game();
  model.mockClear().mockResolvedValueOnce(JSON.stringify({action:"pass",motion:"seal",call:"bluff",reading:"bite",damage:999}));
  const s=await resolveExchange(c,b,{kind:"attack",skill:"穿云掌",target:"p1",battleId:b.id,revision:b.revision,
    note:"卡在他收脚的那一寸",speech:"后院起了烟。"});
  expect(model).toHaveBeenCalledTimes(1);
  const [system,prompt,opts]=model.mock.calls[0];
  expect(system).toContain("reading");
  expect(prompt).not.toContain("未公开宣言");
  expect(opts.json).toBe(true);
  expect(s.rounds.at(-1)?.moves[0].effects?.feedback).toContain("横步封路");
  expect(s.fighters[1].hp).toBeGreaterThan(0);
});
it("应对附言经模型归类为卸力时，保留本人选择，模型无权替换目标",async()=>{
  const {c,b}=game();
  b.queue=["p1","p0"];
  const p=step(c,b,{kind:"advance",battleId:b.id,revision:0});
  const input={kind:"respond",choice:"block",note:"跟着他的肘尖划出半圆",battleId:p.id,revision:p.revision};
  model.mockClear().mockResolvedValueOnce(JSON.stringify({motion:"yield",action:"run",hp:999}));
  const next=await resolveExchange(c,p,input);
  expect(model).toHaveBeenCalledTimes(1);
  expect(next.fighters[0].out).not.toBe(true);
  expect(next.rounds.at(-1)?.narration).toContain("沈青（跟着他的肘尖划出半圆）");
  expect(next.rounds.at(-1)?.moves[0].effects?.feedback).toContain("侧身卸劲");
});
it("预检与非法请求不动档案，不浪费模型调用",async()=>{
  const {c,b}=game();
  const original=structuredClone(c);
  model.mockClear();
  await expect(resolveExchange(c,b,{kind:"attack",target:"p8",battleId:b.id,revision:0})).rejects.toThrow();
  expect(c).toEqual(original);
  expect(model).not.toHaveBeenCalled();
});
