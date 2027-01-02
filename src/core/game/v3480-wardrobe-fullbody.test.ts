import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ATTIRE_POSE_LABEL,
  ATTIRE_RESTRAINT_LABEL,
  WARDROBE_LIBRARY,
  attireContextLine,
  defaultAttire,
  insertItem,
  normalizeAttire,
  removeSlot,
  setSlotState,
  wearItem,
  type AttireState,
} from "./attire";
import {
  STARTER_WARDROBE,
  WARDROBE_RARITY_LABEL,
  buildWardrobeView,
  isWardrobeClothing,
  mergeWardrobeOwned,
  wardrobeMissingHint,
  wardrobeRarityOf,
} from "./wardrobe";
import {
  OUTFIT_EDIT_MODEL,
  composeOutfitEditPrompt,
  composeOutwardLook,
  outfitShotKey,
  outfitStateLine,
} from "./outfit-shot";
import {
  FULLBODY_ACTIONS,
  applyFullbody,
  buildFullbodyPrompt,
  fullbodyActionOf,
  fullbodyActionsByGroup,
  fullbodyEventLine,
  stockFullbodyReaction,
} from "./fullbody";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, "src", rel), "utf8");

describe("v3.48.0 · 衣橱 · 藏衣阁（储藏癖 / 收集癖）", () => {
  it("品级分四等：绝品点名、珍品点名、寝衣劲装甲胄兵刃为良品、寻常布衣为凡品", () => {
    expect(WARDROBE_RARITY_LABEL.legend).toBe("绝品");
    expect(wardrobeRarityOf({ name: "龙鳞宝甲", kind: "armor" })).toBe("legend");
    expect(wardrobeRarityOf({ name: "金步摇", kind: "accessory" })).toBe("legend");
    expect(wardrobeRarityOf({ name: "银丝锁子甲", kind: "armor" })).toBe("rare");
    expect(wardrobeRarityOf({ name: "白狐裘", kind: "cloth" })).toBe("rare");
    expect(wardrobeRarityOf({ name: "夜行紧身衣", kind: "martial" })).toBe("fine");
    expect(wardrobeRarityOf({ name: "烈焰绯袍", kind: "formal" })).toBe("legend");
    expect(wardrobeRarityOf({ name: "月白罗衫", kind: "formal" })).toBe("fine");
    expect(wardrobeRarityOf({ name: "素色外袍", kind: "cloth" })).toBe("common");
  });

  it("自带十四件都在库里，全库一览无一未得以外的瑕疵", () => {
    expect(STARTER_WARDROBE.length).toBe(21);
    const names = new Set(WARDROBE_LIBRARY.map((w) => w.name));
    for (const n of STARTER_WARDROBE) expect(names.has(n), `${n} 应在衣柜库里`).toBe(true);
    const view = buildWardrobeView({});
    expect(view.total).toBe(WARDROBE_LIBRARY.length);
    expect(view.ownedCount).toBe(21);
    expect(view.summaryLine).toContain(`藏衣 21 / ${WARDROBE_LIBRARY.length} 件`);
    const dragon = view.items.find((i) => i.name === "龙鳞宝甲")!;
    expect(dragon.owned).toBe(false);
    expect(dragon.source).toBe("none");
    expect(dragon.rarityLabel).toBe("绝品");
    const robe = view.items.find((i) => i.name === "素色外袍")!;
    expect(robe.owned).toBe(true);
    expect(robe.source).toBe("starter");
  });

  it("从别人身上扒下来的衣裳进了行囊，衣橱里那件就亮了，还记着「从谁身上扒下」", () => {
    const view = buildWardrobeView({
      bag: [{ name: "夜行紧身衣", source: "从顾砚身上扒下", quantity: 1 }, { name: "半包药材", source: "药铺" }],
    });
    const ninja = view.items.find((i) => i.name === "夜行紧身衣")!;
    expect(ninja.owned).toBe(true);
    expect(ninja.source).toBe("bag");
    expect(ninja.sourceNote).toContain("从顾砚身上扒下");
    expect(view.items.find((i) => i.name === "龙鳞宝甲")!.owned).toBe(false);
    expect(view.ownedCount).toBe(22);
    expect(isWardrobeClothing("夜行紧身衣")).toBe(true);
    expect(isWardrobeClothing("半包药材")).toBe(false);
  });

  it("此刻穿在身上（或脱下记在 off 里）的也算得手，且排在最前面、标着穿着/已上身", () => {
    const attire = normalizeAttire({
      worn: {
        outer: { name: "烈焰绯袍", state: "worn" },
        bottom: { name: "开衩长裙", state: "off" },
      },
    });
    const view = buildWardrobeView({ attire });
    expect(view.items[0].name).toBe("烈焰绯袍");
    expect(view.items[0].worn).toBe(true);
    expect(view.items[0].everWorn).toBe(true);
    expect(view.items[0].source).toBe("worn");
    const skirt = view.items.find((i) => i.name === "开衩长裙")!;
    expect(skirt.owned).toBe(true);
    expect(skirt.worn).toBe(false);
    expect(view.ownedCount).toBe(23);
    // 排序：穿着的在前，未得的在最后
    const last = view.items[view.items.length - 1];
    expect(last.owned).toBe(false);
    expect(view.everWornCount).toBeGreaterThanOrEqual(1);
  });

  it("未得的那件带着引诱语；品级统计与完成度算得对", () => {
    const view = buildWardrobeView({});
    const legend = view.items.find((i) => i.name === "龙鳞宝甲")!;
    const hint = wardrobeMissingHint(legend);
    expect(hint).toContain("还没有");
    expect(hint).toContain("扒下来就是你的");
    expect(view.pct).toBe(Math.round((21 / WARDROBE_LIBRARY.length) * 100));
    const sum = Object.values(view.rarity).reduce((a, r) => a + r.total, 0);
    expect(sum).toBe(WARDROBE_LIBRARY.length);
  });
});

