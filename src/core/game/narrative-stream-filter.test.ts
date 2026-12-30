import { describe, expect, it } from "vitest";
import { createNarrativeStreamFilter, stripProtocolBlocks } from "./narrative-stream-filter";

const REAL_SAMPLE = `沈老三脸色骤变，手里的秤杆差点砸在柜台上。

"你胡说八道什么！"他压低嗓子朝门外扫了一眼。

【情节进度：25%】

RESULT|未定|阮白当街喊出，沈老三慌乱否认，坊市已有人围观

BEAT|当街叫嚷，镇中各方皆惊

CAUSE|羁绊|沈老三|当众被点名，这笔账他记下了

CAUSE|仇怨|沈老三|怨恨已种

1. 镜头推近沈老三——他缓过神来，低声威胁闭嘴
2. 镜头切给顾砚——他终于从拐角走出来

===新实体===
NE|阮白|角色|主角
NE|沈老三|角色|回春堂掌柜
NE|回春堂|地点|落石镇药铺

===角色物品变动===
CI|消耗|茯苓饼|1|阮白

===世界变动===
WG|{"summary":"当街冲突","entities":{"upsert":[]},"edges":{"upsert":[]}}

===本性回执===
TEND|{"阮白":{"lust":3},"沈老三":{"evil":1}}
MARKS|{"阮白":["当街叫嚷"]}

===关系回执===
RELATION|{"changes":[{"name":"顾砚","affection":0,"trust":0,"desire":1,"fear":0,"note":"心里一动"}]}
<world_patch>{"alertDelta":2}</world_patch>`;

describe("后端流式正文净化器（narrative-stream-filter）", () => {
  it("逐小块流式喂入真实样本：绝不泄露任何协议段头/标记行，同时保留 NE|/CI| 供即时发现", () => {
    const filter = createNarrativeStreamFilter();
    let streamed = "";
    const marks: string[] = [];

    // 故意按 3 字符碎片切分，模拟真实 SSE chunk 边界切断关键字
    for (let i = 0; i < REAL_SAMPLE.length; i += 3) {
      const r = filter.push(REAL_SAMPLE.slice(i, i + 3));
      streamed += r.text;
      marks.push(...r.marks);
    }
    const tail = filter.flush();
    streamed += tail.text;
    marks.push(...tail.marks);

    // 小说正文完整保留
    expect(streamed).toContain("沈老三脸色骤变，手里的秤杆差点砸在柜台上。");
    expect(streamed).toContain("你胡说八道什么！");

    // 所有结算协议全部零泄露
    for (const forbidden of [
      "【情节进度",
      "RESULT|",
      "BEAT|",
      "CAUSE|",
      "===新实体===",
      "NE|",
      "===角色物品变动===",
      "CI|",
      "===世界变动===",
      "WG|",
      "===本性回执===",
      "TEND|",
      "MARKS|",
      "===关系回执===",
      "RELATION|",
      "1. 镜头推近",
      "2. 镜头切给",
      "<world_patch>",
      "alertDelta",
    ]) {
      expect(streamed).not.toContain(forbidden);
    }

    // 即时发现标记完整保留在 marks 中供前端弹窗提示
    expect(marks.some((m) => m.startsWith("NE|阮白|"))).toBe(true);
    expect(marks.some((m) => m.startsWith("CI|消耗|茯苓饼|"))).toBe(true);
  });

  it("stripProtocolBlocks 可清理历史脏数据里的协议块", () => {
    const clean = stripProtocolBlocks(REAL_SAMPLE);
    expect(clean).toContain("沈老三脸色骤变");
    expect(clean).not.toContain("===新实体===");
    expect(clean).not.toContain("RESULT|");
    expect(clean).not.toContain("<world_patch>");
  });
});
