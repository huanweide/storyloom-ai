import { describe, expect, it } from "vitest";
import { parseGameOutput } from "./game-prompts";
import { createNarrativeStreamFilter, stripProtocolBlocks } from "./narrative-stream-filter";

const BOLD_SPACED_SAMPLE = `风把坊市那盏残灯吹晃了一下，火苗细得像要断。

---

**1.** 阮白 主动走向厉无殇，问三日之期还剩多久、回渊需要做什么

**2.** 阮白 走到顾砚面前，把指缝的朱砂给他看，让他问下去——黑市契约的事瞒不住

**3.** 阮白 去镇西岔口找谢长歌，他牵马等了这么久，总该有句话要说

**4.** 阮白 先不动，蹲在墙根看他们各自的动静——谁先沉不住气`;

const BOLD_DOT_OUTSIDE_SAMPLE = `风停了。

**1**. 推门看看外面是谁

**2**. 熄灯退到窗边`;

describe("加粗编号与空行间隔选项解析/净化回归测试", () => {
  it("parseGameOutput 应正确提取 **1.**~**4.**（含空行间隔）并从正文中截除", () => {
    const parsed = parseGameOutput(BOLD_SPACED_SAMPLE);
    expect(parsed.options).toHaveLength(4);
    expect(parsed.options[0]).toEqual({
      index: 1,
      text: "阮白 主动走向厉无殇，问三日之期还剩多久、回渊需要做什么",
    });
    expect(parsed.options[3]).toEqual({
      index: 4,
      text: "阮白 先不动，蹲在墙根看他们各自的动静——谁先沉不住气",
    });
    expect(parsed.narrative).toContain("风把坊市那盏残灯吹晃了一下");
    expect(parsed.narrative).not.toContain("**1.**");
    expect(parsed.narrative).not.toContain("阮白 主动走向厉无殇");
    expect(parsed.narrative).not.toMatch(/\n---\s*$/);
  });

  it("parseGameOutput 兼容 **1**. 点号在星号外的写法", () => {
    const parsed = parseGameOutput(BOLD_DOT_OUTSIDE_SAMPLE);
    expect(parsed.options).toEqual([
      { index: 1, text: "推门看看外面是谁" },
      { index: 2, text: "熄灯退到窗边" },
    ]);
    expect(parsed.narrative).toBe("风停了。");
  });

  it("narrative-stream-filter 流式与静态都必须拦掉 **1.**~**4.** 选项行", () => {
    const cleaned = stripProtocolBlocks(BOLD_SPACED_SAMPLE);
    expect(cleaned).toContain("风把坊市那盏残灯吹晃了一下");
    expect(cleaned).not.toContain("**1.**");
    expect(cleaned).not.toContain("阮白 主动走向厉无殇");

    const filter = createNarrativeStreamFilter();
    let streamed = "";
    for (let i = 0; i < BOLD_SPACED_SAMPLE.length; i += 4) {
      streamed += filter.push(BOLD_SPACED_SAMPLE.slice(i, i + 4)).text;
    }
    streamed += filter.flush().text;
    expect(streamed).toContain("风把坊市那盏残灯吹晃了一下");
    expect(streamed).not.toContain("**1.**");
    expect(streamed).not.toContain("阮白 主动走向厉无殇");
  });

  it("不应误伤正文里出现的普通数字句子或粗体人名", () => {
    const prose = "她盯着墙上的刻痕。\n\n**阮白** 没说话。\n\n2. 这只是一句前面有数字的旧事。";
    const parsed = parseGameOutput(prose);
    expect(parsed.options).toHaveLength(0);
    expect(parsed.narrative).toContain("**阮白** 没说话。");
  });
});
