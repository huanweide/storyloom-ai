/**
 * consequence-state.ts —— 不可逆后果层的唯一存档形状（v3.83.0）
 *
 * 只新增 extensions.consequences 一个可选键：越界累积 / 信念网络 / 地牢附属记录 /
 * 已排定来袭 / 看守账。老存档没有新字段 → 各自空账，不影响既有字段与回退。
 */
import { emptyBeliefState, normalizeBeliefState, buildBeliefBoard, type BeliefState } from "./belief-propagation";
import { emptyDungeonState, normalizeDungeonState, type DungeonState } from "./dungeon";
import { buildWorldAttitudeBoard, emptyTransgressionState, normalizeTransgressionState, type TransgressionState } from "./transgression";
import { emptyEncounterState, normalizeEncounterState, buildEncounterBoard, type EncounterState } from "./encounter";
import { emptyUpkeepState, normalizeUpkeepState, buildUpkeepBoard, type UpkeepState } from "./upkeep";

export interface ConsequenceState { transgression: TransgressionState; beliefs: BeliefState; dungeon: DungeonState; encounters: EncounterState; upkeep: UpkeepState; }
export function emptyConsequenceState(): ConsequenceState { return { transgression: emptyTransgressionState(), beliefs: emptyBeliefState(), dungeon: emptyDungeonState(), encounters: emptyEncounterState(), upkeep: emptyUpkeepState() }; }
export function normalizeConsequenceState(raw: unknown): ConsequenceState {
  if (!raw || typeof raw !== "object") return emptyConsequenceState();
  const o = raw as Record<string, unknown>;
  return { transgression: normalizeTransgressionState(o.transgression), beliefs: normalizeBeliefState(o.beliefs), dungeon: normalizeDungeonState(o.dungeon), encounters: normalizeEncounterState(o.encounters), upkeep: normalizeUpkeepState(o.upkeep) };
}
/** 主回合看板：世界态度 + 真实来袭排程/战果 + 看守缺供 + 在场者信息差。全空返回空串，不占提示词。 */
export function buildConsequenceBoard(raw: unknown, presentNames: string[]): string {
  if (!raw || typeof raw !== "object") return "";
  const c = normalizeConsequenceState(raw);
  return [buildWorldAttitudeBoard(c.transgression), buildEncounterBoard(c.encounters), buildUpkeepBoard(c.upkeep), buildBeliefBoard(c.beliefs, presentNames)].filter(Boolean).join("\n\n");
}
