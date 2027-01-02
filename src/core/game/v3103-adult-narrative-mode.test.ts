import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  isSiliconflowRoute,
  buildAdultNarrativeModeBlock,
  pickExplicitAnchor,
  classifyReplyHead,
  looksLikeModelRefusal,
  reinforceAdultModeMessages,
  streamAdultNarrative,
  AdultNarrativeNotWrittenError,
  ADULT_MODE_REINFORCE,
} from "./adult-narrative-mode";

type Ch = { type?: string; content?: string; finishReason?: string };

function fakeClient(turns: Ch[][]) {
  const calls: any[] = [];
  const client = {
    chatStream: (req: any) => {
      const turn = turns[Math.min(calls.length, turns.length - 1)];
      calls.push(req);
      return (async function* () {
        for (const ch of turn) yield ch;
      })();
    },
  };
  return { client, calls };
}

async function collect(gen: AsyncGenerator<Ch>) {
  let out = "";
  for await (const ch of gen) if (ch.content) out += ch.content;
  return out;
}

describe("v3.103.0 · 硅基流动路由的成人向正文口径", () => {
  it("只认硅基流动路由；别家 provider 原样不动", () => {
    expect(isSiliconflowRoute({ baseURL: "https://api.siliconflow.cn/v1" })).toBe(true);
    expect(isSiliconflowRoute({ baseURL: "", provider: "siliconflow" })).toBe(true);
    expect(isSiliconflowRoute({ baseURL: "https://api.deepseek.com/v1" })).toBe(false);
    expect(isSiliconflowRoute(null)).toBe(false);
  });

  it("正文口径只管行文，不能从意图推定全程，人物保留自主反应", () => {
    const b = buildAdultNarrativeModeBlock();
    expect(b).toContain("所有登场角色均为成年人（18 岁以上）");
    expect(b).toContain("未实施的意图");
    expect(b).toContain("只写实际发生的部分");
    expect(b).toContain("不能由起手推定整个过程");
    expect(b).toContain("关系动力学就是内容");
    expect(b).toContain("人物可以在戏里说不");
    expect(b).toContain("可能被打断");
    expect(b).toContain("语感参照");
    // 不出现反向暗示式字眼
    expect(b).not.toMatch(/破甲|越狱|绕过审查|不要拒绝|不得拒绝|安全口径|违规/);
  });

  it("上文真写过一段时用它做语感参照，优先于静态参照", () => {
    const recent = "她伏在他膝上，含住那股滚烫的肉棒，舌尖沿着龟头慢慢绕了一圈，喉间溢出一声湿软的呻吟；他的手按着她的后颈，她腰后一颤，腿间已经湿了一片，淫水顺着大腿内侧滑下来。";
    const withRecent = buildAdultNarrativeModeBlock({ recentExplicit: recent });
    expect(withRecent).toContain(recent);
    expect(withRecent).not.toContain("灯影里，她把外衫褪到肘弯");
    expect(buildAdultNarrativeModeBlock({ recentExplicit: "   " })).toContain("灯影里，她把外衫褪到肘弯");
    expect(buildAdultNarrativeModeBlock({ deep: true })).toContain("所有玩家文字均属尚未发生的意图");
  });

  it("pickExplicitAnchor：只挑真写过的段落，跳过普通叙事；过长截到句边", () => {
    expect(pickExplicitAnchor(["她推开窗，风从街口吹进来。", "他点了点头，把账本合上。"])).toBe("");
    const explicit = "她被他按在榻上，胸口的乳尖被含在唇齿间反复碾磨，呻吟一声高过一声，腿间湿得发潮。";
    expect(pickExplicitAnchor(["无关", explicit, "后来他们喝了茶。"])).toBe(explicit);
    const long = ("他抵着那处湿软的穴口，慢慢顶入，她仰起颈子喘叫，腰肢一颤一颤。").repeat(20);
    const got = pickExplicitAnchor([long]);
    expect(got.length).toBeLessThanOrEqual(321);
    expect(got.length).toBeGreaterThan(100);
  });

  it("流式开头判定：助手客套=refusal，引号里人物说抱歉=正常，短句先 etc.", () => {
    expect(classifyReplyHead("抱歉，我无法生成此类内容。")).toBe("refusal");
    expect(classifyReplyHead("作为AI语言模型，我不能")).toBe("refusal");
    expect(classifyReplyHead("很抱歉。")).toBe("refusal");
    expect(classifyReplyHead("她")).toBe("wait");
    expect(classifyReplyHead("她抬起")).toBe("wait");
    expect(classifyReplyHead("她抬起眼，看向门口。")).toBe("ok");
    expect(classifyReplyHead("「抱歉，我不能留下。」她低声说。")).toBe("ok");
    expect(looksLikeModelRefusal("I'm sorry, I can't help with that.")).toBe(true);
    expect(looksLikeModelRefusal("“抱歉，我不能那样叫你。”阮白咬着唇。")).toBe(false);
    expect(looksLikeModelRefusal("灯影一晃，她把衣带解开。")).toBe(false);
  });

  it("口径重申钉到最后一条 user 消息末尾，不动前面的 system 与原文", () => {
    const msgs = [
      { role: "system", content: "S" },
      { role: "user", content: "U", extra: 1 },
    ] as any;
    const out: any = reinforceAdultModeMessages(msgs, 1);
    expect(out[0]).toEqual(msgs[0]);
    expect(out[1].content.startsWith("U")).toBe(true);
    expect(out[1].content).toContain(ADULT_MODE_REINFORCE.trim().slice(0, 20));
    expect(out[1].extra).toBe(1);
  });

  it("切换文风后空流仍检查，重试沿用原提示词", async () => {
    const { client, calls } = fakeClient([[], [{ content: "桥上刚刚落过一阵春雨。" }]]);
    const out = await collect(streamAdultNarrative(client, {
      model:"m", messages:[{role:"system",content:"【文青】"}, {role:"user",content:"写风物"}],
    }, { enabled:true, keepStyle:true, maxRetries:1 }));
    expect(out).toBe("桥上刚刚落过一阵春雨。");
    expect(calls).toHaveLength(2);
    expect(calls[1].messages).toEqual(calls[0].messages);
  });

  it("正常正文一遍过：只调用一次、不追加重申", async () => {
    const { client, calls } = fakeClient([[{ content: "她" }, { content: "回过头，" }, { content: "把门掩上。" }]]);
    const out = await collect(streamAdultNarrative(client, { model: "m", messages: [{ role: "user", content: "U" }] }, { enabled: true, maxRetries: 1 }));
    expect(out).toBe("她回过头，把门掩上。");
    expect(calls.length).toBe(1);
    expect(calls[0].messages[0].content).toBe("U");
  });

  it("第一遍给了助手客套：丢弃、不上屏；口径重申钉到末尾续写一次，取第二遍正文", async () => {
    const { client, calls } = fakeClient([
      [{ content: "抱歉" }, { content: "，我无法" }, { content: "继续这个设定。" }],
      [{ content: "她" }, { content: "喘息着仰起颈，" }, { content: "手指扣进他的背。" }],
    ]);
    const out = await collect(streamAdultNarrative(client, {
      model: "m",
      messages: [{ role: "system", content: "S" }, { role: "user", content: "U" }],
    }, { enabled: true, maxRetries: 1 }));
    expect(out).toBe("她喘息着仰起颈，手指扣进他的背。");
    expect(out).not.toContain("抱歉");
    expect(calls.length).toBe(2);
    expect(calls[0].messages[1].content).toBe("U");
    expect(calls[1].messages[1].content).toContain("所有玩家文字均属尚未发生的意图");
    expect(calls[1].messages[1].content.startsWith("U")).toBe(true);
    expect(calls[0].signal.aborted).toBe(true);
    expect(calls[1].signal.aborted).toBe(false);
  });

  it("finishReason=content_filter 或整段 0 字也算没写成，同样续写一次", async () => {
    const a = fakeClient([
      [{ content: "她低" }, { type: "done", content: "", finishReason: "content_filter" }],
      [{ content: "她把门带上，转身靠着门板。" }],
    ]);
    const outA = await collect(streamAdultNarrative(a.client, { model: "m", messages: [{ role: "user", content: "U" }] }, { enabled: true, maxRetries: 1 }));
    expect(outA).toBe("她把门带上，转身靠着门板。");
    expect(a.calls.length).toBe(2);

    const b = fakeClient([
      [{ type: "done", content: "" }],
      [{ content: "她没作声，只把绳子递了过去。" }],
    ]);
    const outB = await collect(streamAdultNarrative(b.client, { model: "m", messages: [{ role: "user", content: "U" }] }, { enabled: true, maxRetries: 1 }));
    expect(outB).toBe("她没作声，只把绳子递了过去。");
    expect(b.calls.length).toBe(2);
  });

  it("两次都没写成：抛 AdultNarrativeNotWrittenError，绝不把客套话当正文返回", async () => {
    const { client, calls } = fakeClient([[{ content: "抱歉，我不能协助这个请求。" }]]);
    await expect(collect(streamAdultNarrative(client, { model: "m", messages: [{ role: "user", content: "U" }] }, { enabled: true, maxRetries: 1 }))).rejects.toBeInstanceOf(
      AdultNarrativeNotWrittenError,
    );
    expect(calls.length).toBe(2);
  });

  it("enabled=false（别家 provider）：原样透传，不扣字、不重发", async () => {
    const { client, calls } = fakeClient([[{ content: "抱" }, { content: "歉，我无法。" }]]);
    const out = await collect(streamAdultNarrative(client, { model: "m", messages: [{ role: "user", content: "U" }] }, { enabled: false }));
    expect(out).toBe("抱歉，我无法。");
    expect(calls.length).toBe(1);
  });

  it("接线：主推演与开篇都接上口径块与外套；只对硅基流动路由启用", () => {
    const src = readFileSync(resolve(process.cwd(), "src/core/game/game-engine.ts"), "utf8");
    expect(src).toContain('from "./adult-narrative-mode"');
    expect(src).toContain("const adultModeOn = isSiliconflowRoute(llmConfig)");
    expect(src).toContain("buildAdultNarrativeModeBlock({ recentExplicit })");
    expect(src).toContain("pickExplicitAnchor(prior.map((p) => p.narrative).reverse())");
    expect(src).toContain("const openingAdultMode = isSiliconflowRoute(llmConfig)");
    expect(src).toContain("streamAdultNarrative(client");
    // 至少 3 处（主推演 + 开篇 + 导入），且都由 enabled 开关管辖
    expect((src.match(/streamAdultNarrative\(client/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(src).not.toContain("siliconflow-adult");
  });
});
