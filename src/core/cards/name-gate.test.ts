/**
 * 人名闸门红测（2026-12-16 用户令）
 *   「只输出json yes / no 只给个名字 比如书门肯定不是人名」
 *
 * 仿 JEV 结构：State 只给名字，Question 封闭（是不是人名），
 * 输出 strict JSON，超时/失败退回静态规则。判定层永不成为故障点。
 */
import { describe, it, expect } from "vitest";
import {
  buildNameGatePrompt,
  parseNameGateReply,
  isClearlyNotName,
  gateNames,
} from "./name-gate";

describe("isClearlyNotName · 静态地板（LLM 没回时的判据）", () => {
  it("挡掉切分碎片与非人名词（含用户点名的「书门」）", () => {
    for (const n of ["书门", "终前", "从那封信", "明白了", "青云门", "规矩", "他们", "当下"]) {
      expect(isClearlyNotName(n), `${n} 应判非人名`).toBe(true);
    }
  });
  it("真人名不误杀（含复姓/昵称/老+姓）", () => {
    for (const n of ["李尘", "陆沉", "克莱恩", "欧阳娜娜", "阿箬", "老陈"]) {
      expect(isClearlyNotName(n), `${n} 不应判非人名`).toBe(false);
    }
  });
});

describe("buildNameGatePrompt · 只给名字", () => {
  it("列出名字、要求 strict JSON、禁止解释", () => {
    const p = buildNameGatePrompt(["李尘", "书门"]);
    expect(p).toContain("李尘");
    expect(p).toContain("书门");
    expect(p).toMatch(/JSON/i);
    expect(p).toContain("y");
  });
});

describe("parseNameGateReply · strict JSON", () => {
  it("解析标准 JSON 与 ```json 包裹", () => {
    expect(parseNameGateReply('{"r":[{"n":"李尘","y":true}]}', "李尘")).toBe(true);
    expect(parseNameGateReply('```json\n{"r":[{"n":"书门","y":false}]}\n```', "书门")).toBe(false);
  });
  it("名字不在回包里 / 胡言乱语 → null（交给本地兜底）", () => {
    expect(parseNameGateReply('{"r":[{"n":"别人","y":true}]}', "李尘")).toBeNull();
    expect(parseNameGateReply("可能是人名吧", "李尘")).toBeNull();
  });
});

describe("gateNames · 批量闸门", () => {
  it("静态地板先行；模型回 yes 的保留、no 的剔除", async () => {
    const verdicts = await gateNames(["李尘", "书门", "终前", "陆沉"], {
      judge: async () => ({
        李尘: '{"r":[{"n":"李尘","y":true}]}',
        陆沉: '{"r":[{"n":"陆沉","y":false}]}',
      }),
    });
    const map = Object.fromEntries(verdicts.map((v) => [v.name, v]));
    expect(map["李尘"]?.yes).toBe(true);
    expect(map["陆沉"]?.yes).toBe(false);
    expect(map["书门"]?.yes).toBe(false);
    expect(map["书门"]?.source).toBe("local"); // 静态挡掉，根本不送模型
    expect(map["终前"]?.yes).toBe(false);
  });

  it("judge 抛错/掉线 → 全部本地兜底，绝不抛、绝不空", async () => {
    const verdicts = await gateNames(["李尘", "书门"], {
      judge: async () => { throw new Error("offline"); },
    });
    expect(verdicts).toHaveLength(2);
    expect(verdicts.every((v) => v.source === "local")).toBe(true);
    expect(verdicts.find((v) => v.name === "李尘")?.yes).toBe(true);
    expect(verdicts.find((v) => v.name === "书门")?.yes).toBe(false);
  });

  it("同名/空名去重去空", async () => {
    const verdicts = await gateNames(["李尘", "李尘", "  ", "书门"], {
      judge: async () => ({}),
    });
    expect(verdicts.map((v) => v.name)).toEqual(["李尘", "书门"]);
  });
});
