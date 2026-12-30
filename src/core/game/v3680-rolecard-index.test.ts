import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildTaskOffers, taskContactCard, taskContactToSheet, TASK_CONTACTS } from "./task-core";
import { roleCardToSheetData, sheetToRoleCard } from "../../components/game/saga/RoleCard";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("v3.68.0 · 角色卡索引：只认人、只指路；真正的卡永远是外部 CharacterSheetPanel", () => {
  it("任务区六位对接人都有完整小传，名字、身份、落脚处与告示一致", () => {
    const offers = buildTaskOffers(1);
    expect(offers).toHaveLength(6);
    for (const o of offers) {
      const card = TASK_CONTACTS[o.giver];
      expect(card, `缺少 ${o.giver} 的角色卡`).toBeTruthy();
      expect(card.name).toBe(o.giver);
      expect(card.title).toBe(o.giverTitle);
      expect(card.location).toBe(o.location);
      expect(["男", "女"]).toContain(card.gender);
      for (const k of ["temperament", "appearance", "speech", "cares", "background", "attitude", "tip"] as const) {
        expect(card[k].length, `${o.giver} 的 ${k} 太短`).toBeGreaterThan(6);
      }
    }
    expect(Object.keys(TASK_CONTACTS).sort()).toEqual([...offers.map((o) => o.giver)].sort());
  });

  it("未登记的新对接人退化为一张基础卡，不编造小传", () => {
    const c = taskContactCard("新来的管事", { giverTitle: "码头副管事", location: "渡口" });
    expect(c.name).toBe("新来的管事");
    expect(c.title).toBe("码头副管事");
    expect(c.location).toBe("渡口");
    expect(c.gender).toBe("不详");
    expect(c.temperament ?? "").toBe("");
    expect(c.appearance ?? "").toBe("");
    const d = taskContactCard("无名氏");
    expect(d.title).toBe("对接人");
    expect(d.location).toBe("");
    expect(taskContactCard("苏娘子")).not.toBe(TASK_CONTACTS["苏娘子"]);
  });

  it("角色卡档案映射：读得到身份、性子、模样、来历，也接住关系与信任，不补不存在的字段", () => {
    const card = sheetToRoleCard("周伯", {
      title: "藏经阁守阁人",
      role: "旧仆",
      gender: "男",
      realm: "筑基后期",
      location: "藏经阁",
      personality: "寡言，守规矩，护短。",
      appearance: "青灰短褐，手背有旧墨痕。",
      background: ["在姜家守了半辈子阁", "认得每一卷残页"],
      cares: "阁里的书不能被雨淋。",
    }, { relation: "誓约", trust: 58, power: 42 });
    expect(card.name).toBe("周伯");
    expect(card.title).toBe("藏经阁守阁人");
    expect(card.role).toBe("旧仆");
    expect(card.gender).toBe("男");
    expect(card.realm).toBe("筑基后期");
    expect(card.location).toBe("藏经阁");
    expect(card.personality).toContain("护短");
    expect(card.appearance).toContain("墨痕");
    expect(card.background).toContain("守了半辈子阁");
    expect(card.cares).toContain("不能被雨淋");
    expect(card.relation).toBe("誓约");
    expect(card.trust).toBe(58);
    expect(card.power).toBe(42);
    const bare = sheetToRoleCard("路人", null);
    expect(bare.name).toBe("路人");
    expect(bare.title).toBeUndefined();
    expect(bare.personality).toBeUndefined();
  });

  it("身份与角色同值时只显一次；已有称呼优先于档案里的旧称；所在也认识外部卡的 status.location", () => {
    const same = sheetToRoleCard("甲", { title: "掌柜", role: "掌柜" });
    expect(same.title).toBe("掌柜");
    expect(same.role).toBeUndefined();
    const base = sheetToRoleCard("乙", { title: "档案旧称", role: "档案角色" }, { title: "告示称呼" });
    expect(base.title).toBe("告示称呼");
    expect(base.role).toBe("档案角色");
    expect(sheetToRoleCard("丙", { status: { location: "回春堂" } }).location).toBe("回春堂");
  });

  it("任务对接人的小传转成既有 saga 角色卡档案：身份/性子/模样/谈吐/来历/在意/所在都落进同一张外部卡", () => {
    const raw = TASK_CONTACTS["苏娘子"];
    const sheet = taskContactToSheet(raw);
    expect(sheet.name).toBe("苏娘子");
    expect(sheet.role).toBe("回春堂掌柜");
    expect(sheet.gender).toBe("女");
    expect(sheet.personality).toBe(raw.temperament);
    expect(sheet.appearance).toBe(raw.appearance);
    expect(sheet.speech).toBe(raw.speech);
    expect(sheet.background).toBe(raw.background);
    expect(String(sheet.notes)).toContain(`在意：${raw.cares}`);
    expect(String(sheet.notes)).toContain(`对你：${raw.attitude}`);
    expect(String(sheet.notes)).toContain(`提醒：${raw.tip}`);
    expect(sheet.status).toEqual({ location: "回春堂" });
    // 未登记的人不编性别，也不产生「不详」的假字段
    const unknown = taskContactToSheet(taskContactCard("新来的管事", { giverTitle: "副管事", location: "渡口" }));
    expect(unknown.gender).toBeUndefined();
    expect(unknown.role).toBe("副管事");
  });

  it("RoleCard 只做索引与头像：点下去发角色卡总线事件；不再 createPortal、不再自绘浮层或抢 Esc", () => {
    const src = read("src/components/game/saga/RoleCard.tsx");
    expect(src).toContain("import { requestCharacterCard } from \"@/core/game/character-card-bus\"");
    expect(src).toContain("requestCharacterCard(name, fallbackSheet ?? roleCardToSheetData(card))");
    expect(src).not.toContain("createPortal");
    expect(src).not.toContain("RoleCardOverlay");
    expect(src).not.toContain("aria-modal");
    expect(src).not.toContain("data-role-card");
    expect(src).not.toContain("document.addEventListener(\"keydown\"");
    expect(src).not.toContain("提示词");
    expect(src).toContain("aria-label={`查看${name}的角色卡`}");
    expect(src).toContain("data-role-index={name}");
    expect(src).toContain("hasAvatar !== false && !failed");
    expect(src).toContain("onError={() => setFailed(true)}");
    expect(src).toContain("slice(0, 1)");
    // 兜底档案只给外部卡用：从索引小传可还原出同一个人
    const fallback = roleCardToSheetData(sheetToRoleCard("周伯", { title: "藏经阁守阁人", role: "旧仆", personality: "护短", status: { location: "藏经阁" } }));
    expect(fallback.name).toBe("周伯");
    expect(fallback.role).toBe("藏经阁守阁人");
    expect(fallback.title).toBe("旧仆");
    expect(fallback.personality).toBe("护短");
    expect(fallback.status).toEqual({ location: "藏经阁" });
  });

  it("角色卡总线：派发带 name/sheet 的 CustomEvent，页面只监听一次并统一打开外部角色卡", () => {
    const bus = read("src/core/game/character-card-bus.ts");
    expect(bus).toContain("OPEN_CHARACTER_CARD_EVENT = \"storyloom:open-character-card\"");
    expect(bus).toContain("new CustomEvent<CharacterCardRequestDetail>(OPEN_CHARACTER_CARD_EVENT");
    expect(bus).toContain("detail: { name: nm, sheet:");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("import { OPEN_CHARACTER_CARD_EVENT } from \"@/core/game/character-card-bus\"");
    expect(page).toContain("window.addEventListener(OPEN_CHARACTER_CARD_EVENT, onCardRequest)");
    expect(page).toContain("window.removeEventListener(OPEN_CHARACTER_CARD_EVENT, onCardRequest)");
    expect(page).toContain("setSheetFallback(detail?.sheet && typeof detail.sheet === \"object\" ? detail.sheet : null)");
    expect(page).toContain("setTasksOpen(false);");
    expect(page).toContain("setMarketOpen(false);");
    expect(page).toContain("setSheetName(nm);");
    expect(page).toContain("setSheetOpen(true);");
    expect(page).toContain("fallbackSheet={sheetFallback}");
    // 真的接到既有的那一张外部角色卡，而不是新画一张
    expect(page.indexOf("OPEN_CHARACTER_CARD_EVENT")).toBeLessThan(page.indexOf("<CharacterSheetPanel"));
    expect(page).toContain("<CharacterSheetPanel");
  });

  it("任务区：告示卡、手上的事、谈判头、消息说话人、已了结都带索引；全部走总线，没有第二张浮层", () => {
    const src = read("src/components/game/saga/TaskPanel.tsx");
    expect(src).toContain("RoleCardIndex");
    expect(src).not.toContain("RoleCardOverlay");
    expect(src).not.toContain("setCardName");
    expect(src).toContain("RoleCardPortrait");
    expect(src).toContain("requestCharacterCard");
    expect(src).toContain("const openCard = (name: string) => requestCharacterCard(name, roleCardToSheetData(cardFor(name)));");
    expect(src).toContain("contacts?: Record<string, ContactView>");
    expect(src).toContain("const roleSagaId = sagaId || view?.sagaId || \"\"");
    expect(src).toContain("const cardFor = (name: string): RoleCardData =>");
    expect(src).toContain("hasAvatar: c.hasAvatar");
    expect(src).toContain("<RoleCardIndex card={cardFor(t.giver)} sagaId={roleSagaId} size={22} />");
    expect(src).toContain("<RoleCardIndex card={cardFor(o.giver)} sagaId={roleSagaId} size={24} />");
    expect(src).toContain("<RoleCardIndex card={cardFor(openOffer.giver)} sagaId={roleSagaId} size={42} />");
    expect(src).toContain("className=\"tk-who-btn\"");
    expect(src).toContain("onClick={() => openCard(openOffer.giver)}");
    expect(src).toContain("<RoleCardPortrait name={openOffer.giver}");
    expect(src).toContain("<em className=\"tk-history-by\">");
    expect(src).toContain("<RoleCardIndex card={cardFor(h.giver)} sagaId={roleSagaId} size={18} showSub={false} showTag={false} />");
    expect(src).toContain("aria-label={`查看${openOffer.giver}的角色卡`}");
  });

  it("后端任务区（v3.70.0 候选2 改版）：GET/POST 只读，不写 saga.characterSheets；contacts 仍带临时小传，暗价/底细不出包", () => {
    const route = read("src/app/api/game/world/tasks/route.ts");
    expect(route).toContain("import { avatarFileHash } from \"@/core/game/avatar\"");
    expect(route).toContain("existsSync");
    expect(route).toContain("function hasPortrait(sagaId: string, name: string): boolean");
    expect(route).toContain("function buildContacts(offers: TaskOffer[], state: TaskState, sagaId: string)");
    expect(route).toContain("contacts: buildContacts(offers, n, sagaId)");
    expect(route).toContain("view: buildView({ ...ext, economy: nextEcon, tradeContracts: nextCons }, res.state, offers, round, sagaId)");
    expect(route).toContain("taskContactCard(name, fallback)");
    expect(route).toContain("select: { id: true, extensions: true, currentRound: true, sagaId: true }");
    expect((route.match(/buildView\(/g) || []).length).toBeGreaterThanOrEqual(4);
    // v3.70.0：只看一眼任务区不再预占人物池；角色卡等正文出现后再按正文建档
    expect(route).not.toContain("ensureContactSheets");
    expect(route).not.toContain("taskContactToSheet");
    expect(route).toContain("recordTradeBreach(");
    // 任务区里的聊天仍靠告示上的对接人小传与谈局（与角色卡无关）
    expect(route).toContain("buildNegotiationPrompt");
    const viewBlocks = route.slice(route.indexOf("function buildView"), route.indexOf("function publicNegotiation"));
    expect(viewBlocks).not.toContain("minPay");
    expect(viewBlocks).not.toContain("maxPay");
    expect(viewBlocks).not.toContain("revealed ?");
    const contactsIndex = route.indexOf("function buildContacts");
    const before = route.slice(contactsIndex, route.indexOf("function buildView"));
    expect(before).toContain("taskContactCard(name, fallback)");
    expect(before).not.toContain("minPay");
    expect(before).not.toContain("info");
  });

  it("外部角色卡接收总线兜底档案；内嵌动词面板/当面互动顶部同样是索引，不再挂自己的浮层", () => {
    const panel = read("src/components/game/saga/CharacterSheetPanel.tsx");
    expect(panel).toContain("fallbackSheet?: Record<string, unknown> | null;");
    expect(panel).toContain("const fetched = (data.sheets || {}) as Record<string, CharacterSheet>;");
    expect(panel).toContain("fbName && initialName === fbName && !fetched[fbName]");
    expect(panel).toContain("[fbName]: { ...(fb as Partial<CharacterSheet>), name: fbName }");
    expect(panel).toContain("const bag = merged as Record<string, unknown>;");
    expect(panel).toMatch(/if\s*\(!open\s*\|\|\s*fieldCard\)\s*return;\s*setName\(initialName\);/);
    expect(panel).toContain("}, [open, initialName, sagaId, sessionId, fallbackSheet, fieldCard]);");
    const mvi = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(mvi).toContain("import { RoleCardIndex, sheetToRoleCard, type RoleCardData, type RoleCardSheet } from \"./RoleCard\";");
    expect(mvi).toContain("sagaId?: string");
    expect(mvi).toContain("sheet?: RoleCardSheet");
    expect(mvi).toContain("<RoleCardIndex card={roleCard} sagaId={sagaId} fallbackSheet={sheet || null} size={32} showSub={false} />");
    expect(mvi).not.toContain("RoleCardOverlay");
    expect(mvi).not.toContain("setCardOpen");
    expect(mvi).not.toContain("提示词");
    const talk = read("src/components/game/saga/InteractionTalk.tsx");
    expect(talk).toContain("import { RoleCardIndex, sheetToRoleCard } from \"./RoleCard\";");
    expect(talk).toContain("<RoleCardIndex card={roleCard} sagaId={sagaId} fallbackSheet={sheet || null} size={22} showSub={false} />");
    expect(talk).not.toContain("RoleCardOverlay");
    expect(talk).not.toContain("setCardOpen");
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("sheet={sheets[activeName] || null}");
    expect(hub).toContain("sagaId={sagaId}");
    expect((hub.match(/sheet=\{sheets\[activeName\] \|\| null\}/g) || []).length).toBeGreaterThanOrEqual(1);
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toMatch(/<TaskPanel\s+sessionId=\{sessionId\}\s+sagaId=\{sagaId\}/);
  });

  it("样式：手机宽度不溢出；索引签与任务区/对话层级分明；已删掉旧的自绘浮层样式，只剩外部角色卡这一张", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".rc-index", ".rc-index-tag", ".rc-ava", ".rc-ava-img", ".tk-meta-card", ".tk-who-btn", ".tk-history-by", ".it-head .rc-index"]) {
      expect(css).toContain(cls);
    }
    for (const gone of [".rc-mask", ".rc-card", ".rc-hero", ".rc-rows", ".rc-row", "@keyframes rc-fade", "z-index:12000"]) {
      expect(css).not.toContain(gone);
    }
    expect(css).toContain(".tk-nego-who .rc-index-txt b{font-size:17px");
  });
});
