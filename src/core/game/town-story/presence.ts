/**
 * 城镇传音 · 现场人物与问号、叹号（E）
 *
 * 判据（来自分工单 E）：
 *   ① people 是上游确认此地可见的真人，token 只是本次临时公开标识，绝非真名或库键；
 *      永远用白名单重建输出，绝不展开整张隐藏角色卡。
 *   ② 匿名人物 label 只准采用上游授权的公开外观或兜底「陌生人」；
 *      公开身份（乞丐、乐师、蒙面客等）可显示，私人身份/真实动机/未确认凶手不可显示。
 *   ③ 同一人同时只出现一次；先处理高优先群体、平手按 token；
 *      实际可见且仍有至少两名成员时占用成员、右栏移除；散场或只剩一人回普通列表。
 *   ④ 纯声音可出现「有人呼救」「传来打斗声」，成员为空，不泄露人数/姓名、不可隔墙开卡；
 *      看不见听不见不标。轻声交谈或争执用「?」，听见呼救或看见即时冲突才用「!」。
 *   ⑤ cue 是观察到的现象而非后台真实危害，不把未识别的杀意标成「刺杀花魁」。
 */
export type FaceView = {
  token: string;
  label: string;
  known: boolean;
  publicRole?: string;
};

export type GroupView = {
  token: string;
  members: string[];
  cue: "murmur" | "argument" | "cry" | "clash" | "quiet";
  audible: boolean;
  visible: boolean;
  priority: number;
};

export type Presence = {
  roster: FaceView[];
  groups: { token: string; mark: "?" | "!"; label: string; members: FaceView[] }[];
};

/** 允许公开的常规身份外观白名单（不含真实身份、动机、凶手、组织与真实姓名） */
const PUBLIC_ROLES: ReadonlySet<string> = new Set([
  "陌生人", "乞丐", "乐师", "蒙面客", "蒙面人", "掌柜", "店家", "小二", "伙计", "丫鬟",
  "婢女", "琴童", "书生", "商贩", "路人", "客人", "护卫", "家丁", "车夫", "船夫",
  "说书人", "卖花女", "艺人", "舞女", "医者", "道人", "僧人", "门房", "杂役",
  "铁匠", "裁缝", "画师", "屠夫", "捕快", "差役", "尼姑",
]);

const SOUND_LABEL: Readonly<Record<GroupView["cue"], string>> = {
  murmur: "传来低语声",
  argument: "传来争执声",
  cry: "有人呼救",
  clash: "传来打斗声",
  quiet: "",
};

const VISIBLE_SUFFIX: Readonly<Record<GroupView["cue"], string>> = {
  murmur: "正低声交谈",
  argument: "正争执",
  cry: "正呼救",
  clash: "起了冲突",
  quiet: "待在一处",
};

function clean(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** 严格白名单重建：只输出 token/label/known/公开 publicRole 四个字段 */
function rebuildFace(v: FaceView): FaceView {
  const token = clean(v.token);
  const known = v.known === true;
  const role = clean(v.publicRole);
  const safeRole = PUBLIC_ROLES.has(role) ? role : undefined;
  const rawLabel = clean(v.label);
  // 匿名者只准采用白名单里的公开外观，否则兜底「陌生人」
  const label = known
    ? (rawLabel || "陌生人")
    : (PUBLIC_ROLES.has(rawLabel) ? rawLabel : "陌生人");
  return {
    token,
    label,
    known,
    ...(safeRole ? { publicRole: safeRole } : {}),
  };
}

function groupLabel(g: GroupView, members: readonly FaceView[]): string {
  if (!g.visible) return SOUND_LABEL[g.cue]; // 纯声音固定文案，不泄露人数姓名
  if (!g.audible) {
    // 看得见但听不清：只能用中性现象描述，不推断争执/呼救
    const known = members.find((m) => m.known);
    return known ? `${known.label}与旁人聚在一处` : "几个人聚在一处";
  }
  const known = members.find((m) => m.known);
  const subject = known ? `${known.label}与旁人` : "几个人";
  return `${subject}${VISIBLE_SUFFIX[g.cue]}`;
}

function groupMark(g: GroupView): "?" | "!" {
  return g.cue === "cry" || g.cue === "clash" ? "!" : "?";
}

/**
 * 由上游确认的可见真人与群体投影出玩家能感知的现场。
 * 输入只读；输出全部由白名单重建，不携带任何隐藏角色卡字段。
 */
export function projectPresence(
  people: readonly FaceView[],
  groups: readonly GroupView[],
): Presence {
  // 白名单重建 + 按 token 去重（同一人只出现一次）
  const faces = new Map<string, FaceView>();
  for (const p of people || []) {
    if (!p || typeof p !== "object") continue;
    const safe = rebuildFace(p);
    if (safe.token && !faces.has(safe.token)) faces.set(safe.token, safe);
  }

  const occupied = new Set<string>();
  const outGroups: Presence["groups"] = [];
  const ordered = [...(groups || [])]
    .filter((g) => g && typeof g === "object" && clean(g.token))
    .sort((a, b) => (b.priority - a.priority) || (a.token < b.token ? -1 : a.token > b.token ? 1 : 0));

  for (const g of ordered) {
    // 看不见也听不见 → 不标
    if (!g.visible && !g.audible) continue;
    const mark = groupMark(g);

    if (!g.visible) {
      // 纯声音：成员为空，不泄露人数姓名，不占用右栏人物
      const label = SOUND_LABEL[g.cue];
      if (!label) continue;
      outGroups.push({ token: clean(g.token), mark, label, members: [] });
      continue;
    }

    // 可见群体：只认上游确认的真人，按 token 去重并剔除已被更高优先群体占用的成员
    const seen = new Set<string>();
    const members: FaceView[] = [];
    for (const t of g.members || []) {
      const key = clean(t);
      if (!key || seen.has(key) || occupied.has(key)) continue;
      const face = faces.get(key);
      if (!face) continue;
      seen.add(key);
      members.push(face);
    }
    if (members.length < 2) continue; // 散场或只剩一人回普通列表

    for (const m of members) occupied.add(m.token);
    outGroups.push({
      token: clean(g.token),
      mark,
      label: groupLabel(g, members),
      members,
    });
  }

  const roster = [...faces.values()].filter((f) => !occupied.has(f.token));
  return { roster, groups: outGroups };
}
