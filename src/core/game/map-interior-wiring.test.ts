import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/**
 * 一条龙 · 接线门禁（2026-12-31 二轮）
 *
 * 「生成真实地图 → 进入 → 地图内部构造丰富」跑通之后，把链条上的每一段接线钉住——
 * 只做一半（比如现场会按三层生成、但地图没把层级发出来；或地图能点进入、但现场不认这处地方）
 * 都会让体验悄悄断掉，这里让测试先红。
 */
describe("一条龙 · 接线（事 → 图 → 进入 → 现场 → 账）", () => {
  const mapRoute = read("src/app/api/game/map/route.ts");
  const mapUi = read("src/components/game/saga/SagaMapFull.tsx");
  const mapCss = read("src/components/game/saga/pact-map.css");
  const page = read("src/app/gamesaga/[sagaId]/page.tsx");
  const scene = read("src/components/game/saga/LivingScene.tsx");
  const fieldStory = read("src/core/game/field-story.ts");
  const district = read("src/core/game/field-district.ts");
  const travel = read("src/core/game/field-travel.ts");
  const encounter = read("src/app/api/game/world/encounter/route.ts");
  const arcsPrompt = read("src/core/game/world-arcs-prompt.ts");
  const arcsTurn = read("src/core/game/world-arcs-turn.ts");
  const engine = read("src/core/game/game-engine.ts");

  it("地图接口：GET 每个节点带内部层级（sites），POST 有 enter 动作写地点账", () => {
    expect(mapRoute).toContain("buildInterior(name, places)");
    expect(mapRoute).toContain("sites?: MapSiteDto[]");
    expect(mapRoute).toContain('action === "enter"');
    expect(mapRoute).toContain("enterPlaceSite(freshPlaces, place, site || undefined, fresh.currentRound)");
    // 进不存在的层要被拦
    expect(mapRoute).toContain("这处地方没有这一层");
  });

  it("地图界面：选中有层级的地点出「内部层梯」，每层可点、有「进入」按钮并回传父级", () => {
    expect(mapUi).toContain("data-atlas-interior");
    expect(mapUi).toContain("data-enter-site");
    expect(mapUi).toContain("onEnterSite");
    expect(mapUi).toContain('action: "enter"');
    expect(mapUi).toContain("sites?: MapSiteDto[]");
    expect(mapCss).toContain(".pact-atlas .atlas-interior");
    expect(mapCss).toContain(".pact-atlas .atlas-interior-step");
    // 已踏足 / 门槛 / 层位都要显示
    expect(mapUi).toContain("已踏足");
    expect(mapUi).toContain("门槛：");
    expect(mapUi).toContain("tierLabel");
  });

  it("主页接线：地图「进入」→ 关地图开现场，并把要落进去的那处交给游历", () => {
    expect(page).toContain("onEnterSite={(place, site) => {");
    expect(page).toContain("setEnterTarget({ place");
    expect(page).toContain("enterTarget={enterTarget}");
  });

  it("游历现场：首读后自动走进目标地（有现场 add / 没现场 create），层卡带门槛说明", () => {
    expect(scene).toContain("enterTarget?: { place: string; site?: string } | null");
    expect(scene).toContain('run(hasScene ? "add" : "create", enterTarget.place)');
    expect(scene).toContain("data-site-meta");
    // 本地先列脚下这一处的层，不被同地区别处的层混排挤掉
    expect(scene).toContain('x.id.startsWith("s" + ownField + "p")');
  });

  it("现场生成：地图里的三层＝现场三处地点（draft 钉地名 / start 压回层名门槛 / view 带 tier+gate+purpose）", () => {
    expect(fieldStory).toContain("export type PlaceDraft");
    expect(fieldStory).toContain("export function draft(seed: string, sites?: PlaceDraft[])");
    expect(fieldStory).toContain("export function start(raw: string, c: Context, id: string, destination?: string, sites?: PlaceDraft[])");
    expect(fieldStory).toContain("place.gate = String(s.gate)");
    expect(fieldStory).toContain("...(p.gate ? { gate: p.gate } : {})");
    // district：addField 透传 sites；project 保留层级信息 + 当前现场那组排最前
    expect(district).toContain("addField(b: Book, c: Context, raw: string, id: string, destination?: string, sites?: PlaceDraft[])");
    expect(district).toContain("...(gate ? { gate } : {})");
    expect(district).toContain('const herePrefix = "s" + a.active + "p"');
  });

  it("游历路由：create/add 读地点账的内部层级传给现场；现场走位记「踏足了哪一层」", () => {
    expect(encounter).toContain("c.ext.places?.sites?.[name]");
    expect(encounter).toContain("field.draft(name, sites)");
    expect(encounter).toContain("addField(b, c, await write(prompt, 3400), crypto.randomUUID(), name, sites)");
    expect(encounter).toContain("recordSiteVisit(c.ext.places, active.w.title, here.name, c.round)");
  });

  it("地点账回写：现场的层归到那处地方名下（地图里「里面」可见），按标题也认回已来过的现场", () => {
    expect(travel).toContain("places.sites?.[host]");
    expect(travel).toContain("const parent = hostSites.has(p.name) && host !== p.name ? host : area.key");
    expect(travel).toContain("field.w.title === name");
  });

  it("叙事与长期：天下事注入「玩家已踏进过哪几层」；站在弧地的某一层也算入局", () => {
    expect(arcsPrompt).toContain("visited?: Record<string, Record<string, number>>");
    expect(arcsPrompt).toContain("玩家已踏进过");
    expect(engine).toContain("renderArcsBoard(arcs, clashes, { visited: visitedSites })");
    expect(arcsTurn).toContain("atArcPlace");
    expect(arcsTurn).toContain("(places0.sites?.[a.place] || []).some((s) => s.name === here)");
  });
});
