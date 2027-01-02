import { describe, expect, it } from "vitest";
import { ULTIMATE_CHARGE_FULL } from "./battle-ultimate";
import { realmHit } from "./battle-profile";
import { DODGE, dodgeChance } from "./battle-dodge";
import {
  artMotif,
  attackDirection,
  chargeFull,
  detailTier,
  intensityOf,
  maskDamageText,
  motionProfile,
  particleBudget,
  quietBeat,
  realmCue,
  toneProfile,
  ultimateIdentity,
  weaponFamily,
} from "./battle-fx";

describe("battle-fx 纯函数底座", () => {
  it("招式族按兵器与投送准确分类", () => {
    expect(weaponFamily("断念拳")).toBe("fist");
    expect(weaponFamily("穿云掌")).toBe("palm");
    expect(weaponFamily("飞花剑谱")).toBe("sword");
    expect(weaponFamily("断山刀")).toBe("blade");
    expect(weaponFamily("铁爪功")).toBe("blade");
    expect(weaponFamily("打狗棒")).toBe("pole");
    expect(weaponFamily("霸王枪")).toBe("pole");
    expect(weaponFamily("飞镖", "hidden")).toBe("hidden");
    expect(weaponFamily("一阳指", "ranged")).toBe("finger");
    expect(weaponFamily("凌波微步", "light")).toBe("step");
    expect(weaponFamily("九节鞭")).toBe("ranged");
  });

  it("招牌功法纹饰、精细度分层与受击方向推导准确", () => {
    expect(artMotif("穿云掌")).toBe("cloud");
    expect(artMotif("烈阳掌")).toBe("solar");
    expect(artMotif("飞花剑谱")).toBe("blossom");
    expect(artMotif("回浪剑")).toBe("ripple");
    expect(artMotif("冰心诀")).toBe("crystal");
    expect(artMotif("断念拳")).toBe("inkcut");
    expect(artMotif("凌波微步")).toBe("gale");
    expect(artMotif("飞镖")).toBe("venom");
    expect(artMotif("无名野拳")).toBe("plain");

    expect(detailTier(6, false)).toBe(1);
    expect(detailTier(11, false)).toBe(2);
    expect(detailTier(4, true)).toBe(3);

    expect(attackDirection(100, 10)).toBe("left");
    expect(attackDirection(-100, 10)).toBe("right");
    expect(attackDirection(5, 80)).toBe("top");
    expect(attackDirection(5, -80)).toBe("bottom");
  });

  it("动作轮廓区分直拳/长兵/暗器/虚招/重击", () => {
    const fist = motionProfile({ stance: "steady" }, "fist");
    const pole = motionProfile({ stance: "steady" }, "pole");
    const hidden = motionProfile({ stance: "steady" }, "hidden");
    const feint = motionProfile({ stance: "feint" }, "sword");
    const heavy = motionProfile({ stance: "heavy" }, "palm");

    expect(fist.windupAt).toBe(0.15);
    expect(pole.overshootPx).toBeLessThan(0);
    expect(hidden.windupAt).toBe(0.08);
    expect(feint.retract).toBe(true);
    expect(heavy.windupAt).toBe(0.32);
    expect(heavy.holdBonusMs).toBeGreaterThan(fist.holdBonusMs);
  });

  it("零伤害封顶 0.25 绝不演重创，切磋场封顶 0.8", () => {
    expect(intensityOf({ damage: 0, phase: "counter", ultimate: true })).toBeLessThanOrEqual(0.25);
    expect(intensityOf({ damage: 0, effect: "闪避" })).toBeLessThanOrEqual(0.25);
    expect(intensityOf({ damage: 60, ultimate: true, phase: "break" }, "spar")).toBeLessThanOrEqual(0.8);
    expect(intensityOf({ damage: 60, ultimate: true, phase: "break" }, "street")).toBeGreaterThan(0.8);
  });

  it("境界差仅依赖已结算的 collision 数据", () => {
    expect(realmCue({ damage: 30 })).toBe("even");
    expect(
      realmCue({
        damage: 2,
        effects: { absorbed: 12, collision: { impulse: 0.12, speed: 0.8, distance: 0.04, stopMs: 90, rebound: 0.35, result: "brace" } },
      }),
    ).toBe("dissipate");
    expect(
      realmCue({
        damage: 32,
        effects: { collision: { impulse: 0.96, speed: 2.1, distance: 0.6, stopMs: 210, rebound: 0.1, result: "stagger" } },
      }, 100),
    ).toBe("crush");
  });

  it("战势阈值动态读取 momentumMax，缺失时回落默认", () => {
    expect(chargeFull(undefined)).toBe(ULTIMATE_CHARGE_FULL);
    expect(chargeFull({ momentumMax: 5 })).toBe(5);
    expect(chargeFull({ momentumMax: -1 })).toBe(ULTIMATE_CHARGE_FULL);
    expect(chargeFull({ momentumMax: 2.5 })).toBe(ULTIMATE_CHARGE_FULL);
  });

  it("粒子预算封顶，普通攻击给绝技留出层级", () => {
    expect(particleBudget(20, true, false)).toBeLessThanOrEqual(48);
    expect(particleBudget(20, false, false)).toBeLessThan(particleBudget(10, true, false));
    expect(particleBudget(20, true, true)).toBe(8);
    expect(particleBudget(20, true, false, true)).toBe(8);
  });

  it("八种流派轮廓、纹理与消散各不相同", () => {
    const tones = ["sun", "ember", "tide", "wind", "ink", "shadow", "frost", "petal"] as const;
    const contours = new Set(tones.map((t) => toneProfile(t).contour));
    const textures = new Set(tones.map((t) => toneProfile(t).texture));
    expect(contours.size).toBe(8);
    expect(textures.size).toBe(8);
    expect(toneProfile("shadow").delayMs).toBe(120);
    expect(toneProfile("tide").texture).toBe("roll");
    expect(toneProfile("frost").contour).toBe("crystal");
  });

  it("quietBeat 仅对虚晃和自身招返回短镜时长", () => {
    expect(quietBeat({ actor: "沈青", target: "沈青", damage: 0, effect: "回气" })).toBe(360);
    expect(quietBeat({ actor: "沈青", target: "陆云", damage: 0, effect: "虚招" })).toBe(420);
    expect(quietBeat({ actor: "沈青", target: "陆云", damage: 12, effect: "受击" })).toBeNull();
    expect(quietBeat({ actor: "沈青", target: "陆云", damage: 0, effect: "闪避" })).toBeNull();
  });

  it("关闭数字时剥离数值但保留结果词", () => {
    expect(maskDamageText("破防 −22", false)).toBe("破防");
    expect(maskDamageText("招架 −4", false)).toBe("招架");
    expect(maskDamageText("闪身", false)).toBe("闪身");
    expect(maskDamageText("−12", false)).toBe("命中");
    expect(maskDamageText("破防 −22", true)).toBe("破防 −22");
  });

  it("ultimateIdentity 确定性且四人奥义在构图/阵纹/演武上互不雷同", () => {
    const a1 = ultimateIdentity({ actor: "沈青", title: "透岳穿云", tone: "sun", family: "palm", form: "透劲" });
    const a2 = ultimateIdentity({ actor: "沈青", title: "透岳穿云", tone: "sun", family: "palm", form: "透劲" });
    expect(a1).toEqual(a2);

    const b = ultimateIdentity({ actor: "陆云", title: "落樱斩月", tone: "petal", family: "sword", form: "追影" });
    const c = ultimateIdentity({ actor: "顾舟", title: "沧澜断空", tone: "tide", family: "blade", form: "回澜" });
    const d = ultimateIdentity({ actor: "墨影", title: "玄霜贯日", tone: "frost", family: "finger", form: "摧锋" });

    const combos = new Set([a1, b, c, d].map((x) => `${x.layout}|${x.emblem}|${x.choreo}`));
    expect(combos.size).toBe(4);
    expect(new Set([a1.choreo, b.choreo, c.choreo, d.choreo]).size).toBe(4);
    expect(new Set([a1.emblem, b.emblem, c.emblem, d.emblem]).size).toBe(4);
  });

  it("跨境界取消硬封顶：平时温和威压、绝招无视威压全额爆发且追影大幅锁闪", () => {
    expect(realmHit(40, "炼气", "金丹")).toBeGreaterThan(6);
    expect(realmHit(40, "炼气", "金丹")).toBeLessThan(40);
    expect(realmHit(40, "炼气", "金丹", { ultimate: true })).toBe(40);
    expect(realmHit(90, "炼气", "金丹", { ultimate: true })).toBe(90);
    expect(DODGE.ultimateGrazeScale).toBeGreaterThan(0.65);
    const normalDodge = dodgeChance({ attackerSpeed: 20, defenderSpeed: 20, footwork: true, pursuit: false });
    const pursuitDodge = dodgeChance({ attackerSpeed: 20, defenderSpeed: 20, footwork: true, pursuit: true });
    expect(pursuitDodge).toBeLessThan(normalDodge * 0.5);
  });
});
