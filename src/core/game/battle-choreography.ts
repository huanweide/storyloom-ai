import { readCollision } from "./battle-duel";
import type { BattleMove } from "./battle-types";
import { comboBeats, dodgeVector } from "./battle-motion";
import { ultimateBeatSheet, ULTIMATE_TIMING } from "./battle-ultimate";
import { impactOf, visualFor, type ArtVisual } from "./study-loadout";
import { quietBeat, type MotionProfile } from "./battle-fx";

// 与 art-impact.css 的刀光、弹道和爆点共用 44% 命中帧。
export const HIT_FRAME = 0.44;
export const ROUND_GAP_MS = 650;

export function responseOf(move: BattleMove) {
  const kind = impactOf(move);
  if (kind === "evade") return move.effects?.byFootwork ? "footwork" : "dodge";
  if (/擦中/.test(move.effect || "")) return "graze";
  if (kind === "guard" || move.phase === "protect") return "guard";
  if (move.phase === "break" || /破防/.test(move.effect || "")) return "break";
  // 零伤害的非格挡/非闪避招式绝不演成重创。
  if ((move.damage || 0) <= 0) return "hit";
  if (move.ultimate || move.stance === "heavy" || move.phase === "counter" || (move.damage || 0) >= 24) return "heavy";
  return "hit";
}

// 接招效果（闪身、格挡）和兵器弹道各自判定。旧档没有原招时按已知招名还原。
export function deliveryOf(move: BattleMove, visual: ArtVisual): ArtVisual {
  const recorded = move.effects?.delivery;
  if (recorded === "ranged" || recorded === "hidden") return recorded;
  if (visual !== "guard" && visual !== "light") return visual;
  return visualFor(move.move, "hit", move.effects?.fx, () => 0);
}

export function contactDuration(move: BattleMove) {
  const quiet = quietBeat(move);
  if (quiet !== null) return quiet;
  const response = responseOf(move);
  const delivery=move.effects?.delivery || visualFor(move.move,"hit",move.effects?.fx,()=>0);
  const remote=delivery==="ranged" || delivery==="hidden";
  if (move.ultimate) return remote ? 2100 : 2250;
  if (response === "break") return remote ? 1030 : 1160;
  if (move.phase === "recoil") return 620;
  if (move.phase === "combo") return remote ? 690 : 810;
  if (response === "heavy") return remote ? 850 : 990;
  if (response === "footwork") return 950;
  return remote ? 740 : 900;
}

type Point = { x: number; y: number };
// x、y 是头像中心。边界按整张人物牌计算，保留名牌和血条。
export type FighterBox = Point & {
  width: number; height: number;
  left: number; top: number; right: number; bottom: number;
};
type Pose = { at: number; attacker: Point; defender: Point };
const origin = { x: 0, y: 0 };
const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y });
const delta = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const scale = (a: Point, k: number) => ({ x: a.x * k, y: a.y * k });
const length = (a: Point) => Math.hypot(a.x, a.y);
const unit = (a: Point) => scale(a, 1 / Math.max(1, length(a)));
const clamp = (n: number, min: number, max: number) => Math.max(Math.min(0, min), Math.min(Math.max(0, max), n));

// 沿攻防方向量到矩形边缘。斜向交手也以先碰到的那条边为准。
function radius(ray: Point, width: number, height: number) {
  return Math.min(width / Math.max(0.001, Math.abs(ray.x)), height / Math.max(0.001, Math.abs(ray.y))) / 2;
}

