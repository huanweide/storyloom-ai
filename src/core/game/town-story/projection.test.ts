/**
 * I（可独立验收部分）· 公共响应白名单投影与泄露复现测试
 *
 * 判据：
 *   ① 未识破时只给公开代号，禁按真名查卡，不返回 realId / realLabel
 *   ② 公开行混入真凶 / 隐藏势力词时整条拦截（泄露复现）
 *   ③ 失败传音不进玩家列表，已发原文不因后来死亡抹除
 */
import { describe, it, expect } from "vitest";
import {
  faceFor,
  projectEvents,
  projectRoster,
  projectSignalsForPlayer,
  resolveCardByToken,
  type IdentityLedger,
} from "./projection";
import type { Signal } from "./signal";

const ledger: IdentityLedger = [
  {
    realId: "npc-baiheng",
    realLabel: "白蘅",
    seenAs: {
      "player": { token: "tk-masked-1", label: "蒙面客", known: false, publicRole: "蒙面客" },
      "brother": { token: "tk-bro-1", label: "白姑娘", known: false, publicRole: "乐师" },
    },
    revealedTo: [],
  },
  {
    realId: "npc-qintong",
    realLabel: "琴童小满",
    seenAs: { "player": { token: "tk-qin-1", label: "琴童", known: true } },
    revealedTo: ["player"],
  },
];

describe("身份保密与按代号查卡", () => {
  it("未识破时只给公开代号，绝不返回真名或 realId", () => {
    const face = faceFor(ledger, "player", "npc-baiheng");
    expect(face).toEqual({ token: "tk-masked-1", label: "蒙面客", known: false, publicRole: "蒙面客" });
    expect(JSON.stringify(face)).not.toContain("白蘅");
    expect(JSON.stringify(face)).not.toContain("npc-baiheng");
  });

  it("识破后才给真名；不同观察者看到不同代号", () => {
    expect(faceFor(ledger, "player", "npc-qintong").label).toBe("琴童小满");
    expect(faceFor(ledger, "player", "npc-qintong").known).toBe(true);
    expect(faceFor(ledger, "brother", "npc-baiheng").label).toBe("白姑娘");
  });

  it("禁止按真实姓名请求未识破的蒙面人卡片；过期/跨观察者 token 重验失败", () => {
    expect(resolveCardByToken(ledger, "player", "白蘅").ok).toBe(false);
    expect(resolveCardByToken(ledger, "player", "npc-baiheng").ok).toBe(false);
    expect(resolveCardByToken(ledger, "player", "tk-expired").ok).toBe(false);
    expect(resolveCardByToken(ledger, "brother", "tk-masked-1").ok).toBe(false);

    const ok = resolveCardByToken(ledger, "player", "tk-masked-1");
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.face.label).toBe("蒙面客");
      expect(ok.realId).toBe("npc-baiheng"); // realId 仅服务端内部使用，不进 face
      expect(JSON.stringify(ok.face)).not.toContain("npc-baiheng");
    }
  });

  it("名册投影白名单四字段，不泄漏隐藏字段", () => {
    const roster = projectRoster(ledger, "player", ["npc-baiheng", "npc-qintong"]);
    expect(roster).toHaveLength(2);
    for (const f of roster) {
      expect(Object.keys(f).every((k) => ["token", "label", "known", "publicRole"].includes(k))).toBe(true);
    }
    expect(JSON.stringify(roster)).not.toContain("白蘅");
  });
});

describe("事件投影与泄露复现", () => {
  const events = [
    { id: "e1", text: "花厅里两个人正低声争执", source: "scene", tick: 3, who: ["蒙面客", "琴童"], knownBy: ["player"] },
    { id: "e2", text: "有人在屏风后看见白蘅被琴童所杀", source: "witness", tick: 4, who: ["琴童"], knownBy: ["琴童"] },
    { id: "e3", text: "众人皆知城门已闭", source: "world", tick: 5, who: [], knownBy: ["众人"] },
    { id: "e4", text: "风雨楼接到密令，凶手是琴童", source: "secret", tick: 6, who: [], knownBy: ["众人"] },
  ];

  it("按 who / knownBy / 众人 过滤，玩家看不到旁人私下的目击", () => {
    const got = projectEvents(events, "player");
    expect(got.map((e) => e.id)).not.toContain("e2"); // 琴童私下目击不对玩家可见
    expect(got.map((e) => e.id)).toEqual(["e1", "e3", "e4"]); // 无 secrets 声明时，「众人」行可见
  });

  it("泄露复现：公开行混入真凶或隐藏势力词时整条拦截", () => {
    const got = projectEvents(events, "player", ["琴童", "风雨楼"]);
    expect(got.map((e) => e.id)).toEqual(["e1", "e3"]); // e3 无敏感词保留；e4 含两词拦截
    expect(JSON.stringify(got)).not.toContain("风雨楼");
    expect(JSON.stringify(got)).not.toContain("凶手");
  });

  it("空观察者返回空", () => {
    expect(projectEvents(events, "")).toEqual([]);
  });
});

describe("传音列表投影", () => {
  const mk = (state: Signal["state"], text: string): Signal => ({
    id: `s-${state}`, eventId: "ev1", from: "白蘅", to: "樊斯瑞",
    mode: "farewell", created: 1, due: 5, state, text,
  });

  it("failed 不进玩家列表；sent / delivered 原文保留", () => {
    const got = projectSignalsForPlayer([
      mk("queued", "未说出"), mk("failed", "没发出去的告别"),
      mk("sent", "我已发出"), mk("delivered", "我到了"),
    ]);
    expect(got.map((s) => s.state)).toEqual(["sent", "delivered"]);
    expect(JSON.stringify(got)).not.toContain("没发出去的告别");
  });

  it("不原地修改输入", () => {
    const src = [mk("delivered", "原文")];
    const got = projectSignalsForPlayer(src);
    expect(got[0]).not.toBe(src[0]);
    expect(src[0].state).toBe("delivered");
  });
});
