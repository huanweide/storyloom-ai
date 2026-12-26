import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { pinkLayersFromAttire } from "./pink-layers";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("手持兵刃 3D 设计（v3.103.0）：衣柜 held 槽 → 3D 右手挂件", () => {
  it("pinkLayersFromAttire 读出 heldWeapon，空/脱下时不持", () => {
    expect(pinkLayersFromAttire({ worn: { held: { name: "铁剑", state: "worn" } } }).heldWeapon).toBe("铁剑");
    expect(pinkLayersFromAttire({ worn: { held: { name: "折扇", state: "off" } } }).heldWeapon).toBe("");
    expect(pinkLayersFromAttire().heldWeapon).toBe("");
    expect(pinkLayersFromAttire({ worn: { held: { name: "拂尘" } }, off: { held: "拂尘" } }).heldWeapon).toBe("拂尘");
  });

  it("Doll3D 接线：六类兵刃建模 + 右手骨挂接 + 随图层刷新 + 属性外露", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain("setHeldWeapon(next.heldWeapon)");
    expect(src).toContain("const heldWeapon = new THREE.Group()");
    expect(src).toContain('heldWeapon.name = "pink.heldWeapon"');
    expect(src).toContain("if (heldWeapon.visible) for (const fn of heldWeaponFns) fn()");
    expect(src).toContain("data-held-weapon=");
    for (const re of [/剑|枪|匕首|刀/, /扇/, /拂尘/, /灯笼/]) expect(src).toMatch(re);
    expect(src).toContain("findNode(root, \"J_Bip_R_Hand\")");
  });
});