describe("v3.48.0 · 全身状态寄存在衣装里：normalize 保留、穿脱不冲掉", () => {
  const state: AttireState = normalizeAttire({
    worn: { outer: { name: "素色外袍", state: "worn" } },
    pose: "kneel",
    restraints: ["rope", "gag", "not-a-restraint", "rope"],
    marks: [{ label: "掌印", at: 1 }, { label: "  ", at: 2 }, "x", { label: "蜡痕", at: 3 }],
  });

  it("normalize 保留合法姿态/束缚/痕迹，滤掉非法与重复", () => {
    expect(state.pose).toBe("kneel");
    expect(state.restraints).toEqual(["rope", "gag"]);
    expect(state.marks?.map((m) => m.label)).toEqual(["掌印", "蜡痕"]);
    const bad = normalizeAttire({ pose: "dance", restraints: ["nope"], marks: "x" });
    expect(bad.pose).toBeUndefined();
    expect(bad.restraints).toBeUndefined();
    expect(bad.marks).toBeUndefined();
    // JSON 往返（模拟落库再读）也不丢
    const again = normalizeAttire(JSON.parse(JSON.stringify(state)));
    expect(again.pose).toBe("kneel");
    expect(again.restraints).toEqual(["rope", "gag"]);
  });

  it("穿、脱、塞、改状态之后，姿态/束缚/痕迹一样都不丢", () => {
    let a = wearItem(state, "outer", "玄青长袍");
    a = setSlotState(a, "outer", "loose");
    a = removeSlot(a, "outer");
    a = insertItem(a, "玉塞", "rear");
    a = wearItem(a, "top", "月白束袖上衣");
    expect(a.pose).toBe("kneel");
    expect(a.restraints).toEqual(["rope", "gag"]);
    expect(a.marks?.map((m) => m.label)).toEqual(["掌印", "蜡痕"]);
    expect(a.insertables.length).toBe(1);
  });

  it("attireContextLine 把姿态/束缚/痕迹写给模型看；默认站好不写姿态", () => {
    const line = attireContextLine("顾砚", state);
    expect(line).toContain("顾砚");
    expect(line).toContain(`姿态：${ATTIRE_POSE_LABEL.kneel}`);
    expect(line).toContain(`束缚：${ATTIRE_RESTRAINT_LABEL.rope}、${ATTIRE_RESTRAINT_LABEL.gag}`);
    // v3.110.0：痕迹改为分级 + 带本人意识与旁人可见性的逐条状态（老的「掌印、蜡痕」平铺串换成合并后的带等级文本）
  expect(line).toContain("身上痕迹（分级");
  expect(line).toContain("屁股掌印（轻）");
  expect(line).toContain("胸部蜡痕（轻）");
  expect(line).toContain("顾砚本人清楚");
    const plain = attireContextLine("阮白", defaultAttire());
    expect(plain).not.toContain("姿态：");
    expect(plain).not.toContain("束缚：");
  });
});

