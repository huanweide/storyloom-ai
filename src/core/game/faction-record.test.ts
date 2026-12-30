import { expect, it } from "vitest";
import { buildGameSystemPrompt } from "./game-prompts";
import { parseExtensions } from "./session-extensions";
import { factionRecords, factionRecall } from "./faction-record";

const playerName = "小明";
const sheets = {
  苏晴: { name: "苏晴", faction: "南剑阁", title: "执事", background: "与北剑阁暗中往来" },
  林舒: { name: "林舒", faction: "北剑阁", rank: "堂主" },
  玄影: { name: "玄影", faction: "南剑阁", title: "阁主" },
};
const ext = parseExtensions({
  acquaintances: [{ a: playerName, b: "苏晴", round: 1 }],
  npcEvents: [
    { line: "北剑阁的林舒来送礼。", who: ["林舒"], knownBy: [playerName], round: 2 },
    { line: "玄影密谋入城。", who: ["玄影"], knownBy: ["玄影"], round: 3 },
  ],
  factionLore: [{ name: "南剑阁", facts: ["逢五开市。", "玄影曾来此地。", "全门二十人。", "可信度８０％"] }],
});
const input = { ext, playerName, sheets, round: 4 };

it("已知事件只认有卡且归属吻合的人，口耳相传和正文回忆不带隐藏底稿", () => {
  const cards = factionRecords(input);
  expect(cards.find(f => f.name === "北剑阁")?.members).toEqual(["林舒"]);
  expect(cards.find(f => f.name === "南剑阁")?.members).toEqual(["苏晴"]);
  const prompt = buildGameSystemPrompt({
    bookName: "行路", chapterTitle: "山中", outline: null, existingContent: null,
    characters: [], worldLore: [], previousTurns: [], entities: [], items: [],
    currentRound: 4, totalWords: 0, maxWords: 3000, plotProgress: 5,
    factionsBoard: factionRecall(input),
  });
  expect(prompt).toContain("苏晴");
  expect(prompt).toContain("执事");
  expect(prompt).toContain("林舒");
  expect(prompt).toContain("逢五开市");
  expect(factionRecall(input)).not.toMatch(/玄影|暗中|二十人|％/);
});

it("人物改投后旧门派不再列人，同名有歧义的名册不串职", () => {
  const moved = { ...sheets, 苏晴: { name: "苏晴", faction: "北剑阁", rank: "长老" } };
  expect(factionRecords({ ...input, sheets: moved }).find(f => f.name === "南剑阁")?.members).toEqual([]);
  const ambiguous = { ...moved, 苏晴二: { name: "苏晴", faction: "南剑阁", rank: "阁主" } };
  expect(factionRecall({ ...input, sheets: ambiguous })).not.toContain("苏晴");
});

it("仅有同名世界设定、背景提及或不知情事件，不能收录", () => {
  const empty = parseExtensions({ acquaintances: ext.acquaintances, npcEvents: [ext.npcEvents?.[1]] });
  expect(factionRecords({ ...input, ext: empty, sheets: { 苏晴: { background: "曾路过南剑阁" }, 玄影: sheets.玄影 } })).toEqual([]);
});

it("只沿玩家听过的设定名建卡，旧任职、冒名传言和个人暗线不能盖过现职", () => {
  const heard = parseExtensions({
    acquaintances: ext.acquaintances,
    npcEvents: [{ line: "渡口传来白鹤堂的消息。", who: ["摊主"], knownBy: [playerName], round: 2 }],
    factionLore: [{ name: "南剑阁", facts: [
      "苏晴是南剑阁的掌门。", "无名甲出任长老。", "门下弟子共 32 人。", "平日施粥。"
    ] }],
  });
  const snapshot = { lore: [{ title: "白鹤堂" }, { title: "黑鹤堂" }] };
  const cards = factionRecords({ ...input, ext: heard, snapshot });
  expect(cards.map(c => c.name)).toEqual(["南剑阁", "白鹤堂"]);
  expect(cards[0].facts.map(f => f.text)).toEqual(["平日施粥。"]);
  expect(cards[0].leader).toBe("");
  expect(cards[0].memberCards[0].title).toBe("执事");
});

it("同名势力和角色分开，门派职衔不吞进名字，假身份不借真人立卡", () => {
  const records = factionRecords({ ...input, ext: parseExtensions({}),
    entities: [{ name: "苏晴", type: "character" }, { name: "苏晴", type: "faction" }, { name: "林舒", type: "character", hidden: true }],
    sheets: { ...sheets, 苏晴: { name: "苏晴", title: "南剑阁掌门" } },
  });
  expect(records.map(f => f.name).sort()).toEqual(["苏晴", "南剑阁"].sort());
  expect(records.find(f => f.name === "南剑阁")?.leader).toBe("苏晴");
  expect(records.find(f => f.name === "苏晴")?.members).toEqual([]);
});
