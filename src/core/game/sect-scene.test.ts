import { it, expect } from "vitest";
import { existsSync } from "node:fs";
import { parseExtensions } from "./session-extensions";
import { createSect, autonomousPlan, type SectWorld } from "./sect-life";
import { roomScene, directRoom } from "./sect-scene";
function setup() {
  const w: SectWorld = {
    session: "sc",
    sheets: { 陆云: { name: "陆云" } },
    me: "陆云",
    ext: parseExtensions({ places: { current: "回澜渡", known: ["回澜渡"] } }),
    items: [],
    round: 1,
    day: 1,
  };
  const plan = autonomousPlan(w, "澄江门", { base: "回澜渡" });
  plan.members[0].name = w.me;
  const order = createSect(w, plan, [w.me]);
  return { w, order };
}
it("每栋楼有背景、现场物件与落地动作，返城只在驿站", () => {
  const { w, order } = setup();
  for (const b of order.society!.buildings) {
    const scene = roomScene(w, order, b.name);
    expect(existsSync("public" + scene.art)).toBe(true);
    expect(scene.props.length).toBeGreaterThan(0);
    expect(scene.commands.some((c) => c.id === "return")).toBe(b.kind === "station");
  }
  w.ext.places!.current = "南津镇";
  expect(() => roomScene(w, order, "议事堂")).toThrow();
});

it("动作按钮与房内物件、结算命令不会重名", async () => {
  const { w, order } = setup();
  const scene = roomScene(w, order, "议事堂");
  const directed = await directRoom(scene, async () =>
    JSON.stringify({
      intro: "案头摊着一份新议案。",
      choices: [
        { subject: "议案", label: "议案", text: "我想查看议案" },
        { subject: "公印", label: "提议", text: "我想提议" },
      ],
    }),
  );
  expect(directed.choices.map((c) => c.label)).toEqual(["查看议案"]);
});

it("六处专景按存档切换，镜头服从现场，外客进不了藏经处", async () => {
  const { w, order } = setup();
  for (const b of order.society!.buildings) {
    if (!["hall", "station", "dock", "library", "kitchen", "room"].includes(b.kind)) continue;
    const scene = roomScene(w, order, b.name);
    expect(scene.art).toBe("/weaver/sect/" + b.kind + ".webp");
    const close = await directRoom(scene, async () =>
      JSON.stringify({ art: "近景", intro: "风声渐歇。", choices: scene.choices }),
    );
    expect(close.framing).toBe("近景");
    expect(close.art).toBe(scene.art);
  }
  w.sheets[w.me].orderId = undefined;
  const room = order.society!.buildings.find((b) => b.kind === "room")!;
  expect(() => roomScene(w, order, room.name)).toThrow();
});
it("模型只看得到同室人物；不能添人、外链、执行命令或捏造物品", async () => {
  const { w, order } = setup();
  const missing = order.members[2].name;
  w.sheets[missing].location = "外地";
  w.sheets[missing].status.location = "外地";
  const base = roomScene(w, order, "议事堂");
  const result = await directRoom(base, async (_system, input) => {
    expect(input).not.toContain(missing);
    return JSON.stringify({
      art: "https://invalid",
      intro: "风里有松香。",
      choices: [
        { label: "问账", text: "问清今日收支。", subject: base.props[0].name },
        { label: "拿神剑", text: "拔出神剑。", subject: "神剑" },
        { label: "回城镇", text: "回城镇", action: "return" },
      ],
    });
  });
  expect(result.art).toBe(base.art);
  expect(result.choices.map((a) => a.label)).toEqual(["问账"]);
  expect(result.intro).toBe("风里有松香。");
  expect(result.actors).toEqual(base.actors);
  expect(
    (
      await directRoom(base, async () => {
        throw Error("offline");
      })
    ).source,
  ).toBe("local");
});
