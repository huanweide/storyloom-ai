import { describe, expect, it } from "vitest";
import { detectSceneSwitch, SCENE_VENUES, scenePresentNames, sceneStageOf } from "./scene-switch";

describe("scene-switch · 语义推演切景", () => {
  it("认得出每一处场地的常用说法", () => {
    expect(detectSceneSwitch("我把她送进听雨楼的后院")?.venue).toBe("brothel");
    expect(detectSceneSwitch("把她押进暗牢，锁起来")?.venue).toBe("dungeon");
    expect(detectSceneSwitch("回庭院歇一歇")?.venue).toBe("courtyard");
    expect(detectSceneSwitch("去擂台押十两")?.venue).toBe("arena");
    expect(detectSceneSwitch("钻进巷尾的黑市")?.venue).toBe("blackmarket");
    expect(detectSceneSwitch("去幽阁挑件东西")?.venue).toBe("erotic-shop");
    expect(detectSceneSwitch("走进回春堂抓药")?.venue).toBe("merchant-street");
    expect(detectSceneSwitch("回到主街")?.venue).toBe("market");
    expect(detectSceneSwitch("回集市主街")).toBeTruthy();
  });

  it("先提到的那处优先；词越长越肯定", () => {
    const hit = detectSceneSwitch("先回集市拿钱，再去听雨楼")!;
    expect(hit.venue).toBe("market");
    expect(hit.matched).toBe("集市");
    expect(hit.confidence).toBeLessThan(detectSceneSwitch("我掀帘进了听雨楼")!.confidence);
  });

  it("认不出就返回 null，不强行切景", () => {
    expect(detectSceneSwitch("今天什么事也没发生")).toBeNull();
    expect(detectSceneSwitch("")).toBeNull();
    expect(detectSceneSwitch("他的眉头皱了一下")).toBeNull();
  });

  it("「离开/走出」不算要去那儿：有下一处就去下一处；没有且此刻在那 → 回集市", () => {
    const next = detectSceneSwitch("离开暗牢，回到主街")!;
    expect(next.venue).toBe("market");
    expect(next.matched).toBe("主街");

    const back = detectSceneSwitch("我走出暗牢", { currentVenue: "dungeon" })!;
    expect(back.venue).toBe("market");
    expect(back.leaving).toBe(true);

    // 此刻不在那儿、也没别处 → 不触发
    expect(detectSceneSwitch("我走出暗牢", { currentVenue: "market" })).toBeNull();
    // 「不去听雨楼」
    expect(detectSceneSwitch("不去听雨楼", { currentVenue: "market" })).toBeNull();
  });

  it("在场名单：在押者只在暗牢出现；同行与本地人按场地来", () => {
    const people = [
      { name: "柳眠", townVenue: "brothel" },
      { name: "白蘅", townVenue: "brothel" },
      { name: "苏婉", townVenue: "dungeon", imprisoned: true },
      { name: "阿蛮", party: true },
      { name: "路人甲", townVenue: "market" },
    ];
    expect(scenePresentNames("dungeon", people)).toEqual(["苏婉", "阿蛮"]);
    expect(scenePresentNames("brothel", people)).toEqual(["柳眠", "白蘅", "阿蛮"]);
    expect(scenePresentNames("market", people)).toEqual(["阿蛮", "路人甲"]);
  });

  it("舞台外观：名字、字、背景图一应俱全", () => {
    const stage = sceneStageOf("brothel");
    expect(stage.name).toBe("听雨楼");
    expect(stage.glyph).toBe("楼");
    expect(stage.bgUrl).toContain("brothel");
    for (const v of SCENE_VENUES) {
      expect(v.bgUrl.startsWith("/game/ward/")).toBe(true);
      expect(v.keywords.every((k) => k.length >= 2)).toBe(true);
    }
  });
});
