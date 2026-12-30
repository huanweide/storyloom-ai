/**
 * 城镇传音 · 公共响应白名单投影（I · 整合层可独立验收部分）
 *
 * 对应 I 单第 2、3 节与第 6 节：
 *   ① 底层一份真人，认知按观察者分别绑定公开代号；未识破时对话对象是蒙面人，
 *      非真名。真实映射、密谋、目击证人与他人私信只留服务端。
 *   ② 公共响应以白名单构造：只返回 token / label / known / publicRole，
 *      绝不泄漏 realId、realLabel、头像文件、隐藏组织键或真凶。
 *   ③ 禁止按真实姓名请求未识破的蒙面人卡片；过期 / 不属于该观察者的 token 重验失败。
 *   ④ 事件按 who / knownBy 过滤；公开一行混入真凶或隐藏组织词时不外泄（泄露复现）。
 *   ⑤ 失败的传音不进入玩家可见列表；已 sent / delivered 的原文不因后来死亡被抹除。
 *
 * 纯规则模块：不写库、不请求模型、不碰共享入口、不改任何 A–H 模块。
 */
import type { Signal } from "./signal";

/** 单个观察者对某位真人的认知（服务端内部事实，绝不整体返回） */
export type PersonaView = {
  token: string;
  label: string;
  known: boolean;
  publicRole?: string;
};

export type IdentityFact = {
  /** 底层真人唯一标识，仅服务端持有 */
  realId: string;
  /** 识破后可用的公开真名（仅服务端，未识破观察者不可见） */
  realLabel: string;
  /** 每个观察者此刻认知中的公开代号（不透明 token） */
  seenAs: Readonly<Record<string, PersonaView>>;
  /** 已识破该真身的观察者（按不透明 ID 比较） */
  revealedTo: readonly string[];
};

export type IdentityLedger = readonly IdentityFact[];

/** 允许返回玩家的公共人物视图（白名单四字段） */
export type PublicFace = {
  token: string;
  label: string;
  known: boolean;
  publicRole?: string;
};

function clean(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function toPublic(v: PersonaView): PublicFace {
  const role = clean(v.publicRole);
  return {
    token: clean(v.token),
    label: clean(v.label) || "陌生人",
    known: v.known === true,
    ...(role ? { publicRole: role } : {}),
  };
}

const STRANGER: PublicFace = { token: "", label: "陌生人", known: false };

/**
 * 某观察者对某位真人能看到的公开身份。
 * 未识破 → 只给其认知中的代号（缺省「陌生人」）；已识破 → 才给真名。
 * 任何情况下都不返回 realId。
 */
export function faceFor(ledger: IdentityLedger, observer: string, realId: string): PublicFace {
  const obs = clean(observer);
  const rid = clean(realId);
  if (!obs || !rid) return { ...STRANGER };
  const fact = (ledger || []).find((f) => f && clean(f.realId) === rid);
  if (!fact) return { ...STRANGER };
  if (fact.revealedTo.includes(obs)) {
    return { token: fact.seenAs[obs]?.token || "", label: clean(fact.realLabel) || "陌生人", known: true };
  }
  const view = fact.seenAs[obs];
  return view ? toPublic(view) : { ...STRANGER };
}

/**
 * 以「公开 token」请求卡片：只在当前观察者的可见代号中查找，且 token 必须有效。
 * 绝不接受真实姓名作为查询键——按真名查未识破的蒙面人一律返回 null。
 */
export function resolveCardByToken(
  ledger: IdentityLedger,
  observer: string,
  token: string,
): { ok: true; face: PublicFace; realId: string } | { ok: false; reason: string } {
  const obs = clean(observer);
  const q = clean(token);
  if (!obs || !q) return { ok: false, reason: "缺少观察者或代号" };
  for (const fact of ledger || []) {
    if (!fact) continue;
    const rid = clean(fact.realId);
    if (!rid) continue;
    const view = fact.seenAs[obs];
    if (view && clean(view.token) === q) {
      return { ok: true, face: toPublic(view), realId: rid };
    }
    // 已识破者可以用真名对应到本人，但未识破者不可
    if (fact.revealedTo.includes(obs) && clean(fact.realLabel) === q) {
      return { ok: true, face: faceFor(ledger, obs, rid), realId: rid };
    }
  }
  return { ok: false, reason: "代号无效或已过期" };
}

/** 事件投影的最小输入（与 world-memory / world-events 的公共字段兼容） */
export type ProjectableEvent = {
  id: string;
  text: string;
  source: string;
  tick: number;
  who: readonly string[];
  knownBy: readonly string[];
};

export type PublicEvent = { id: string; text: string; source: string; tick: number };

/** 公开哨兵："众人" 表示公开知晓 */
export const PUBLIC_KNOWN_SENTINEL = "众人";

/**
 * 按观察者投影世界事件，并拦截「公开行混入真凶 / 隐藏势力」的泄露。
 *
 * 判据（I 单第 3 节）：world-memory 部分读取看 who 或 knownBy，
 * 若一行公开文字里混进了真正凶手的名字，就会把机密泄露给本不该知道的人。
 * 因此：① 先按 who/knownBy/众人 判可见；② 可见行若命中 secrets 中任一词，
 * 整条不外泄（保守，不把机密剪成半句仍可能暴露）。
 */
export function projectEvents(
  events: readonly ProjectableEvent[],
  viewer: string,
  secrets: readonly string[] = [],
): PublicEvent[] {
  const v = clean(viewer);
  if (!v) return [];
  const banned = (secrets || []).map(clean).filter(Boolean);
  const out: PublicEvent[] = [];
  for (const e of events || []) {
    if (!e || typeof e !== "object") continue;
    const known = (e.knownBy || []).includes(v)
      || (e.who || []).includes(v)
      || (e.knownBy || []).includes(PUBLIC_KNOWN_SENTINEL);
    if (!known) continue;
    const text = clean(e.text);
    if (!text) continue;
    if (banned.some((s) => text.includes(s))) continue; // 泄露复现：拦截
    out.push({ id: clean(e.id), text, source: clean(e.source), tick: Number.isFinite(e.tick) ? e.tick : 0 });
  }
  return out;
}

/** 玩家可见的传音：过滤 failed（失败内容不得出现在玩家列表），终态时间保留 */
export function projectSignalsForPlayer(signals: readonly Signal[]): Signal[] {
  return (signals || [])
    .filter((s) => Boolean(s) && (s.state === "sent" || s.state === "delivered"))
    .map((s) => ({ ...s }));
}

/** 某观察者可见的所有公共人物卡（白名单投影，按 token 稳定排序） */
export function projectRoster(ledger: IdentityLedger, observer: string, realIds: readonly string[]): PublicFace[] {
  const faces = (realIds || [])
    .map((rid) => faceFor(ledger, observer, rid))
    .filter((f) => f.label !== "陌生人" || f.token)
    .sort((a, b) => (a.token < b.token ? -1 : a.token > b.token ? 1 : 0));
  const seen = new Set<string>();
  return faces.filter((f) => {
    const key = f.token || f.label;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