describe("v3.48.0 · 外化描述与画像提示词（以头像为参考图）", () => {
  const dressed: AttireState = normalizeAttire({
    worn: {
      outer: { name: "素色外袍", state: "worn" },
      top: { name: "月白束袖上衣", state: "half" },
      bottom: { name: "同色下裙", state: "off" },
    },
    insertables: [{ name: "玉塞", where: "rear", at: 9 }],
    pose: "kneel",
    restraints: ["rope", "blindfold"],
    marks: [{ label: "掌印", at: 1 }],
  });

  it("外化描述：只写旁观者看得见的外在——姿态、穿着、半褪、脱下的、束缚、痕迹", () => {
    const look = composeOutwardLook({ name: "阮白", gender: "female", attire: dressed });
    expect(look).toContain("阮白此刻跪着");
    expect(look).toContain("外袍「素色外袍」");
    expect(look).toContain("上衫「月白束袖上衣」半褪");
    expect(look).toContain("脱下的（同色下裙）不在身上");
    expect(look).toContain("龟甲缚");
    expect(look).toContain("蒙着眼");
    expect(look).toContain("身上留着痕迹：掌印");
    expect(look).toContain("玉塞");
    // 给生图用的那份：不提体内物
    const forImage = composeOutwardLook({ name: "阮白", gender: "female", attire: dressed, forImage: true });
    expect(forImage).not.toContain("玉塞");
    expect(forImage).toContain("龟甲缚");
  });

  it("一丝不挂时如实说一丝不挂；好好站着时不写姿态", () => {
    const naked = normalizeAttire({ worn: { outer: { name: "素色外袍", state: "off" } }, off: { outer: "素色外袍" } });
    const look = composeOutwardLook({ name: "顾砚", gender: "male", attire: naked });
    expect(look).toContain("顾砚此刻好好站着");
    expect(look).toContain("一丝不挂");
    expect(look).toContain("脱下的（素色外袍）");
  });

  it("画像提示词：参考图同一人、全身立绘、如实画衣着姿态、不要文字水印", () => {
    const look = composeOutwardLook({ name: "阮白", gender: "female", attire: dressed, forImage: true });
    const prompt = composeOutfitEditPrompt({ name: "阮白", gender: "female", look });
    expect(prompt).toContain("参考图中的人物");
    expect(prompt).toContain("保持");
    expect(prompt).toContain("全身立绘");
    expect(prompt).toContain("不要换脸");
    expect(prompt).toContain("外袍「素色外袍」");
    expect(prompt).toContain("龟甲缚");
    expect(prompt).toContain("不要文字");
    expect(OUTFIT_EDIT_MODEL).toBe("Qwen/Qwen-Image-Edit-2509");
  });

  it("衣着指纹：换了件衣裳/姿态/束缚就换一个 key，同一身则相同", () => {
    const k1 = outfitShotKey("阮白", dressed, "lookA");
    const k2 = outfitShotKey("阮白", JSON.parse(JSON.stringify(dressed)), "lookA");
    expect(k1).toBe(k2);
    const changed = normalizeAttire({ ...dressed, pose: "stand" });
    expect(outfitShotKey("阮白", changed, "lookA")).not.toBe(k1);
    const changed2 = normalizeAttire({ ...dressed, restraints: ["rope"] });
    expect(outfitShotKey("阮白", changed2, "lookA")).not.toBe(k1);
    expect(outfitStateLine(dressed)).toContain("跪着");
    expect(outfitStateLine(dressed)).toContain("龟甲缚");
  });
});

