import { describe, expect, it } from "vitest";
import { closingHostOf, isClosingStayAllowed, parseClosingDecision } from "./closing-negotiation";
import { visitState } from "./town-visit";

describe("打烊请离与自由 LLM 商量留宿", () => {
  it("优先识别在场掌柜/九娘，兜底对应地点值守人", () => {
    expect(closingHostOf("brothel", ["小满", "九娘"])).toBe("九娘");
    expect(closingHostOf("brothel", [])).toBe("九娘");
    expect(closingHostOf("inn", ["老王掌柜"])).toBe("老王掌柜");
    expect(closingHostOf("workshop", [])).toBe("东家");
  });

  it("严格解析 LLM JSON（allow/refuse/counter），拒收无格式/伪造枚举/空回复", () => {
    expect(parseClosingDecision('{"outcome":"allow","reply":"看在旧交情份上，歇到天明吧。","cost":0}')).toEqual({
      outcome: "allow",
      reply: "看在旧交情份上，歇到天明吧。",
      cost: 0,
    });
    expect(parseClosingDecision('```json\n{"outcome":"counter","reply":"留宿可以，二十两茶水钱。","cost":20}\n```')).toEqual({
      outcome: "counter",
      reply: "留宿可以，二十两茶水钱。",
      cost: 20,
    });
    expect(() => parseClosingDecision("随便答应了")).toThrow();
    expect(() => parseClosingDecision('{"outcome":"force","reply":"行"}')).toThrow();
    expect(() => parseClosingDecision('{"outcome":"allow","reply":""}')).toThrow();
  });

  it("closingStay 仅限当日当时段且可经 visitState 完整保留", () => {
    const stay = { venue: "brothel", day: 5, period: 3, host: "九娘", reply: "今夜便在偏厅歇吧。" };
    expect(isClosingStayAllowed(stay, "brothel", 5, 3)).toEqual(stay);
    expect(isClosingStayAllowed(stay, "brothel", 6, 0)).toBeNull();
    expect(isClosingStayAllowed(stay, "inn", 5, 3)).toBeNull();
    const saved = visitState({ venue: "brothel", room: "hall", closingStay: stay }) as Record<string, any>;
    expect(saved.closingStay).toEqual(stay);
  });
});