export function planContact({
  from, to, ally, width, height, move, visual, duration = contactDuration(move), profile,
}: {
  from: FighterBox; to: FighterBox; ally?: FighterBox; width: number; height: number;
  move: BattleMove; visual: ArtVisual; duration?: number; profile?: MotionProfile;
}) {
  const response = responseOf(move);
  const dodge = response === "dodge" || response === "footwork";
  const graze = response === "graze";
  const guard = response === "guard";
  const solo = move.actor === move.target;
  const delivery = deliveryOf(move, visual);
  const ranged = delivery === "hidden" || delivery === "ranged";
  const melee = !solo && !ranged && move.phase !== "recoil";
  const hitAt = Math.round(duration * HIT_FRAME);
  const limit = (box: FighterBox, v: Point) => ({
    x: clamp(v.x, 5 - box.left, width - 5 - box.right),
    y: clamp(v.y, 5 - box.top, height - 5 - box.bottom),
  });

  // 挡刀者先切到来路。攻击终点、镜头、刀光都认拦截点。
  const intercept = ally && !solo ? limit(to, delta(scale(add(from, ally), 0.5), to)) : origin;
  const axis = unit(delta(add(to, intercept), from));
  const side = solo ? { x: 1, y: 0 } : { x: -axis.y, y: axis.x };
  let evade = origin;
  if (dodge || graze) {
    const horizontal = Math.abs(side.x) >= Math.abs(side.y);
    const size = horizontal ? width : height;
    const v = dodgeVector({
      dir: (horizontal ? side.x : side.y) >= 0 ? 1 : -1,
      stageWidth: size, posPct: 100 * (horizontal ? to.x : to.y) / Math.max(1, size),
      pieceHalf: (horizontal ? to.width : to.height) / 2, margin: 5,
    });
    const step = graze ? 13 : response === "footwork" ? 86 : 56;
    const offset = scale(side, v.flipped ? -step : step);
    const a = limit(to, offset), b = limit(to, scale(offset, -1));
    evade = length(a) >= length(b) ? a : b;
  }
  const brace = add(intercept, evade);
  const aim = add(to, dodge ? origin : brace);
  const path = delta(aim, from);
  const ray = unit(path);
  // 近战牌面贴合约 5px。精确瞄准头像，不受角色下方气血栏高度差影响。
  const space = Math.max(0, radius(ray, from.width + to.width, from.height + to.height) - 5);
  const travel = melee ? Math.max(0, length(path) - space) : ranged && !solo ? Math.min(14, length(path) * 0.1) : 0;
  const reach = limit(from, scale(ray, travel));
  const impact = melee && !dodge ? add(aim, scale(ray, -radius(ray, to.width, to.height) * 0.76)) : aim;
  const poses: Pose[] = [];
  const pose = (at: number, attacker: Point, defender: Point) => poses.push({ at, attacker, defender });
  pose(0, origin, origin);
  const windupAt = profile ? Math.round(hitAt * profile.windupAt) : Math.round(hitAt * 0.21);
  const windupPx = profile ? profile.windupPx : 8;
  pose(windupAt, travel ? limit(from, scale(ray, -windupPx)) : origin, origin);
  // 虚招（feint）：先探出约 60% 再收回，随后压入接触点。
  if (profile?.retract && travel > 12) {
    const feintOut = Math.round(hitAt * 0.56);
    const feintBack = Math.round(hitAt * 0.74);
    if (feintOut > windupAt && feintBack > feintOut && hitAt > feintBack) {
      pose(feintOut, limit(from, scale(ray, travel * 0.58)), origin);
      pose(feintBack, limit(from, scale(ray, travel * 0.16)), origin);
    }
  }
  pose(hitAt, reach, brace);

  // 连段只追加相对位移，双方沿同一条轨迹跟进。末拍停稳后才卸力、分开。
  const sheet = ultimateBeatSheet(ULTIMATE_TIMING);
  const blows = comboBeats({
    kind: response === "break" ? "break" : response === "heavy" ? "heavy" : "hit",
    dir: 1, damage: move.damage, beats: dodge || guard || graze ? 1 : move.ultimate ? sheet.comboAt.length : undefined,
  });
  const beatTimes = blows.map((_, i) => hitAt + sheet.comboAt[i]);
  const holdBase = dodge ? 120 : move.ultimate ? 270 : response === "break" ? 195 : response === "heavy" ? 175 : 140;
  const holdMs = holdBase + (profile ? profile.holdBonusMs : 0);
  const release = beatTimes[beatTimes.length - 1] + holdMs;
  const collision = readCollision(move.effects?.collision);
  const legacy = guard ? 7 : graze ? 10 : Math.min(38, Math.abs(blows[0].dx) * 0.76);
  const distance = dodge ? 0 : collision ? collision.distance * to.width * 1.5 : legacy;
  const push = limit(to, add(brace, scale(ray, distance)));
  const recoil = delta(push, brace);
  const follow = (v: Point) => melee ? limit(from, add(reach, v)) : reach;
  let offset = origin;
  for (let i = 1; i < blows.length; i++) {
    pose(beatTimes[i - 1] + ULTIMATE_TIMING.stepMs * 0.46, follow(offset), add(brace, offset));
    offset = scale(recoil, (0.46 * i) / (blows.length - 1));
    pose(beatTimes[i], follow(offset), add(brace, offset));
  }
  pose(release, follow(offset), add(brace, offset));
  if (!dodge) {
    const stopMs = collision?.stopMs || 165;
    // 压缩到当前镜头的剩余时间，预留完整收势。回弹沿接触法线反向作用。
    const slideMs = Math.min(stopMs, (duration - release) * 0.32);
    const bounce = collision ? scale(ray, -collision.rebound * from.width * 0.14) : origin;
    // 长兵前刺后有明显回抽（overshootPx < 0）；刀/拳按正值略微压入。
    const weaponPull = profile && melee ? scale(ray, profile.overshootPx) : origin;
    const taken = add(add(scale(recoil, guard ? 0.3 : 0.85), bounce), weaponPull);
    pose(release + slideMs, follow(taken), push);
  }
  pose(duration, origin, origin);
  return { poses, hitAt, beatTimes, release, impact, response, collision, bound: length(recoil) + 0.5 < distance };
}

// 普通帧按时间推进。长距离跨屏动作仍需至少 17 个采样点，卡顿不能跳过触碰与回弹。
export function advancePose(poses: Pose[], elapsed: number, frameMs: number) {
  const index = poses.findIndex((p) => p.at > elapsed);
  if (index <= 0) return elapsed;
  const a = poses[index - 1], b = poses[index];
  const distance = Math.max(length(delta(b.attacker, a.attacker)), length(delta(b.defender, a.defender)));
  const duration=b.at-a.at;
  const interval=distance<24 ? duration : duration * Math.max(1/17, 16/distance);
  const next=elapsed+Math.max(0,Math.min(frameMs,1000/30,interval));
  return next+1e-7>=b.at ? b.at : next;
}
