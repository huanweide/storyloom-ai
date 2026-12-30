import { describe, expect, it } from "vitest";
import { resolveBrothelScene } from "./brothel-scene";

const people = [
  { name: "柳眠", townVenue: "brothel" },
  { name: "白蘅", townVenue: "brothel" },
  { name: "苏婉", imprisoned: true },
  { name: "阿蛮", party: true },
  { name: "路人甲", townVenue: "market" },
];

describe("brothel-scene · 听雨楼语义切景", () => {
  it("只说进听雨楼 → 青楼·花厅 + 花厅背景", () => {
    const s = resolveBrothelScene("我掀帘走进听雨楼", people)!;
    expect(s.venue).toBe("brothel");
    expect(s.room).toBe("hall");
    expect(s.roomLabel).toBe("花厅");
    expect(s.bgUrl).toContain("brothel-hall");
    expect(s.present).toEqual(["柳眠", "白蘅", "阿蛮"]);
  });

  it("青楼分区：雅间/花阁/后院/梳妆/厢房/账房/后门/静室", () => {
    expect(resolveBrothelScene("带她去二楼雅间·听雨", people)!.room).toBe("chamber");
    expect(resolveBrothelScene("上三楼花阁找花魁", people)!.room).toBe("loft");
    expect(resolveBrothelScene("把她带到后院教习院调教", people)!.room).toBe("yard");
    expect(resolveBrothelScene("去后院梳妆间上妆", people)!.room).toBe("bath");
    expect(resolveBrothelScene("回后院厢房歇下", people)!.room).toBe("room");
    expect(resolveBrothelScene("回听雨楼账房对账", people)!.room).toBe("ledger");
    expect(resolveBrothelScene("从听雨楼后门暗巷溜进去", people)!.room).toBe("alley");
    expect(resolveBrothelScene("把她关进静室", people)!.room).toBe("quiet");
  });

  it("暗牢/庭院/街三类场地映射与在场名单", () => {
    const d = resolveBrothelScene("把她押进暗牢", people)!;
    expect(d.venue).toBe("dungeon");
    expect(d.room).toBe("");
    expect(d.present).toEqual(["苏婉", "阿蛮"]);
    expect(resolveBrothelScene("回庭院歇一歇", people)!.venue).toBe("courtyard");
    expect(resolveBrothelScene("回到主街", people)!.venue).toBe("street");
  });

  it("没有场地线索返回 null；离开某处按 scene-switch 口径", () => {
    expect(resolveBrothelScene("今天什么也没发生", people)).toBeNull();
    const back = resolveBrothelScene("离开听雨楼回主街", people, { currentVenue: "brothel" })!;
    expect(back.venue).toBe("street");
  });
});
