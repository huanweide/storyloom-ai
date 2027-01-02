import { describe, expect, it } from "vitest";
import { characterAddresses, rememberAddresses, canonicalEntities, addressGuide } from "./character-address";

describe("正文和幕后共用称呼", () => {
  it.each([
    "“小青，”她抬脸，下巴微扬，把那只鞋往青鸾手边一递，“帮我拿着。”",
    "“小青，”她开口，“拿着。”话没说完，那截白绫已经往青鸾襟口里送。",
    "阮白叫了声“小青”。青鸾应了一声，接过鞋。",
    "“小青，替我拿着。”青鸾伸手接过鞋。"
  ])("凭递接或应答识别，不靠猜姓氏：%s", text => {
    const sheets = { 青鸾: { aliases: ["鸾儿"] }, 青竹: {} };
    const names = characterAddresses(sheets, text);
    expect(names.get("小青")).toBe("青鸾");
    expect(addressGuide(names)).toContain("小青");
    expect(canonicalEntities([{ name: "小青", type: "character" }, { name: "青鸾", type: "character" }, { name: "小青", type: "location" }], names))
      .toEqual([{ name: "青鸾", type: "character" }, { name: "小青", type: "location" }]);
    rememberAddresses(sheets, names);
    expect(sheets.青鸾.aliases).toEqual(["鸾儿","小青"]);
    expect(characterAddresses(sheets).get("小青")).toBe("青鸾");
  });
  it("同名分歧、旁观、称谓、其他独立角色均不自动合卡", () => {
    const sheets = { 青鸾: {}, 青竹: {} };
    expect(characterAddresses(sheets, "“小青！”青鸾和青竹在一旁喝茶。").size).toBe(0);
    expect(characterAddresses(sheets, "“小青！”青鸾应声。“小青！”青竹应声。").size).toBe(0);
    expect(characterAddresses(sheets, "“小青，把鞋给青鸾。”青鸾伸手接过鞋。").size).toBe(0);
    expect(characterAddresses(sheets, "“小青！”青鸾没有应声。").size).toBe(0);
    expect(characterAddresses(sheets, "“姑娘！”青鸾应声。").size).toBe(0);
    expect(characterAddresses({ ...sheets, 小青: {} }, "“小青！”青鸾应声。").size).toBe(0);
    expect(characterAddresses({ 青鸾: { aliases: ["小青"] }, 青竹: { aliases: ["小青"] } }).size).toBe(0);
  });
  it("已经确认为同一人时，旧误建卡不会抢走昵称，也不能带回错误人设", () => {
    const names = characterAddresses({ 青鸾: { aliases: ["小青"] }, 小青: { title: "世家嫡女" } });
    expect(names.get("小青")).toBe("青鸾");
    expect(canonicalEntities([{ type:"character", name:"小青", description:"世家嫡女" }], names))
      .toEqual([{ type:"character", name:"青鸾", description:"" }]);
  });
});
