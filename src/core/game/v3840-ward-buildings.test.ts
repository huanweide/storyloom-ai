import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  DISTRICT_BUILDINGS, countDistrictBuildings, findDistrictBuilding, listDistrictBuildings,
} from "./district";

const root = (p: string) => resolve(process.cwd(), p);
const read = (p: string) => readFileSync(root(p), "utf8");

describe("v3.84.0 · 坊市建筑群与暗牢底景", () => {
  it("名录十四处均开放，含酒馆、宅邸、民居、皇城与巡守卫所", () => {
    const list = listDistrictBuildings();
    expect(list.map((b) => b.id)).toEqual(["market", "merchant-street", "blackmarket", "erotic-shop", "arena", "courtyard", "brothel", "dungeon", "workshop", "inn", "manor", "homes", "palace", "justice"]);
    expect(list.filter((b) => b.status === "open").map((b) => b.id)).toEqual(["market", "merchant-street", "blackmarket", "erotic-shop", "arena", "courtyard", "brothel", "dungeon", "workshop", "inn", "manor", "homes", "palace", "justice"]);
    expect(list.filter((b) => b.status === "sealed").map((b) => b.id)).toEqual([]);
    expect(countDistrictBuildings()).toEqual({ open: 14, sealed: 0, total: 14 });
  });

  it("名录是机器正本：取出的副本改不动它，未知门牌取不到", () => {
    const copy = listDistrictBuildings();
    copy[0].name = "被改掉";
    copy[1].blurb = "被改掉";
    copy.pop();
    const again = listDistrictBuildings();
    expect(again).toHaveLength(14);
    expect(again[0].name).toBe("集市");
    expect(again[1].blurb).toContain("掌柜");
    expect(Object.isFrozen(DISTRICT_BUILDINGS)).toBe(true);
    expect(findDistrictBuilding("market")?.status).toBe("open");
    expect(findDistrictBuilding("nope")).toBeUndefined();
  });

  it("每栋屋都有门脸与一句话；亮灯屋写明动作词，留白屋不接动作", () => {
    for (const b of DISTRICT_BUILDINGS) {
      expect(b.name.length).toBeGreaterThan(0);
      expect(Array.from(b.glyph).length).toBe(1);
      expect(b.eyebrow.length).toBeGreaterThan(0);
      expect(b.blurb.length).toBeGreaterThan(8);
      expect(b.actionLabel.length).toBeGreaterThan(0);
      if (b.status === "open") expect(b.actionLabel).not.toContain("尚未");
      else expect(b.actionLabel).toBe("尚未开张");
    }
  });

  it("建筑群门脸只读名录：加一条名录就多一栋屋，不用改写街区结构", () => {
    const ward = read("src/components/game/saga/WardCluster.tsx");
    expect(ward).toContain("listDistrictBuildings()");
    expect(ward).toContain("countDistrictBuildings()");
    expect(ward).not.toContain(" DISTRICT_BUILDINGS = ");
    expect(ward).toContain("data-building={b.id}");
    expect(ward).toContain("data-status={b.status}");
    expect(ward).toContain("disabled={!open}");
    expect(ward).toContain("ward-house");
    expect(ward).toContain("尚未开张");
    expect(ward).toContain("坊市是活的");
  });

  it("坊市先站在建筑群里：点集市才进摊棚，点行商街/暗牢各自推门，街面可回建筑群", () => {
    const mp = read("src/components/game/saga/MarketPanel.tsx");
    expect(mp).toContain("WardCluster");
    expect(mp).toContain("<WardCluster onEnter={enterBuilding}");
    expect(mp).toContain("const [insideMarket, setInsideMarket] = useState(false)");
    expect(mp).toContain('if (id === "market") { setInsideMarket(true); return; }');
    expect(mp).toContain('if (id === "merchant-street") { setMerchantOpen(true); return; }');
    expect(mp).toContain('if (id === "dungeon") { setDungeonBack("ward"); setDungeonOpen(true); }');
    expect(mp).toContain("返回坊市建筑群");
    // 原集市街面一行未删：摊价、招工短笺、闲话仍由原来的接口与类名承载
    expect(mp).toContain('data-testid="market-panel"');
    expect(mp).toContain('aria-label="摊货"');
    expect(mp).toContain("/api/game/world/market?sessionId=");
    // 行商街与暗牢复用既有面板，不另造账本
    expect(mp).toContain("<MerchantPanel");
    expect(mp).toContain("<DungeonPanel");
    expect(mp).toContain('setDungeonBack("merchant")');
    expect(mp).toContain('if (dungeonBack === "merchant") setMerchantOpen(true)');
    expect(mp).toContain("createPortal(");
    // 行商街面板原生 z-index:86 低于坊市弹层遮罩 z-110，必须包一层抬高层级，否则门推开了却点不到
    expect(mp).toContain('<div className="ward-layer">');
  });

  it("原入口没断：右侧书口仍直接挂 MarketPanel；行商街巷尾暗门仍能到暗牢", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("import { MarketPanel }");
    expect(page).toContain("<MarketPanel sessionId={sessionId}");
    expect(page).toContain('aria-label="打开坊市面板"');
    const merchant = read("src/components/game/saga/MerchantPanel.tsx");
    expect(merchant).toContain("onOpenDungeon");
    expect(merchant).toContain("mn-dark-door");
  });

  it("v3.89 暗牢升级为「地牢总览 ⇄ 确定性调教台」（保留原账本接口与独立作用域样式）", () => {
    const dg = read("src/components/game/saga/DungeonPanel.tsx");
    expect(dg).toContain('aria-label="暗牢"');
    expect(dg).toContain("/api/game/world/dungeon?sessionId=");
    expect(dg).toContain("dg-panel dg-hardcore");
    expect(dg).toContain("dg-top");
    expect(dg).toContain("返回地牢总览");
    expect(dg).toContain("离开暗牢 ✕");
    expect(dg).toContain('stage="dungeon"');
    expect(dg).toContain("@/styles/dungeon-hardcore.css");
  });

  it("地牢背景图已落进 public：真实 JPEG、体积足够，并有署名与许可", () => {
    const img = root("public/game/ward/dungeon-passage.jpg");
    expect(existsSync(img)).toBe(true);
    expect(statSync(img).size).toBeGreaterThan(120 * 1024);
    const head = readFileSync(img).subarray(0, 3);
    expect([...head]).toEqual([0xff, 0xd8, 0xff]);
    const credits = read("public/game/ward/CREDITS.md");
    expect(credits).toContain("dungeon-passage.jpg");
    expect(credits).toContain("Pexels License");
  });

  it("全局样式：建筑群有灯、有留白门脸、小屏折列与减弱动效；暗牢底景走同一张图", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".ward-root", ".ward-grid", ".ward-house", ".ward-lantern", ".ward-roof", ".ward-facade", ".ward-go", ".ward-house.is-sealed", ".ward-back", ".dg-hero"]) {
      expect(css).toContain(cls);
    }
    expect(css).toContain('url("/game/ward/dungeon-passage.jpg")');
    expect(css).toContain("@media (max-width:760px)");
    expect(css).toContain("@media (max-width:520px)");
    expect(css).toContain("@keyframes ward-flicker");
    expect(css).toContain(".ward-lantern{animation:none}");
    expect(css).toContain(".ward-layer{position:relative;z-index:1900}");
    // 留白屋禁用悬停浮起，免得看上去像能推门
    expect(css).toContain(".ward-house:hover:not(:disabled)");
  });
});
