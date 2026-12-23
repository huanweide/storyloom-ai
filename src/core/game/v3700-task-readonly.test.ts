import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildTaskOffers, taskContactCard, taskContactToSheet, ensureNegotiation, normalizeTaskState, buildNegotiationPrompt } from "./task-core";
import { wageIndex, normalizeMarketState } from "./market-ledger";

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

describe("v3.70.0 候选2（斯瑞改版）：任务区只读，角色卡等正文出现后再按正文建档", () => {
  it("任务区路由不再写 saga.characterSheets：没有 ensureContactSheets、没有 gameSaga.update", () => {
    const route = read("src/app/api/game/world/tasks/route.ts");
    expect(route).not.toContain("ensureContactSheets");
    expect(route).not.toContain("characterSheets");
    expect(route).not.toContain("taskContactToSheet");
    expect(route).not.toMatch(/prisma\.gameSaga\.(update|upsert|create)/);
    // GET 段（只读）里连 saga 写入都不该有
    const getSeg = route.slice(route.indexOf("export async function GET"), route.indexOf("async function saveTasks"));
    expect(getSeg).not.toContain("prisma.gameSaga");
    expect(getSeg).not.toMatch(/prisma\.gameSession\.update/);
    expect(getSeg).toContain("return NextResponse.json(buildView(ext, state, offers, session.currentRound || 0, session.sagaId || \"\"))");
    expect(route).toContain("contacts: buildContacts(offers, n, sagaId)");
  });
  it("对接人仍随告示带出临时小传：能看、能开卡索引，不靠档案库里有这个人", () => {
    const offers = buildTaskOffers(wageIndex(normalizeMarketState(undefined)));
    expect(offers.length).toBeGreaterThan(0);
    const o = offers[0];
    const card = taskContactCard(o.giver, { giverTitle: o.giverTitle, location: o.location });
    expect(card.name).toBe(o.giver);
    const tempSheet = taskContactToSheet(card);
    expect(tempSheet.name).toBe(o.giver);
    expect(tempSheet.role).toBeTruthy();
    // 未登记的新对接人也有临时小传（告示上给的称呼与落脚处）
    const unknown = taskContactToSheet(taskContactCard("新来的管事", { giverTitle: "副管事", location: "渡口" }));
    expect(unknown.role).toBe("副管事");
  });
  it("任务区里的谈价与聊天不依赖角色卡：prompt 只取告示上的对接人、底细与谈局", () => {
    const offers = buildTaskOffers(wageIndex(normalizeMarketState(undefined)));
    const offer = offers[0];
    const n = ensureNegotiation(normalizeTaskState(undefined), offer, 3);
    expect(n.created).toBe(true);
    const pr = buildNegotiationPrompt({ offer, negotiation: n.negotiation, playerLine: "这活计给多少？", me: "阮白", round: 3 });
    expect(pr.system).toContain(`你正在扮演「${offer.giver}」`);
    expect(pr.user).toContain("这活计给多少？");
    // 没有任何 saga.characterSheets / 人物卡字段参与
    expect(pr.system).not.toContain("characterSheets");
  });
  it("角色索引仍走总线 + 临时小传兜底（外部角色卡照常能打开看）", () => {
    const role = read("src/components/game/saga/RoleCard.tsx");
    expect(role).toContain("requestCharacterCard(name, fallbackSheet ?? roleCardToSheetData(card))");
    const task = read("src/components/game/saga/TaskPanel.tsx");
    expect(task).toContain("requestCharacterCard(name, roleCardToSheetData(cardFor(name)))");
    expect(task).toContain("<RoleCardIndex card={cardFor(o.giver)} sagaId={roleSagaId} size={24} />");
  });
});