describe("v3.48.0 · 全身玩法（姿态 · 绳缚 · 调教）", () => {
  const base = defaultAttire();

  it("动作够多：姿态 9、绳缚 10 + 松绑、调教 ≥ 24", () => {
    expect(fullbodyActionsByGroup("pose").length).toBe(9);
    expect(fullbodyActionsByGroup("bind").filter((d) => d.restraint).length).toBe(10);
    expect(fullbodyActionsByGroup("bind").some((d) => d.release)).toBe(true);
    expect(fullbodyActionsByGroup("deed").length).toBeGreaterThanOrEqual(24);
    expect(FULLBODY_ACTIONS.length).toBeGreaterThanOrEqual(44);
  });

  it("摆弄姿态：落到 pose 上，再换一个就覆盖", () => {
    const a = applyFullbody(base, "pose-kneel");
    expect(a.ok).toBe(true);
    expect(a.attire.pose).toBe("kneel");
    const b = applyFullbody(a.attire, "pose-spread");
    expect(b.attire.pose).toBe("spread");
    expect(b.attire.worn.outer?.name).toBe(base.worn.outer?.name);
  });

  it("绳缚是成对开关：点一下加上、再点一下取下；松绑一次清空并站好，痕迹留着", () => {
    let a = base;
    const on1 = applyFullbody(a, "bind-rope");
    expect(on1.attire.restraints).toEqual(["rope"]);
    expect(on1.toggled).toBe("on");
    const on2 = applyFullbody(on1.attire, "bind-gag");
    expect(on2.attire.restraints).toEqual(["rope", "gag"]);
    const off = applyFullbody(on2.attire, "bind-rope");
    expect(off.attire.restraints).toEqual(["gag"]);
    expect(off.toggled).toBe("off");
    const spanked = applyFullbody(off.attire, "spank");
    expect(spanked.attire.marks?.map((m) => m.label)).toContain("掌印·臀");
    const released = applyFullbody(spanked.attire, "release");
    expect(released.attire.restraints).toBeUndefined();
    expect(released.attire.pose).toBe("stand");
    expect(released.attire.marks?.map((m) => m.label)).toContain("掌印·臀");
  });

  it("调教动作真落状态：打屁股留掌印、鞭打留鞭痕、蜡痕、窥检摆开腿、当马骑跪伏、游街顺手拴牵绳", () => {
    expect(applyFullbody(base, "whip").attire.marks?.map((m) => m.label)).toContain("鞭痕·臀");
    expect(applyFullbody(base, "wax").attire.marks?.map((m) => m.label)).toContain("蜡痕·胸");
    expect(applyFullbody(base, "inspect").attire.pose).toBe("spread");
    expect(applyFullbody(base, "ride").attire.pose).toBe("prostrate");
    const parade = applyFullbody(base, "parade");
    expect(parade.attire.restraints).toContain("leash");
    // 不落状态的调教动作也不改坏东西
    const gaze = applyFullbody(base, "gaze");
    expect(gaze.ok).toBe(true);
    expect(gaze.attire.worn).toEqual(base.worn);
  });

  it("题字：没写字报错不动状态；写了留一条「墨字「…」」痕迹", () => {
    const no = applyFullbody(base, "tattoo", "  ");
    expect(no.ok).toBe(false);
    expect(no.error).toContain("题什么字");
    const yes = applyFullbody(base, "tattoo", "阮白之奴");
    expect(yes.ok).toBe(true);
    expect(yes.attire.marks?.map((m) => m.label)).toContain("墨字「阮白之奴」");
  });

  it("未知动作返回失败", () => {
    const bad = applyFullbody(base, "no-such-thing");
    expect(bad.ok).toBe(false);
    expect(fullbodyActionOf("no-such-thing")).toBeUndefined();
  });

  it("提示词：第一人称反应、四个 JSON 字段、带上真实衣着与关系；保底反应不死寂", () => {
    const def = fullbodyActionOf("spank")!;
    const pr = buildFullbodyPrompt({
      me: "阮白",
      target: "顾砚",
      isSelf: false,
      bondLabel: "spouse",
      actionLabel: def.label,
      actionLine: "阮白 对 顾砚：按在膝上打屁股",
      attireLine: attireContextLine("顾砚", base),
      persona: "青阳宗少主",
      tendencyLine: "声望 3（无名之辈）",
      round: 4,
    });
    expect(pr.system).toContain("第一人称");
    expect(pr.system).toContain("npcSay");
    expect(pr.system).toContain("npcBody");
    expect(pr.system).toContain("scene");
    expect(pr.user).toContain("顾砚");
    expect(pr.user).toContain("按在膝上打屁股");
    expect(pr.user).toContain("声望 3");
    expect(pr.user).toContain("素色外袍");
    expect(fullbodyEventLine(def, "阮白", "顾砚", false)).toBe("阮白对顾砚——按在膝上打屁股");
    expect(fullbodyEventLine(def, "阮白", "阮白", true)).toBe("阮白对自己——按在膝上打屁股");
    const stock = stockFullbodyReaction(fullbodyActionOf("bind-rope")!, "顾砚", false);
    expect(stock.npcSay).toContain("龟甲缚");
  });
});

describe("v3.48.0 · 接线（路由 / 面板 / 引擎/提示词 已看得到姿态与束缚）", () => {
  it("全身玩法路由：按意愿层次判肯不肯（不肯就当面回绝，不再 403）、落库 attire、记事件、调模型并保底", () => {
    const src = readSrc("app/api/game/world/fullbody/route.ts");
    expect(src).toContain("attirePermissionFor(");
    expect(src).toContain("effectiveAttirePermission(");
    expect(src).toContain("refused: true");
    expect(src).toContain("applyFullbody(attire, actId, text)");
    expect(src).toContain("sheet.attire");
    expect(src).toContain("appendEvent(parsedExt.npcEvents");
    expect(src).toContain("completeText(");
    expect(src).toContain("parseAttireReaction(");
    expect(src).toContain("stockFullbodyReaction(");
    expect(src).toContain("stateWriter.updateSession");
    expect(src).toContain("turnId: null");
    expect(src).toContain("pending: true");
  });

  it("衣装路由 GET 返回藏衣阁视图；画像路由以头像为参考图调图像编辑模型并落盘缓存", () => {
    const attire = readSrc("app/api/game/world/attire/route.ts");
    expect(attire).toContain("buildWardrobeView({");
    expect(attire).toContain("collection,");
    const shot = readSrc("app/api/game/world/attire/shot/route.ts");
    expect(shot).toContain("generateImageWithReference(");
    expect(shot).toContain("loadCharacterAvatarRef(");
    expect(shot).toContain("composeOutfitEditPrompt(");
    expect(shot).toContain("composeOutwardLook(");
    expect(shot).toContain("outfitShotKey(");
    expect(shot).toContain("data\", \"outfits\"");
    expect(shot).toContain("cached: true");
    const avatarRef = readSrc("core/game/avatar-ref.ts");
    expect(avatarRef).toContain("avatarFileHash(candidate)");
  });

  it("图像客户端有参考图编辑函数（images/generations + image + image_size）", () => {
    const src = readSrc("core/llm/image-client.ts");
    expect(src).toContain("export async function generateImageWithReference(");
    expect(src).toContain("Qwen/Qwen-Image-Edit-2509");
    expect(src).toContain("image: dataUrl");
    expect(src).toContain("image_size: size");
    expect(src).toMatch(/const model = cfg\.model && \/edit\/i\.test\(cfg\.model\) \? cfg\.model : IMAGE_EDIT_DEFAULT_MODEL;/);
  });

  it("面板：藏衣阁图鉴、画像按钮与外化描述、衣橱得手换上、反应滚入视野；衣柜职责纯净（不再设暗牢直达入口）", () => {
    const src = readSrc("components/game/saga/AttirePanel.tsx");
    expect(src).toContain("衣橱 · 藏衣阁");
    expect(src).toContain("at-closet-grid");
    expect(src).toContain("at-closet-item");
    expect(src).toContain("data-closet={it.name}");
    expect(src).toContain("未得");
    expect(src).toContain("wearFromCloset");
    // v3.106 起衣柜职责纯净：穿脱/器具/生图/换装推演，不设跨场景的暗牢直达入口（调教台在地牢面板内）
    expect(src).toContain("衣柜职责纯净");
    expect(src).not.toContain("硬核调教已迁入暗牢");
    expect(src).not.toContain("onOpenDungeon");
    expect(src).toContain("/api/game/world/fullbody");
    expect(src).toContain("🖼 依此刻衣着画一张");
    expect(src).toContain("/api/game/world/attire/shot");
    expect(src).toContain("外化描述");
    expect(src).toContain("scrollIntoView");
    // v3.106 起画像描述允许 `|| undefined`（loreByName 无条目时交给接口用默认描述）；旧断言「源码不许出现 undefined」已过期，
    // 改为守真正要守的：不把 undefined 当文案直接渲染到界面上。
    expect(src).not.toMatch(/>\s*undefined\s*</);
  });

  it("主叙事/传音提示词读到的衣装上下文带姿态束缚痕迹（同一份 attire 流到所有推演）", () => {
    const engine = readSrc("core/game/game-engine.ts");
    expect(engine).toContain("import { attireOfSheetGendered, buildAttireContext } from \"./attire\";");
    expect(engine).toContain("ctx.attireBoard = buildAttireContext({ present: attireRows });");
    const face = readSrc("app/api/game/world/face/route.ts");
    expect(face).toContain("!recipient.blind && {");
    expect(face).toContain("attireMe: attireContextLine(me,visibleOutfit(allSheets[me]))");
    expect(face).toContain("attireTarget: attireContextLine(");
    const chat = readSrc("app/api/game/world/chat/route.ts");
    expect(chat).toContain("attire:attireOfSheetGendered(speakerSheet)");
    const ctx = readSrc("core/game/attire.ts");
    expect(ctx).toContain("【姿态 · 束缚 · 痕迹 · 必须当真】");
    expect(ctx).toContain("姿态：${ATTIRE_POSE_LABEL[ta.pose]}");
    expect(ctx).toContain("束缚：${ta.restraints.map((r) => ATTIRE_RESTRAINT_LABEL[r]).join(\"、\")}");
  });
});

describe("v3.48.0 · 盲测揪出的三处硬伤（回归）", () => {
  it("衣橱收藏持久：换下的玄铁软甲仍在名单里，不会变回「未得」", () => {
    const owned = mergeWardrobeOwned(["玄铁软甲"], ["银丝锁子甲", "玄铁软甲", "不存在的衣裳", ""]);
    expect(owned).toEqual(["玄铁软甲", "银丝锁子甲"]);
    const view = buildWardrobeView({ ownedNames: owned, attire: normalizeAttire({ worn: { armor: { name: "银丝锁子甲", state: "worn" } } }) });
    const iron = view.items.find((i) => i.name === "玄铁软甲")!;
    expect(iron.owned).toBe(true);
    expect(iron.worn).toBe(false);
    expect(iron.sourceNote).toContain("已收进衣橱");
    const silver = view.items.find((i) => i.name === "银丝锁子甲")!;
    expect(silver.owned).toBe(true);
    expect(silver.worn).toBe(true);
    // 没得手的还是未得
    expect(view.items.find((i) => i.name === "龙鳞宝甲")!.owned).toBe(false);
    // 路由：穿/换时把名字并进玩家人物卡的 wardrobeOwned，GET 时读回来
    const route = readSrc("app/api/game/world/attire/route.ts");
    expect(route).toContain("mergeWardrobeOwned(prevList, add)");
    expect(route).toContain("wardrobeOwned: mergedList");
    expect(route).toContain("ownedNames: ownedMerged");
    expect(route).toContain("const ownedMerged = mergeWardrobeOwned(ownedRaw, backfill)");
  });

  it("默认穿着的每一件都叫得出衣柜库里的名字（同色下裙/素白亵裤…），旧别名读档时自动归正", () => {
    const libNames = new Set(WARDROBE_LIBRARY.map((w) => w.name));
    for (const a of [defaultAttire(), normalizeAttire({ worn: { outer: { name: "月白罗裙", state: "worn" } }, off: { underwear: "亵裤" } }), normalizeAttire({ worn: { top: { name: "素色中衣", state: "worn" } } })]) {
      for (const w of Object.values(a.worn)) {
        if (w && w.state !== "off") expect(libNames.has(w.name), `${w.name} 应是衣柜库里的名字`).toBe(true);
      }
      for (const off of Object.values(a.off)) {
        if (off) expect(libNames.has(off), `${off} 应是衣柜库里的名字`).toBe(true);
      }
    }
    expect(normalizeAttire({ worn: { bottom: { name: "同色长裙", state: "worn" }, underwear: { name: "亵裤", state: "worn" } } }).worn.bottom?.name).toBe("同色下裙");
    expect(normalizeAttire({ worn: { underwear: { name: "亵裤", state: "worn" } } }).worn.underwear?.name).toBe("素白亵裤");
    const view = buildWardrobeView({ attire: normalizeAttire({ worn: { bottom: { name: "同色长裙", state: "worn" }, underwear: { name: "亵裤", state: "worn" } } }) });
    expect(view.items.find((i) => i.name === "同色下裙")!.worn).toBe(true);
    expect(view.items.find((i) => i.name === "素白亵裤")!.worn).toBe(true);
    // 旧的默认穿着也不能再出现未入库的名字
    expect(WARDROBE_LIBRARY.some((w) => w.name === "亵裤")).toBe(false);
  });

  it("画像参考图必须是完整 MIME（image/png）——写成 png 服务方会当文件路径去读（400 LoadImage）", () => {
    const avatarRef = readSrc("core/game/avatar-ref.ts");
    expect(avatarRef).toContain('png: "image/png"');
    expect(avatarRef).toContain('jpeg: "image/jpeg"');
    expect(avatarRef).toContain('webp: "image/webp"');
    const shot = readSrc("app/api/game/world/attire/shot/route.ts");
    expect(shot).toContain("avRef.mime");
    const client = readSrc("core/llm/image-client.ts");
    expect(client).toContain('rawMime.startsWith("image/")');
    expect(client).toContain("`data:${mime};base64,");
  });

  it("全身动作不谎称「结算」，当场反应标「— 当场 —」；提示词禁止编造没写的衣物束缚", () => {
    const ui = readSrc("components/game/saga/AttirePanel.tsx");
    expect(ui).toContain('setReactTag("now")');
    expect(ui).toContain("— 推演 —");
    expect(ui).toContain('setReactTag("settle")');
    const fb = readSrc("core/game/fullbody.ts");
    expect(fb + readSrc("core/game/prompt-studio.ts")).toContain("上面没写的衣物、鞋袜、束缚、痕迹一律不许出现");
    expect(fb).toContain("松绑放开");
    const pr = buildFullbodyPrompt({
      me: "阮白", target: "阮白", isSelf: true, bondLabel: "你自己", actionLabel: "松绑放开",
      actionLine: "阮白（自己）：松了绑，站起身来", attireLine: attireContextLine("阮白", defaultAttire()), round: 1,
    });
    expect(pr.system).toContain("不许出现");
    expect(pr.system).toContain("松绑放开");
  });

  it("衣柜换装也只让穿「已得」的衣裳：未得的只摆橱窗、压暗标「未得」且按钮禁用", () => {
    const ui = readSrc("components/game/saga/AttirePanel.tsx");
    expect(ui).toContain("const ownedNames = new Set(");
    expect(ui).toContain('data-owned={owned ? "1" : "0"}');
    expect(ui).toContain("disabled={working || touchingLocked || !owned}");
    expect(ui).toContain('"未得"');
    expect(ui).toContain("扒下来就是你的");
  });
});
