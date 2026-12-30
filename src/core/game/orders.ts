import { parseRealm } from "./combat";
import type { GameItem } from "./types";
import type { MyFaction } from "./world-factions";
import { releaseCraft, setCraftWorn, syncCraftEquipment, wearAfterBout } from "./workshop-gear";
import { patchPower } from "./power-panel";

type Cards = Record<string, any>;

export type OrderRole = "leader" | "guard" | "artisan" | "steward" | "field" | "recruit";
export type OrderKitKind = "token" | "weapon" | "tool" | "other";

export type OrderPerson = {
  consent?: boolean;
  age?: number;
  gender?: string;
  preference?: string;
  spouse?: string;
  name: string;
  realm: string;
  skill: string;
  motive: string;
  role?: OrderRole;
};

export type OrderKitSpec = {
  name: string;
  slot: "held" | "accessory";
  kind?: OrderKitKind;
  materials?: Record<string, number>;
  labor?: number;
  work?: number;
};

export type OrderRecruitPolicy = {
  minRealm?: string;
  requiredSkill?: string;
  maxMembers?: number;
  openRecruit?: boolean;
  note?: string;
};

export type OrderTreasury = {
  silver: number;
  materials: Record<string, number>;
  source: string;
};

export type OrderSiteKind = "main" | "branch" | "outpost" | "secret";
export type OrderSiteStatus = "planned" | "building" | "active" | "abandoned";

export type OrderSitePlan = {
  name: string;
  kind?: OrderSiteKind;
  purpose?: string;
  costSilver?: number;
  costMaterials?: Record<string, number>;
  buildRounds?: number;
};

export type OrderSite = {
  id: string;
  name: string;
  kind: OrderSiteKind;
  purpose: string;
  status: OrderSiteStatus;
  startedRound: number;
  buildRounds: number;
  readyRound: number;
  completedRound?: number;
  costSilver: number;
  costMaterials: Record<string, number>;
  /** 完工后待下一回合执行角色卡统一迁入与认知 */
  pendingRally?: boolean;
  rallyDoneRound?: number;
  /** 留下把守本据点的门人名单 */
  guards: string[];
  /** 已认知到该据点位置的角色卡（NPC / 门内人） */
  knownBy: string[];
  /** 真正听说或亲眼发现该据点的外部人物/玩家名单（冰山隔离） */
  discoveredBy: string[];
};

export type OrderMeeting = {
  id: string;
  round: number;
  siteId: string;
  siteName: string;
  attendees: string[];
  guardsKept: string[];
  topic: string;
  decision: string;
  outcome: string;
};

export type OrderLedgerEntry = {
  id: string;
  round: number;
  kind:
    | "init"
    | "deposit"
    | "craft_complete"
    | "wage"
    | "issue_voucher"
    | "claim"
    | "revoke_voucher"
    | "lost"
    | "transferred"
    | "expense"
    | "loot"
    | "shortage"
    | "promotion"
    | "recruit"
    | "reject"
    | "build_site"
    | "site_ready"
    | "site_rally"
    | "meeting"
    | "discover_site";
  actor: string;
  itemId?: string;
  silverDelta: number;
  materialDeltas: Record<string, number>;
  note: string;
  requestId?: string;
};

export type OrderShortage = {
  round: number;
  member: string;
  itemName: string;
  slot: "held" | "accessory";
  silverDeficit: number;
  materials: Array<{ name: string; have: number; need: number; deficit: number }>;
  reason: string;
};

export type OrderVoucher = {
  id: string;
  orderId: string;
  craftId: string;
  itemName: string;
  slot: "held" | "accessory";
  kind: OrderKitKind;
  issuedTo: string;
  issuedBy: string;
  issuedRound: number;
  claimedBy?: string;
  claimedRound?: number;
  status: "issued" | "claimed" | "lost" | "revoked" | "transferred";
  actualOwner?: string;
  note?: string;
};

export type OrderApplication = {
  name: string;
  round: number;
  decision: "accepted" | "rejected" | "deferred";
  reason: string;
  source: "candidate" | "player" | "recruit";
  rank?: string;
};

export type ExpeditionOutcome = "victory" | "partial" | "retreat" | "defeat";

export type OrderExpedition = {
  id: string;
  mission: string;
  destination: string;
  team: string[];
  leader: string;
  startedRound: number;
  arriveRound: number;
  returnRound: number;
  stage: "outbound" | "engaged" | "returning" | "done";
  risk: number;
  supplyCost: number;
  outcome?: ExpeditionOutcome;
  summary?: string;
  casualties: string[];
  injured: string[];
  lootSilver: number;
  lootMaterials: Record<string, number>;
  meritAwarded: number;
  manualRecall?: boolean;
};

export type OrderPlan = {
  name: string;
  /** 允许先有势力卡而暂无已建据点 */
  base?: string;
  creed: string;
  ambition: string;
  style?: string;
  ranks: string[];
  rankThresholds?: number[];
  mission: string;
  destination: string;
  risk?: number;
  kit: OrderKitSpec[];
  recruitPolicy?: OrderRecruitPolicy;
  treasury?: OrderTreasury;
  plannedSite?: OrderSitePlan;
  sites?: OrderSite[];
  basePublic?: boolean;
  members: OrderPerson[];
  candidate: OrderPerson;
  candidates?: OrderPerson[];
};

export type OrderRumorTier = "major" | "medium" | "minor" | "unknown";

export function rumorScaleOf(count: number): { tier: Exclude<OrderRumorTier, "unknown">; label: string } {
  if (count >= 15) return { tier: "major", label: "传闻甚众" };
  if (count >= 10) return { tier: "major", label: "十余人上下" };
  if (count >= 4) return { tier: "medium", label: "约莫数人" };
  return { tier: "minor", label: "寥寥数人" };
}

export type Order = Omit<OrderPlan, "base"> & {
  society?: import("./sect-state").Society;
  id: string;
  /** 兼容旧版镜像字段：仅有已建成主据点时才有值 */
  base: string;
  last: number;
  phase: "筹备" | "在外" | "交锋" | "归驻";
  log: string[];
  /** 兼容旧版镜像字段：始终与 treasury.silver 同步 */
  silver: number;
  /** 兼容旧版镜像字段：始终与 treasury.materials 总件数同步 */
  stock: number;
  issued: string[];
  team: string[];
  joined: boolean;
  treasury: OrderTreasury;
  recruitPolicy: OrderRecruitPolicy;
  rankThresholds: number[];
  candidates: OrderPerson[];
  applications: OrderApplication[];
  rejectedNames: string[];
  ledger: OrderLedgerEntry[];
  shortages: OrderShortage[];
  vouchers: OrderVoucher[];
  sites: OrderSite[];
  meetings: OrderMeeting[];
  lastMeetingRound: number;
  meetingEveryRounds: number;
  /** 已经打听过本门规模传闻的角色名单（未在名单内一律显示「未详」） */
  rumorHeardBy: string[];
  /** 玩家已从传闻中听说过其姓名+职位的真人名单 */
  rumoredMembers: Record<string, string[]>;
  expedition?: OrderExpedition;
  history: OrderExpedition[];
  processedRequests: string[];
  serial: number;
  craftSeq: Record<string, number>;
};

type State = { sheets: Cards; items: GameItem[]; orders: Order[]; myFactions?: MyFaction[] };

const DEFAULT_THRESHOLDS = [0, 3, 7, 13, 22, 34, 48, 66, 88];
const VALID_ROLES = new Set<OrderRole>(["leader", "guard", "artisan", "steward", "field", "recruit"]);
const VALID_KIT_KINDS = new Set<OrderKitKind>(["token", "weapon", "tool", "other"]);

const line = (x: unknown, max = 80): x is string =>
  typeof x === "string" && x.trim() === x && x.length > 0 && x.length <= max && !/[<>\n\r]/.test(x);

const isNonNegInt = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

const personValid = (p: any): p is OrderPerson =>
  !!p &&
  [p.name, p.realm, p.skill, p.motive].every((v) => line(v)) &&
  p.name.length <= 16 &&
  !(p.name in Object.prototype) &&
  (p.role === undefined || VALID_ROLES.has(p.role));

function guessKitKind(name: string, slot: "held" | "accessory"): OrderKitKind {
  if (/令|牌|印|徽|腰牌|信物|符/.test(name)) return "token";
  if (/刀|剑|枪|斧|棍|弓|刃|戟|矛|匕|锤|鞭/.test(name)) return "weapon";
  if (/锯|刨|凿|锤|秤|炉|针|尺|铲|笔|鼎/.test(name)) return "tool";
  return slot === "accessory" ? "token" : "other";
}

function normalizeMaterials(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!line(k, 24) || !isNonNegInt(v) || v <= 0) continue;
    out[k] = v;
  }
  return out;
}

function sumMaterials(m: Record<string, number>): number {
  let total = 0;
  for (const v of Object.values(m)) total += Math.max(0, Math.trunc(Number(v) || 0));
  return total;
}

export function syncMirrors(o: Order): void {
  o.silver = Math.max(0, Math.trunc(o.treasury.silver));
  o.treasury.silver = o.silver;
  o.stock = sumMaterials(o.treasury.materials);
}

function normalizeKitSpec(k: OrderKitSpec): OrderKitSpec {
  const materials = k.materials && Object.keys(k.materials).length ? normalizeMaterials(k.materials) : { "通用工料": 1 };
  const labor = isNonNegInt(k.labor) ? k.labor : 2;
  const work = isNonNegInt(k.work) && k.work > 0 ? k.work : 1;
  const kind = k.kind && VALID_KIT_KINDS.has(k.kind) ? k.kind : guessKitKind(k.name, k.slot);
  return { name: k.name, slot: k.slot, kind, materials, labor, work };
}

function validKit(k: any): k is OrderKitSpec {
  if (!k || !line(k.name) || !["accessory", "held"].includes(k.slot)) return false;
  if (k.kind !== undefined && !VALID_KIT_KINDS.has(k.kind)) return false;
  if (k.labor !== undefined && !isNonNegInt(k.labor)) return false;
  if (k.work !== undefined && (!isNonNegInt(k.work) || k.work <= 0)) return false;
  if (k.materials !== undefined) {
    if (!k.materials || typeof k.materials !== "object" || Array.isArray(k.materials)) return false;
    for (const [mk, mv] of Object.entries(k.materials)) {
      if (!line(mk, 24) || !isNonNegInt(mv)) return false;
    }
  }
  return true;
}

function validPlanCore(p: any, allowCandidateOverlap = false): p is OrderPlan {
  if (!p || ![p.name, p.creed, p.ambition, p.mission, p.destination].every((v) => line(v))) return false;
  if (p.base !== undefined && p.base !== "" && !line(p.base)) return false;
  if (p.name.length < 2 || p.name.length > 24) return false;
  if (p.style !== undefined && !line(p.style, 80)) return false;
  if (!Array.isArray(p.ranks) || p.ranks.length < 3 || p.ranks.length > 9) return false;
  if (!p.ranks.every((r: unknown) => line(r)) || new Set(p.ranks).size !== p.ranks.length) return false;
  if (!Array.isArray(p.members) || p.members.length < (allowCandidateOverlap ? 1 : 7) || p.members.length > 24) return false;
  if (!p.members.every(personValid) || !personValid(p.candidate)) return false;
  const extra = Array.isArray(p.candidates) ? p.candidates : [];
  if (!extra.every(personValid)) return false;
  const memberNames = new Set(p.members.map((m: OrderPerson) => m.name));
  if (memberNames.size !== p.members.length) return false;
  if (allowCandidateOverlap) {
    if (extra.some((c: OrderPerson) => memberNames.has(c.name))) return false;
  } else {
    const pool = [...p.members, p.candidate, ...extra];
    if (new Set(pool.map((m) => m.name)).size !== pool.length) return false;
  }
  if (!Array.isArray(p.kit) || p.kit.length > 2 || !p.kit.every(validKit)) return false;
  if (new Set(p.kit.map((k: OrderKitSpec) => k.slot)).size !== p.kit.length) return false;
  if (p.treasury !== undefined) {
    if (!p.treasury || !isNonNegInt(p.treasury.silver) || !line(p.treasury.source, 80)) return false;
    if (p.treasury.materials !== undefined && (typeof p.treasury.materials !== "object" || Array.isArray(p.treasury.materials))) return false;
  }
  return true;
}

function checkDiversity(p: OrderPlan): string | null {
  const motives = new Set(p.members.map((m) => m.motive));
  const skills = new Set(p.members.map((m) => m.skill));
  if (motives.size < 2 && skills.size < 2) {
    return "成员过于雷同，缺少各自本事与动机差异";
  }
  return null;
}

function normalizeThresholds(raw: unknown, rankCount: number): number[] {
  if (Array.isArray(raw) && raw.length === rankCount && raw.every(isNonNegInt)) {
    const out = [...raw];
    out[0] = 0;
    for (let i = 1; i < out.length; i++) {
      if (out[i] <= out[i - 1]) out[i] = out[i - 1] + 2;
    }
    return out;
  }
  return Array.from({ length: rankCount }, (_, i) => DEFAULT_THRESHOLDS[i] ?? i * 10);
}

function normalizeOrder(o: any): Order {
  const kit = (o.kit as OrderKitSpec[]).map(normalizeKitSpec);
  const treasury: OrderTreasury =
    o.treasury && typeof o.treasury === "object"
      ? {
          silver: isNonNegInt(o.treasury.silver) ? o.treasury.silver : Math.max(0, Math.trunc(Number(o.silver) || 0)),
          materials: normalizeMaterials(o.treasury.materials),
          source: line(o.treasury.source, 80) ? o.treasury.source : "建派自筹",
        }
      : {
          silver: Math.max(0, Math.trunc(Number(o.silver) || 0)),
          materials: isNonNegInt(o.stock) && o.stock > 0 ? { "通用工料": o.stock } : {},
          source: "旧档兼容",
        };
  const candidates: OrderPerson[] = Array.isArray(o.candidates)
    ? o.candidates.filter(personValid)
    : o.joined
      ? []
      : [o.candidate];
  const policyRaw = o.recruitPolicy && typeof o.recruitPolicy === "object" ? o.recruitPolicy : {};
  const recruitPolicy: OrderRecruitPolicy = {
    ...(line(policyRaw.minRealm, 24) ? { minRealm: policyRaw.minRealm } : {}),
    ...(line(policyRaw.requiredSkill, 40) ? { requiredSkill: policyRaw.requiredSkill } : {}),
    maxMembers: isNonNegInt(policyRaw.maxMembers) && policyRaw.maxMembers >= 7 ? Math.min(32, policyRaw.maxMembers) : 24,
    openRecruit: typeof policyRaw.openRecruit === "boolean" ? policyRaw.openRecruit : true,
    ...(line(policyRaw.note, 80) ? { note: policyRaw.note } : {}),
  };
  const rawSites: OrderSite[] = Array.isArray(o.sites)
    ? o.sites
        .filter((s: any) => s && line(s.id, 60) && line(s.name, 40) && ["main", "branch", "outpost", "secret"].includes(s.kind) && ["planned", "building", "active", "abandoned"].includes(s.status))
        .map((s: any) => ({
          ...s,
          purpose: line(s.purpose, 80) ? s.purpose : "堂口驻地",
          startedRound: isNonNegInt(s.startedRound) ? s.startedRound : 0,
          buildRounds: isNonNegInt(s.buildRounds) && s.buildRounds > 0 ? s.buildRounds : 2,
          readyRound: isNonNegInt(s.readyRound) ? s.readyRound : 0,
          costSilver: isNonNegInt(s.costSilver) ? s.costSilver : 0,
          costMaterials: normalizeMaterials(s.costMaterials),
          guards: Array.isArray(s.guards) ? s.guards.filter((x: unknown) => typeof x === "string") : [],
          knownBy: Array.isArray(s.knownBy) ? s.knownBy.filter((x: unknown) => typeof x === "string") : [],
          discoveredBy: Array.isArray(s.discoveredBy) ? s.discoveredBy.filter((x: unknown) => typeof x === "string") : [],
        }))
    : line(o.base)
      ? [
          {
            id: `${o.id}-S1`,
            name: o.base,
            kind: "main" as OrderSiteKind,
            purpose: "总舵驻地",
            status: "active" as OrderSiteStatus,
            startedRound: isNonNegInt(o.last) ? o.last : 0,
            buildRounds: 0,
            readyRound: isNonNegInt(o.last) ? o.last : 0,
            completedRound: isNonNegInt(o.last) ? o.last : 0,
            costSilver: 0,
            costMaterials: {},
            pendingRally: false,
            guards: [],
            knownBy: Array.isArray(o.members) ? o.members.map((m: any) => m.name).filter((n: unknown) => typeof n === "string") : [],
            discoveredBy: o.basePublic === true ? ["*"] : [],
          },
        ]
      : [];
  const mainActive = rawSites.find((s) => s.status === "active" && s.kind === "main") || rawSites.find((s) => s.status === "active");
  const order: Order = {
    ...o,
    base: mainActive?.name || "",
    sites: rawSites,
    meetings: Array.isArray(o.meetings) ? o.meetings.slice(-40) : [],
    lastMeetingRound: isNonNegInt(o.lastMeetingRound) ? o.lastMeetingRound : isNonNegInt(o.last) ? o.last : 0,
    meetingEveryRounds: isNonNegInt(o.meetingEveryRounds) && o.meetingEveryRounds > 0 ? o.meetingEveryRounds : 3,
    rumorHeardBy: Array.isArray(o.rumorHeardBy) ? o.rumorHeardBy.filter((x: unknown) => typeof x === "string") : [],
    rumoredMembers: o.rumoredMembers && typeof o.rumoredMembers === "object" && !Array.isArray(o.rumoredMembers) ? { ...o.rumoredMembers } : {},
    kit,
    treasury,
    recruitPolicy,
    rankThresholds: normalizeThresholds(o.rankThresholds, o.ranks.length),
    candidates,
    applications: Array.isArray(o.applications) ? o.applications.slice(-60) : [],
    rejectedNames: Array.isArray(o.rejectedNames) ? o.rejectedNames.filter((n: unknown) => typeof n === "string").slice(-60) : [],
    ledger: Array.isArray(o.ledger) ? o.ledger.slice(-240) : [],
    shortages: Array.isArray(o.shortages) ? o.shortages.slice(-80) : [],
    vouchers: Array.isArray(o.vouchers) ? o.vouchers.slice(-160) : [],
    history: Array.isArray(o.history) ? o.history.slice(-40) : [],
    processedRequests: Array.isArray(o.processedRequests) ? o.processedRequests.filter((x: unknown) => typeof x === "string").slice(-160) : [],
    serial: isNonNegInt(o.serial) ? o.serial : 0,
    craftSeq: o.craftSeq && typeof o.craftSeq === "object" && !Array.isArray(o.craftSeq) ? { ...o.craftSeq } : {},
    phase: ["筹备", "在外", "交锋", "归驻"].includes(o.phase) ? o.phase : "筹备",
    log: Array.isArray(o.log) ? o.log.filter((v: unknown) => typeof v === "string").slice(-40) : [],
    team: Array.isArray(o.team) ? o.team.filter((v: unknown) => typeof v === "string") : [],
    issued: Array.isArray(o.issued) ? o.issued.filter((v: unknown) => typeof v === "string") : [],
    joined: Boolean(o.joined),
    risk: isNonNegInt(o.risk) && o.risk > 0 ? Math.min(10, o.risk) : 3,
  };
  if (o.expedition && typeof o.expedition === "object" && line(o.expedition.id, 60)) {
    order.expedition = {
      ...o.expedition,
      casualties: Array.isArray(o.expedition.casualties) ? o.expedition.casualties : [],
      injured: Array.isArray(o.expedition.injured) ? o.expedition.injured : [],
      lootMaterials: normalizeMaterials(o.expedition.lootMaterials),
      team: Array.isArray(o.expedition.team) ? o.expedition.team : [],
      lootSilver: isNonNegInt(o.expedition.lootSilver) ? o.expedition.lootSilver : 0,
      supplyCost: isNonNegInt(o.expedition.supplyCost) ? o.expedition.supplyCost : 0,
      meritAwarded: typeof o.expedition.meritAwarded === "number" ? Math.trunc(o.expedition.meritAwarded) : 0,
    };
  }
  syncMirrors(order);
  return order;
}

export function readOrders(raw: unknown): Order[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((o: any) => {
      if (!validPlanCore(o, true)) return false;
      const r = o as Record<string, any>;
      return (
        line(r.id) &&
        Number.isSafeInteger(r.last) &&
        ["筹备", "在外", "交锋", "归驻"].includes(r.phase) &&
        [r.log, r.team, r.issued].every((a) => Array.isArray(a) && a.every((v: unknown) => typeof v === "string")) &&
        [r.silver, r.stock].every((n) => isNonNegInt(n)) &&
        typeof r.joined === "boolean"
      );
    })
    .map(normalizeOrder);
}

function appendLog(o: Order, lineText: string): void {
  o.log = [...o.log.slice(-39), lineText];
}

export function appendLedger(
  o: Order,
  entry: Omit<OrderLedgerEntry, "id">
): OrderLedgerEntry {
  o.serial += 1;
  const full: OrderLedgerEntry = { ...entry, id: `${o.id}-L${o.serial}` };
  o.ledger = [...o.ledger.slice(-239), full];
  if (entry.requestId && !o.processedRequests.includes(entry.requestId)) {
    o.processedRequests = [...o.processedRequests.slice(-159), entry.requestId];
  }
  return full;
}

function recordShortage(o: Order, s: OrderShortage): void {
  const exists = o.shortages.some(
    (x) =>
      x.member === s.member &&
      x.slot === s.slot &&
      x.silverDeficit === s.silverDeficit &&
      JSON.stringify(x.materials) === JSON.stringify(s.materials)
  );
  if (!exists) o.shortages = [...o.shortages.slice(-79), s];
  else o.shortages = o.shortages.map((x) => (x.member === s.member && x.slot === s.slot ? s : x));
}

function clearShortage(o: Order, member: string, slot: "held" | "accessory"): void {
  o.shortages = o.shortages.filter((x) => !(x.member === member && x.slot === slot));
}

function isLeaderOf(o: Order, name: string, sheet?: Cards): boolean {
  if (sheet && sheet.orderId === o.id && sheet.orderLeader === true) return true;
  return o.members[0]?.name === name;
}

function isStewardOrLeader(o: Order, name: string, sheets: Cards): boolean {
  const s = sheets[name];
  if (!s || s.dead || s.orderId !== o.id) return false;
  return Boolean(s.orderLeader || s.orderRole === "steward" || isLeaderOf(o, name, s));
}

function activeMemberNames(o: Order, sheets: Cards): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of Object.keys(sheets)) {
    if (seen.has(name)) continue;
    const s = sheets[name];
    if (s && s.orderId === o.id) {
      seen.add(name);
      out.push(name);
    }
  }
  for (const m of o.members) {
    if (!seen.has(m.name) && sheets[m.name]?.orderId === o.id) {
      seen.add(m.name);
      out.push(m.name);
    }
  }
  return out;
}

function cardLocation(s: any): string {
  return String(s?.status?.location || s?.location || "");
}

function setCardLocation(s: any, loc: string): void {
  s.location = loc;
  s.status = { ...(s.status || {}), location: loc };
}

function activeSites(o: Order): OrderSite[] {
  return (o.sites || []).filter((s) => s.status === "active");
}

function primarySite(o: Order): OrderSite | undefined {
  const list = activeSites(o);
  return list.find((s) => s.kind === "main") || list[0];
}

export function isSiteKnownToPlayer(o: Order, site: OrderSite, playerName: string, inside: boolean): boolean {
  if (site.discoveredBy.includes("*") || (playerName && site.discoveredBy.includes(playerName))) return true;
  if (inside && playerName && site.knownBy.includes(playerName)) return true;
  return false;
}

export function knownSitesForPlayer(o: Order, playerName: string, inside: boolean): OrderSite[] {
  return activeSites(o).filter((s) => isSiteKnownToPlayer(o, s, playerName, inside));
}

export function planOrderSite(
  o: Order,
  spec: OrderSitePlan,
  round: number
): { ok: boolean; error?: string } {
  if (!spec || !line(spec.name, 40)) return { ok: false, error: "据点名称无效" };
  if (o.sites.some((s) => s.name === spec.name && s.status !== "abandoned")) {
    return { ok: false, error: `「${spec.name}」已在筹建或使用中` };
  }
  if (o.plannedSite && o.plannedSite.name === spec.name) {
    return { ok: false, error: `「${spec.name}」已在拟建计划中` };
  }
  o.plannedSite = {
    name: spec.name,
    kind: spec.kind && ["main", "branch", "outpost", "secret"].includes(spec.kind) ? spec.kind : activeSites(o).length ? "branch" : "main",
    purpose: line(spec.purpose, 80) ? spec.purpose : activeSites(o).length ? "分舵驻地" : "总舵驻地",
    costSilver: isNonNegInt(spec.costSilver) ? spec.costSilver : 12,
    costMaterials: normalizeMaterials(spec.costMaterials ?? { "木料": 2, "石料": 2 }),
    buildRounds: isNonNegInt(spec.buildRounds) && spec.buildRounds > 0 ? Math.min(8, spec.buildRounds) : 2,
  };
  appendLog(o, `议定择机筹建新据点（拟定）`);
  return { ok: true };
}

export function discoverOrderSite(
  o: Order,
  siteIdOrName: string,
  who: string,
  round: number,
  source: string,
  places?: { landmarks?: string[]; known?: string[] }
): { ok: boolean; site?: OrderSite; already?: boolean; error?: string } {
  const site = o.sites.find((s) => (s.id === siteIdOrName || s.name === siteIdOrName) && s.status === "active");
  if (!site) return { ok: false, error: "未找到该已建成的据点" };
  const already = site.discoveredBy.includes(who);
  if (!already) site.discoveredBy = [...site.discoveredBy, who];
  if (!site.knownBy.includes(who)) site.knownBy = [...site.knownBy, who];
  if (places) {
    const lm = Array.isArray(places.landmarks) ? places.landmarks : [];
    if (!lm.includes(site.name)) places.landmarks = [...lm, site.name];
  }
  if (!already) {
    appendLedger(o, {
      round,
      kind: "discover_site",
      actor: who,
      silverDelta: 0,
      materialDeltas: {},
      note: `${who}获知据点「${site.name}」（来源：${source}）`,
    });
  }
  return { ok: true, site, already };
}

export function canNegotiateJoinAt(
  o: Order,
  playerPlace: string,
  inJourney: boolean,
  sheets: Cards,
  playerName: string
): { ok: boolean; site?: OrderSite; hosts: string[]; reason: string } {
  if (inJourney) return { ok: false, hosts: [], reason: "你正在赶路途中，须抵达真实据点后再当面商议" };
  const cleanPlace = String(playerPlace || "").trim();
  if (!cleanPlace) return { ok: false, hosts: [], reason: "当前位置未明，无法隔空商议入门" };
  const site = activeSites(o).find((s) => s.name === cleanPlace);
  if (!site) {
    return { ok: false, hosts: [], reason: `「${cleanPlace}」并非「${o.name}」的已建成据点，无法远程投帖入门` };
  }
  if (!isSiteKnownToPlayer(o, site, playerName, false)) {
    return { ok: false, hosts: [], reason: `你尚未探明「${o.name}」在此处设有据点，无从登门商议` };
  }
  const hosts = activeMemberNames(o, sheets).filter((n) => {
    const s = sheets[n];
    return s && !s.dead && cardLocation(s) === site.name;
  });
  if (!hosts.length) {
    return { ok: false, site, hosts: [], reason: `「${site.name}」眼下无本门成员在场接洽` };
  }
  return { ok: true, site, hosts, reason: `在「${site.name}」遇见${hosts.slice(0, 3).join("、")}，可当面商议入门` };
}

function startBuildingPlannedSite(o: Order, round: number): boolean {
  const plan = o.plannedSite;
  if (!plan) return false;
  if (o.sites.some((s) => s.status === "building")) return false;
  const silverNeed = Math.max(0, Math.trunc(plan.costSilver ?? 12));
  const matsNeed = normalizeMaterials(plan.costMaterials ?? { "木料": 2, "石料": 2 });
  if (o.treasury.silver < silverNeed) {
    recordShortage(o, {
      round,
      member: o.members[0]?.name || o.name,
      itemName: `据点·${plan.name}`,
      slot: "held",
      silverDeficit: silverNeed - o.treasury.silver,
      materials: [],
      reason: `建据点缺银${silverNeed - o.treasury.silver}两`,
    });
    return false;
  }
  const matShort: OrderShortage["materials"] = [];
  for (const [k, need] of Object.entries(matsNeed)) {
    const have = Math.max(0, Math.trunc(o.treasury.materials[k] || 0));
    if (have < need) matShort.push({ name: k, have, need, deficit: need - have });
  }
  if (matShort.length) {
    recordShortage(o, {
      round,
      member: o.members[0]?.name || o.name,
      itemName: `据点·${plan.name}`,
      slot: "held",
      silverDeficit: 0,
      materials: matShort,
      reason: matShort.map((x) => `缺${x.name}${x.deficit}份`).join("、"),
    });
    return false;
  }

  const matDeltas: Record<string, number> = {};
  for (const [k, need] of Object.entries(matsNeed)) {
    o.treasury.materials[k] = Math.max(0, (o.treasury.materials[k] || 0) - need);
    if (o.treasury.materials[k] === 0) delete o.treasury.materials[k];
    matDeltas[k] = -need;
  }
  o.treasury.silver -= silverNeed;
  syncMirrors(o);
  o.serial += 1;
  const buildRounds = Math.max(1, Math.min(8, Math.trunc(plan.buildRounds ?? 2)));
  const site: OrderSite = {
    id: `${o.id}-S${o.serial}`,
    name: plan.name,
    kind: plan.kind || (activeSites(o).length ? "branch" : "main"),
    purpose: plan.purpose || (activeSites(o).length ? "分舵驻地" : "总舵驻地"),
    status: "building",
    startedRound: round,
    buildRounds,
    readyRound: round + buildRounds,
    costSilver: silverNeed,
    costMaterials: matsNeed,
    guards: [],
    knownBy: [],
    discoveredBy: [],
  };
  o.sites = [...o.sites, site];
  delete o.plannedSite;
  appendLedger(o, {
    round,
    kind: "build_site",
    actor: o.members[0]?.name || o.name,
    silverDelta: -silverNeed,
    materialDeltas: matDeltas,
    note: `开工兴建新据点（工期${buildRounds}拍，预计第${site.readyRound}拍完工）`,
  });
  return true;
}

function rallyMembersToSite(o: Order, site: OrderSite, sheets: Cards, round: number): void {
  const members = activeMemberNames(o, sheets).filter((n) => !sheets[n]?.dead);
  const inExpedition = new Set(o.phase === "在外" || o.phase === "交锋" ? o.team : []);
  const otherSiteGuards = new Set<string>();
  for (const s of activeSites(o)) {
    if (s.id === site.id) continue;
    for (const g of s.guards) otherSiteGuards.add(g);
  }
  const moved: string[] = [];
  for (const n of members) {
    if (inExpedition.has(n)) continue;
    const s = sheets[n];
    if (o.society && site.kind !== "main" && (s.orderLeader || s.orderRole === "artisan" ||
        s.orderRole === "steward" || s.isPlayer || s.injured || s.battleCaptive || s.captive || moved.length >= 1)) continue;
    // 分舵完工时不抽走原有总舵的把守人员
    if (site.kind !== "main" && otherSiteGuards.has(n)) continue;
    setCardLocation(s, site.name);
    const knownList = Array.isArray(s.knownSites) ? s.knownSites : [];
    if (!knownList.some((x: any) => x.siteId === site.id)) {
      s.knownSites = [...knownList, { orderId: o.id, orderName: o.name, siteId: site.id, siteName: site.name, learnedRound: round, source: "宗门迁入" }];
    }
    if (!site.knownBy.includes(n)) site.knownBy = [...site.knownBy, n];
    moved.push(n);
  }
  // 留下人把守本据点
  const candidateGuards = moved.filter((n) => sheets[n]?.orderRole === "guard" || sheets[n]?.onGuard);
  const chosenGuards = candidateGuards.length
    ? candidateGuards.slice(0, 2)
    : moved.filter((n) => !sheets[n]?.orderLeader).slice(-1);
  for (const g of chosenGuards) {
    if (!site.guards.includes(g)) site.guards = [...site.guards, g];
    sheets[g].guardingSite = site.id;
    sheets[g].onGuard = true;
  }
  site.pendingRally = false;
  site.rallyDoneRound = round;
  if (!o.base || site.kind === "main") o.base = site.name;
  appendLedger(o, {
    round,
    kind: "site_rally",
    actor: o.members[0]?.name || o.name,
    silverDelta: 0,
    materialDeltas: {},
    note: `${moved.length}名成员迁入新据点并获知方位，留${chosenGuards.length}人把守`,
  });
  appendLog(o, `门中成员已迁入新落脚处，留${chosenGuards.join("、") || "值守"}把守`);
}

function holdOrderMeeting(o: Order, site: OrderSite, sheets: Cards, round: number): void {
  const members = activeMemberNames(o, sheets).filter((n) => !sheets[n]?.dead);
  const inExpedition = new Set(o.phase === "在外" || o.phase === "交锋" ? o.team : []);
  const allGuards = new Set<string>();
  for (const s of activeSites(o)) {
    for (const g of s.guards) allGuards.add(g);
  }
  const attendees: string[] = [];
  for (const n of members) {
    if (inExpedition.has(n)) continue;
    if (allGuards.has(n) && sheets[n]?.guardingSite && sheets[n].guardingSite !== site.id) continue;
    const isCore = Boolean(sheets[n]?.orderLeader || sheets[n]?.orderRole === "steward" || sheets[n]?.orderRole === "artisan" || attendees.length < 3);
    if (!isCore) continue;
    setCardLocation(sheets[n], site.name);
    if (!site.knownBy.includes(n)) site.knownBy = [...site.knownBy, n];
    attendees.push(n);
    if (attendees.length >= 4) break;
  }
  if (!attendees.length) return;
  const guardsKept = members.filter((n) => allGuards.has(n));

  let topic = "堂口日常事务与防务";
  let decision = "各司其职，维持巡值与库房核账";
  let outcome = "议毕各自归岗";
  if (o.shortages.length) {
    topic = "工料与库银缺口";
    decision = `优先补齐${o.shortages[0].itemName}（${o.shortages[0].reason}），暂缓非急造物`;
    outcome = "已记入商路采买需求";
  } else if (o.vouchers.some((v) => v.status === "transferred" || v.status === "lost")) {
    topic = "制式器物失落与凭证清查";
    decision = "严明外人持牌不授职权，须经管事挂失后按料重造";
    outcome = "门内风纪整肃";
  } else if (o.history.length && o.history.at(-1)!.returnRound === round - 1) {
    topic = `复盘上回「${o.history.at(-1)!.mission}」`;
    decision = o.history.at(-1)!.outcome === "victory" ? "按功册记功，整备再发" : "休整伤员，调整下次人手";
    outcome = o.history.at(-1)!.summary || "已完成复盘";
  } else if (o.candidates.length) {
    topic = "新投门人考核";
    decision = `按理念「${o.creed}」严审资质，不合者拒`;
    outcome = "待下拍核验录用";
  }

  o.serial += 1;
  const meeting: OrderMeeting = {
    id: `${o.id}-M${o.serial}`,
    round,
    siteId: site.id,
    siteName: site.name,
    attendees,
    guardsKept,
    topic,
    decision,
    outcome,
  };
  o.meetings = [...o.meetings.slice(-39), meeting];
  o.lastMeetingRound = round;
  appendLedger(o, {
    round,
    kind: "meeting",
    actor: attendees[0],
    silverDelta: 0,
    materialDeltas: {},
    note: `堂口议事「${topic}」：${decision}`,
  });
  appendLog(o, `门中骨干议事：${topic}，议定${decision}`);
}

export function admit(o: Order, m: OrderPerson, sheets: Cards, round: number, source: "founder" | "candidate" | "player" | "recruit"): void {
  const isFounderLeader = source === "founder" && m.name === o.members[0].name;
  const hasExplicitGuards = o.members.some((p) => p.role === "guard");
  const role: OrderRole = isFounderLeader
    ? "leader"
    : m.role || (source === "founder" && !hasExplicitGuards && o.members.slice(-2).includes(m) ? "guard" : source === "founder" ? "field" : "recruit");
  const rank = isFounderLeader ? o.ranks.at(-1)! : o.ranks[0];
  const home = primarySite(o)?.name || "";
  const card: Cards = {
    name: m.name,
    ...(Number.isSafeInteger(m.age) && Number(m.age) >= 18 ? {age:m.age} : {}),
    ...(m.gender === "男" || m.gender === "女" ? {gender:m.gender} : {}),
    ...(m.preference && line(m.preference,24) ? {preference:m.preference} : {}),
    ...(m.spouse && line(m.spouse,16) ? {spouse:m.spouse} : {}),
    realm: m.realm,
    orderId: o.id,
    orderLeader: isFounderLeader,
    orderRole: role,
    faction: o.name,
    rank,
    role: isFounderLeader ? "首领·" + rank : role === "guard" ? "留守·" + rank : role === "artisan" ? "匠师·" + rank : role === "steward" ? "管事·" + rank : rank,
    location: home || "行踪未定",
    status: { location: home || "行踪未定" },
    background: m.motive,
    goal: isFounderLeader ? o.ambition : m.motive,
    onGuard: role === "guard",
    merit: 0,
    injured: false,
    orderJoinedRound: round,
    knownSites: primarySite(o)
      ? [{ orderId: o.id, orderName: o.name, siteId: primarySite(o)!.id, siteName: home, learnedRound: round, source: "立门初驻" }]
      : [],
    orderHistory: [`第${round}拍入门，授${rank}`],
  };
  if (primarySite(o) && !primarySite(o)!.knownBy.includes(m.name)) {
    primarySite(o)!.knownBy.push(m.name);
  }
  sheets[m.name] = {
    ...card,
    powerPanel: patchPower(
      card,
      { realm: m.realm, arts: [{ name: m.skill, mastery: "熟习", desc: m.motive }], overview: m.skill },
      { event: `${m.skill} ${m.realm}`, anchors: m.skill, expose: true }
    ),
  };
}

export function found(
  raw: string,
  sheets: Cards,
  orders: Order[],
  round: number,
  existingFactionNames: string[] = [],
  invited: string[] = []
): State {
  if (!raw.trim()) throw Error("模型未返回组织方案，未建立");
  const parsed: OrderPlan = JSON.parse(raw.trim().replace(/^`{3}(json)?|`{3}$/gi, ""));
  if (!validPlanCore(parsed)) throw Error("组织方案不完整，需七至二十四位成员、候选人及至少三阶");
  if (parsed.members.some(m => m.consent !== true)) throw Error("创派人尚未全体同意门规");
  if (invited.some(n => !parsed.members.some(m => m.name === n))) throw Error("联署名单不全");
  const dupReason = checkDiversity(parsed);
  if (dupReason) throw Error(dupReason);
  if (orders.some((o) => o.name === parsed.name) || existingFactionNames.includes(parsed.name)) {
    throw Error("组织名与既有势力冲突，未建立");
  }
  const extra = Array.isArray(parsed.candidates) ? parsed.candidates : [];
  for (const name of invited) {
    const card = sheets[name];
    if (!Object.hasOwn(sheets,name) || !card || card.dead || card.status?.dead || card.alive === false ||
        card.currentStatus === "dead" || card.orderId || card.captive || card.imprisoned || card.foundingConsent === false ||
        (card.age != null && Number(card.age) < 18)) throw Error("联署人已离开、拒绝或另有所属");
  }
  if ([...parsed.members, parsed.candidate, ...extra].some((m) => m.name in sheets && !invited.includes(m.name))) {
    throw Error("组织或成员重名，未建立");
  }

  const kit = parsed.kit.map(normalizeKitSpec);
  const perMemberSilver = kit.reduce((s, k) => s + (k.labor ?? 2), 0);
  const perMemberMats: Record<string, number> = {};
  for (const k of kit) {
    for (const [mk, mv] of Object.entries(k.materials || {})) {
      perMemberMats[mk] = (perMemberMats[mk] || 0) + mv;
    }
  }
  const totalSlots = parsed.members.length + 1 + extra.length;
  const treasury: OrderTreasury = parsed.treasury
    ? {
        silver: Math.max(0, Math.trunc(parsed.treasury.silver)),
        materials: normalizeMaterials(parsed.treasury.materials),
        source: parsed.treasury.source,
      }
    : {
        silver: totalSlots * (perMemberSilver + 2),
        materials: Object.fromEntries(Object.entries(perMemberMats).map(([k, v]) => [k, v * totalSlots])),
        source: "建派自筹",
      };

  const candidates = [parsed.candidate, ...extra];
  const initialSites: OrderSite[] = Array.isArray(parsed.sites)
    ? parsed.sites
    : line(parsed.base)
      ? [
          {
            id: `order-${round}-${orders.length}-S1`,
            name: parsed.base,
            kind: "main",
            purpose: "总舵驻地",
            status: "active",
            startedRound: round,
            buildRounds: 0,
            readyRound: round,
            completedRound: round,
            costSilver: 0,
            costMaterials: {},
            pendingRally: false,
            guards: [],
            knownBy: parsed.members.map((m) => m.name),
            discoveredBy: parsed.basePublic === true ? ["*"] : [],
          },
        ]
      : [];
  const baseName = initialSites.find((s) => s.status === "active" && s.kind === "main")?.name || "";
  const o: Order = normalizeOrder({
    ...parsed,
    base: baseName,
    sites: initialSites,
    meetings: [],
    lastMeetingRound: round,
    meetingEveryRounds: 3,
    rumorHeardBy: [],
    rumoredMembers: {},
    kit,
    treasury,
    candidates,
    id: `order-${round}-${orders.length}`,
    last: round,
    phase: "筹备",
    log: [baseName ? `立足江湖，${parsed.creed}` : `新立门户，暂未建定总舵，${parsed.creed}`],
    silver: treasury.silver,
    stock: sumMaterials(treasury.materials),
    issued: [],
    team: [],
    joined: false,
    applications: [],
    rejectedNames: [],
    ledger: [],
    shortages: [],
    vouchers: [],
    history: [],
    processedRequests: [],
    serial: 0,
    craftSeq: {},
  });
  appendLedger(o, {
    round,
    kind: "init",
    actor: parsed.members[0].name,
    silverDelta: treasury.silver,
    materialDeltas: { ...treasury.materials },
    note: `建派立账（来源：${treasury.source}）`,
  });
  const state: State = { sheets: { ...sheets }, items: [], orders: [...orders, o] };
  parsed.members.forEach(m => {
    const prior = sheets[m.name];
    admit(o, m, state.sheets, round, "founder");
    const seat = state.sheets[m.name];
    if (prior) {
      state.sheets[m.name] = {
        ...prior, name:m.name, faction:o.name, orderId:o.id, rank:seat.rank, orderLeader:seat.orderLeader,
        orderRole:seat.orderRole, orderJoinedRound:round, onGuard:false, merit:0,
        orderHistory:[...(prior.orderHistory || []), ...seat.orderHistory],
        knownSites:[...(prior.knownSites || []), ...seat.knownSites],
      };
    }
    state.sheets[m.name].foundingOath = { orderId:o.id, creed:o.creed, round, agreed:true };
  });
  return state;
}

export function evaluateCandidate(
  o: Order,
  candidate: OrderPerson,
  sheets: Cards
): { accepted: boolean; decision: "accepted" | "rejected"; reason: string } {
  if (candidate.name in sheets) {
    return { accepted: false, decision: "rejected", reason: `${candidate.name}已在名册中，不能重复入门` };
  }
  if (o.rejectedNames.includes(candidate.name)) {
    return { accepted: false, decision: "rejected", reason: `${candidate.name}此前已被拒绝入门` };
  }
  const currentCount = activeMemberNames(o, sheets).filter((n) => !sheets[n]?.dead).length;
  const maxMembers = o.recruitPolicy.maxMembers ?? 24;
  if (currentCount >= maxMembers) {
    return { accepted: false, decision: "rejected", reason: `本门人数已满（${currentCount}/${maxMembers}）` };
  }
  if (o.recruitPolicy.openRecruit === false) {
    return { accepted: false, decision: "rejected", reason: "眼下暂停招新" };
  }
  if (o.recruitPolicy.minRealm) {
    const req = parseRealm(o.recruitPolicy.minRealm);
    const got = parseRealm(candidate.realm);
    if (req.rank !== null && got.rank !== null && (got.rank < req.rank || (got.rank === req.rank && got.level < req.level))) {
      return {
        accepted: false,
        decision: "rejected",
        reason: `境界不足（需${o.recruitPolicy.minRealm}，实际${candidate.realm}）`,
      };
    }
  }
  if (o.recruitPolicy.requiredSkill) {
    const tokens = o.recruitPolicy.requiredSkill
      .split(/[|｜、,，/]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const hay = `${candidate.skill} ${candidate.motive}`;
    if (tokens.length && !tokens.some((t) => hay.includes(t))) {
      return {
        accepted: false,
        decision: "rejected",
        reason: `不合招人理念（需涉「${o.recruitPolicy.requiredSkill}」，实际「${candidate.skill}」）`,
      };
    }
  }
  return { accepted: true, decision: "accepted", reason: `符合「${o.creed}」` };
}

export function enqueueCandidate(
  o: Order,
  candidate: OrderPerson,
  sheets: Cards,
  round: number
): { ok: boolean; error?: string } {
  if (!personValid(candidate)) return { ok: false, error: "候选人资料不完整" };
  if (candidate.name in sheets) return { ok: false, error: `${candidate.name}已在名册中` };
  if (o.candidates.some((c) => c.name === candidate.name)) return { ok: false, error: `${candidate.name}已在候审名单` };
  if (o.rejectedNames.includes(candidate.name)) return { ok: false, error: `${candidate.name}曾被拒绝，需另寻新人` };
  o.candidates = [...o.candidates, candidate];
  appendLog(o, `新候选人${candidate.name}（${candidate.realm}·${candidate.skill}）前来投帖`);
  return { ok: true };
}

export function admitPlayerToOrder(
  o: Order,
  playerName: string,
  sheets: Cards,
  round: number,
  reason: string
): void {
  const existing = sheets[playerName] || { name: playerName };
  const rank = o.ranks[0];
  sheets[playerName] = {
    ...existing,
    name: playerName,
    orderId: o.id,
    orderLeader: Boolean(existing.orderLeader && existing.orderId === o.id),
    orderRole: existing.orderRole || "recruit",
    faction: o.name,
    rank,
    merit: typeof existing.merit === "number" && existing.orderId === o.id ? existing.merit : 0,
    orderJoinedRound: round,
    ...(o.society?{quarters:"弟子房",foundingOath:{orderId:o.id,creed:o.creed,round,agreed:true}}:{}),
    orderHistory: [...(Array.isArray(existing.orderHistory) ? existing.orderHistory.slice(-19) : []), `第${round}拍投帖入门，授${rank}`],
  };
  o.applications = [
    ...o.applications.slice(-59),
    { name: playerName, round, decision: "accepted", reason, source: "player", rank },
  ];
  appendLedger(o, {
    round,
    kind: "recruit",
    actor: playerName,
    silverDelta: 0,
    materialDeltas: {},
    note: `玩家${playerName}投帖入门（授${rank}）`,
  });
  appendLog(o, `${playerName}入门，授${rank}`);
}

export function applyMeritAndPromotion(
  o: Order,
  memberName: string,
  delta: number,
  reason: string,
  sheets: Cards,
  round: number,
  myFactions?: MyFaction[]
): { merit: number; rank: string; promoted: boolean; demoted: boolean } {
  const s = sheets[memberName];
  if (!s || s.orderId !== o.id) return { merit: 0, rank: "", promoted: false, demoted: false };
  const oldMerit = Math.max(0, Math.trunc(Number(s.merit) || 0));
  const nextMerit = Math.max(0, oldMerit + Math.trunc(delta));
  s.merit = nextMerit;
  const oldRankIdx = Math.max(0, o.ranks.indexOf(s.rank));
  let promoted = false;
  let demoted = false;
  let nextRankIdx = oldRankIdx;

  if (!s.orderLeader) {
    const maxNonLeaderIdx = Math.max(0, o.ranks.length - 2);
    const secondTopIdx = Math.max(0, o.ranks.length - 2);
    while (nextRankIdx < maxNonLeaderIdx && nextMerit >= (o.rankThresholds[nextRankIdx + 1] ?? 999)) {
      if (nextRankIdx + 1 === secondTopIdx) {
        const elders = activeMemberNames(o, sheets).filter(
          (n) => n !== memberName && !sheets[n]?.dead && sheets[n]?.rank === o.ranks[secondTopIdx]
        ).length;
        if (elders >= 2) break;
      }
      nextRankIdx++;
    }
    if (nextRankIdx > oldRankIdx) {
      promoted = true;
      s.rank = o.ranks[nextRankIdx];
      s.role = s.onGuard ? "留守·" + s.rank : s.orderRole === "artisan" ? "匠师·" + s.rank : s.orderRole === "steward" ? "管事·" + s.rank : s.rank;
      s.orderHistory = [...(Array.isArray(s.orderHistory) ? s.orderHistory.slice(-19) : []), `第${round}拍晋升${s.rank}（功绩${nextMerit}）`];
      appendLedger(o, {
        round,
        kind: "promotion",
        actor: memberName,
        silverDelta: 0,
        materialDeltas: {},
        note: `${memberName}因「${reason}」晋升${s.rank}（功绩${nextMerit}）`,
      });
      appendLog(o, `${memberName}晋升为${s.rank}`);
    } else if (delta < 0 && oldRankIdx > 0 && nextMerit < (o.rankThresholds[oldRankIdx] ?? 0)) {
      demoted = true;
      s.rank = o.ranks[oldRankIdx - 1];
      s.role = s.onGuard ? "留守·" + s.rank : s.rank;
      s.orderHistory = [...(Array.isArray(s.orderHistory) ? s.orderHistory.slice(-19) : []), `第${round}拍因过降至${s.rank}（功绩${nextMerit}）`];
    }
  }

  if (myFactions) {
    const mf = myFactions.find((f) => f.name === o.name);
    if (mf && mf.rank !== "永久客卿" && o.name !== "听雨楼") {
      mf.contribution = Math.max(0, mf.contribution + Math.trunc(delta));
      if (promoted || demoted) mf.rank = s.rank;
    }
  }
  return { merit: nextMerit, rank: s.rank, promoted, demoted };
}

export function depositTreasury(
  o: Order,
  input: { silver?: number; materials?: Record<string, number>; source: string; actor: string; round: number; requestId?: string }
): { ok: boolean; idempotent?: boolean; error?: string } {
  if (input.requestId && o.processedRequests.includes(input.requestId)) {
    return { ok: true, idempotent: true };
  }
  const addSilver = Math.max(0, Math.trunc(Number(input.silver) || 0));
  const addMats = normalizeMaterials(input.materials);
  if (!addSilver && !Object.keys(addMats).length) return { ok: false, error: "入账金额与工料不能同时为空" };
  o.treasury.silver += addSilver;
  for (const [k, v] of Object.entries(addMats)) {
    o.treasury.materials[k] = (o.treasury.materials[k] || 0) + v;
  }
  syncMirrors(o);
  appendLedger(o, {
    round: input.round,
    kind: "deposit",
    actor: input.actor,
    silverDelta: addSilver,
    materialDeltas: addMats,
    note: `${input.actor}入库（${input.source}）`,
    requestId: input.requestId,
  });
  appendLog(o, `${input.actor}入库银${addSilver}两${Object.keys(addMats).length ? "及工料" : ""}`);
  return { ok: true };
}

export function hasActiveVoucherFor(o: Order, memberName: string, slot: "held" | "accessory", items: GameItem[], sheets: Cards): boolean {
  const v = o.vouchers.find(
    (x) => x.issuedTo === memberName && x.slot === slot && (x.status === "issued" || x.status === "claimed")
  );
  if (!v) return false;
  const item = items.find((i) => i.craft?.id === v.craftId);
  if (!item || item.owner !== memberName || item.damaged || (item.craft?.durability ?? 0) <= 0) return false;
  const s = sheets[memberName];
  if (!s) return false;
  return Boolean(s.attire?.worn?.[slot]?.itemId === v.craftId && item.equipped);
}

export function craftAndClaim(
  state: State,
  orderId: string,
  memberName: string,
  slot: "held" | "accessory",
  round: number,
  opts: { maker?: string; issuedBy?: string; requestId?: string } = {}
): {
  ok: boolean;
  idempotent?: boolean;
  voucher?: OrderVoucher;
  item?: GameItem;
  shortage?: OrderShortage;
  error?: string;
} {
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) return { ok: false, error: "找不到对应组织" };
  if (opts.requestId && o.processedRequests.includes(opts.requestId)) {
    const existingV = o.vouchers.find((v) => v.issuedTo === memberName && v.slot === slot && (v.status === "issued" || v.status === "claimed"));
    const existingI = existingV ? state.items.find((i) => i.craft?.id === existingV.craftId) : undefined;
    return { ok: true, idempotent: true, voucher: existingV, item: existingI };
  }
  const s = state.sheets[memberName];
  if (!s || s.dead || s.orderId !== o.id) return { ok: false, error: "该人物不是本门在世成员" };
  const spec = o.kit.find((k) => k.slot === slot);
  if (!spec) return { ok: false, error: `本门未配置 ${slot} 槽位制式器物` };
  const existing = o.vouchers.find(
    (v) => v.issuedTo === memberName && v.slot === slot && (v.status === "issued" || v.status === "claimed")
  );
  if (existing) return { ok: false, error: `${memberName}已有生效的${spec.name}凭证（${existing.id}），不可重复申领` };
  if (s.attire?.worn?.[slot]?.itemId) {
    return { ok: false, error: `${memberName}的 ${slot} 槽位已有穿戴物，先卸下再领取` };
  }

  const matsNeed = spec.materials && Object.keys(spec.materials).length ? spec.materials : { "通用工料": 1 };
  const laborNeed = Math.max(o.society && slot === "held" ? 1 : 0, Math.trunc(spec.labor ?? 2));
  const silverDeficit = Math.max(0, laborNeed - o.treasury.silver);
  const matShortages: OrderShortage["materials"] = [];
  for (const [mName, need] of Object.entries(matsNeed)) {
    const have = Math.max(0, Math.trunc(o.treasury.materials[mName] || 0));
    if (have < need) matShortages.push({ name: mName, have, need, deficit: need - have });
  }
  if (silverDeficit > 0 || matShortages.length) {
    const shortage: OrderShortage = {
      round,
      member: memberName,
      itemName: spec.name,
      slot,
      silverDeficit,
      materials: matShortages,
      reason: [
        silverDeficit > 0 ? `缺银${silverDeficit}两` : "",
        ...matShortages.map((x) => `缺${x.name}${x.deficit}份`),
      ]
        .filter(Boolean)
        .join("、"),
    };
    recordShortage(o, shortage);
    appendLedger(o, {
      round,
      kind: "shortage",
      actor: memberName,
      silverDelta: 0,
      materialDeltas: {},
      note: `${memberName}申制${spec.name}失败：${shortage.reason}`,
      requestId: opts.requestId,
    });
    return { ok: false, shortage, error: `库房不足，未造物：${shortage.reason}` };
  }

  // 扣工料与工钱
  const matDeltas: Record<string, number> = {};
  for (const [mName, need] of Object.entries(matsNeed)) {
    o.treasury.materials[mName] = Math.max(0, (o.treasury.materials[mName] || 0) - need);
    if (o.treasury.materials[mName] === 0) delete o.treasury.materials[mName];
    matDeltas[mName] = -need;
  }
  o.treasury.silver -= laborNeed;
  syncMirrors(o);
  clearShortage(o, memberName, slot);

  const key = `${memberName}:${slot}`;
  const seq = (o.craftSeq[key] || 0) + 1;
  o.craftSeq[key] = seq;
  const craftId = seq === 1 ? [o.id, memberName, slot].join("/") : [o.id, memberName, slot, `#${seq}`].join("/");
  const maker = opts.maker && state.sheets[opts.maker] ? opts.maker : memberName;
  const issuedBy = opts.issuedBy && state.sheets[opts.issuedBy] ? opts.issuedBy : o.members[0].name;
  const item: GameItem = {
    name: spec.name,
    quantity: 1,
    owner: memberName,
    category: "equipment",
    source: o.name,
    acquiredRound: round,
    equipped: true,
    craft: {
      id: craftId,
      slot,
      maker,
      city: o.base,
      recipe: spec.name,
      day: round,
      durability: 100,
      history: [`第${round}拍${maker}在${o.base}制出，凭证签发给${memberName}并领取`],
      work: spec.work ?? 1,
    },
  };
  state.sheets[memberName] = {
    ...setCraftWorn(s, item, true),
    orderWages: (s.orderWages || 0) + laborNeed,
  };
  state.items.push(item);
  if (!o.issued.includes(craftId)) o.issued.push(craftId);

  o.serial += 1;
  const voucher: OrderVoucher = {
    id: `${o.id}-V${o.serial}`,
    orderId: o.id,
    craftId,
    itemName: spec.name,
    slot,
    kind: spec.kind || guessKitKind(spec.name, slot),
    issuedTo: memberName,
    issuedBy,
    issuedRound: round,
    claimedBy: memberName,
    claimedRound: round,
    status: "claimed",
  };
  o.vouchers = [...o.vouchers.slice(-159), voucher];

  appendLedger(o, {
    round,
    kind: "craft_complete",
    actor: maker,
    itemId: craftId,
    silverDelta: 0,
    materialDeltas: matDeltas,
    note: `制出${spec.name}（${craftId}）`,
  });
  if (laborNeed > 0) {
    appendLedger(o, {
      round,
      kind: "wage",
      actor: maker,
      itemId: craftId,
      silverDelta: -laborNeed,
      materialDeltas: {},
      note: `付${maker}工钱${laborNeed}两`,
    });
  }
  appendLedger(o, {
    round,
    kind: "claim",
    actor: memberName,
    itemId: craftId,
    silverDelta: 0,
    materialDeltas: {},
    note: `${issuedBy}签发凭证${voucher.id}，${memberName}领取${spec.name}`,
    requestId: opts.requestId,
  });
  return { ok: true, voucher, item };
}

export function revokeVoucher(
  state: State,
  orderId: string,
  voucherId: string,
  actorName: string,
  round: number,
  reason = "挂失撤销"
): { ok: boolean; voucher?: OrderVoucher; error?: string } {
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) return { ok: false, error: "找不到对应组织" };
  const v = o.vouchers.find((x) => x.id === voucherId);
  if (!v) return { ok: false, error: "找不到对应凭证" };
  if (v.status === "revoked") return { ok: true, voucher: v };
  if (!isStewardOrLeader(o, actorName, state.sheets) && v.issuedTo !== actorName) {
    return { ok: false, error: "只有本人、管事或首领可挂失撤销凭证" };
  }
  v.status = "revoked";
  v.note = `${actorName}于第${round}拍撤销：${reason}`;
  const item = state.items.find((i) => i.craft?.id === v.craftId);
  if (item && state.sheets[v.issuedTo]?.attire?.worn?.[v.slot]?.itemId === v.craftId) {
    state.sheets[v.issuedTo] = releaseCraft(state.sheets[v.issuedTo], item);
    item.equipped = false;
  }
  appendLedger(o, {
    round,
    kind: "revoke_voucher",
    actor: actorName,
    itemId: v.craftId,
    silverDelta: 0,
    materialDeltas: {},
    note: `撤销凭证${v.id}（${v.itemName}）：${reason}；重造需另耗工料`,
  });
  appendLog(o, `凭证${v.id}（${v.issuedTo}·${v.itemName}）已撤销，不自动补发`);
  return { ok: true, voucher: v };
}

/** 账物对账：识别失物、被转手/偷走给外人的实物，绝不把职权移交给外人 */
export function reconcileOrders(state: State, round: number): { changed: boolean; anomalies: string[] } {
  let changed = false;
  const anomalies: string[] = [];
  for (const o of state.orders) {
    for (const v of o.vouchers) {
      if (v.status !== "issued" && v.status !== "claimed") continue;
      const item = state.items.find((i) => i.craft?.id === v.craftId);
      if (!item) {
        v.status = "lost";
        v.note = `第${round}拍核账：实物遗失`;
        changed = true;
        anomalies.push(`${o.name}·${v.itemName}(${v.issuedTo})实物遗失`);
        appendLedger(o, {
          round,
          kind: "lost",
          actor: v.issuedTo,
          itemId: v.craftId,
          silverDelta: 0,
          materialDeltas: {},
          note: `核账发现${v.itemName}（${v.craftId}）遗失`,
        });
        continue;
      }
      if (item.owner !== v.issuedTo) {
        v.status = "transferred";
        v.actualOwner = item.owner;
        v.note = `第${round}拍核账：实物已转至${item.owner || "未知"}，职权未随物转移`;
        if (state.sheets[v.issuedTo]?.attire?.worn?.[v.slot]?.itemId === v.craftId) {
          state.sheets[v.issuedTo] = releaseCraft(state.sheets[v.issuedTo], item);
        }
        item.equipped = false;
        changed = true;
        anomalies.push(`${o.name}·${v.itemName}(${v.issuedTo})已落入${item.owner}手中`);
        appendLedger(o, {
          round,
          kind: "transferred",
          actor: item.owner || "未知",
          itemId: v.craftId,
          silverDelta: 0,
          materialDeltas: {},
          note: `核账发现${v.itemName}（${v.craftId}）脱离${v.issuedTo}，现持有人${item.owner}，不授职权`,
        });
        continue;
      }
      if ((item.damaged || (item.craft?.durability ?? 0) <= 0) && item.equipped) {
        item.equipped = false;
        changed = true;
      }
    }
    syncMirrors(o);
  }
  return { changed, anomalies };
}

function teamCombatPower(o: Order, team: string[], sheets: Cards, items: GameItem[]): number {
  let power = 0;
  for (const name of team) {
    const s = sheets[name];
    if (!s || s.dead) continue;
    const realm = parseRealm(s.powerPanel?.realm || s.realm);
    const base = (realm.rank || 2) * 2 + (realm.peak ? 1 : 0);
    const bonus = o.kit.reduce((acc, k) => {
      if (k.kind === "weapon" && hasActiveVoucherFor(o, name, k.slot, items, sheets)) return acc + 2;
      if (hasActiveVoucherFor(o, name, k.slot, items, sheets)) return acc + 1;
      return acc;
    }, 0);
    power += base + bonus - (s.injured ? 2 : 0);
  }
  return power;
}

export function dispatchOrder(
  state: State,
  input: {
    orderName: string;
    actorName: string;
    selectedMembers?: string[];
    mission: string;
    destination: string;
    risk?: number;
    duration?: number;
    manualApprove?: boolean;
  },
  round: number
): { ok: boolean; expedition?: OrderExpedition; error?: string } {
  const o = state.orders.find((x) => x.name === input.orderName);
  if (!o) return { ok: false, error: "找不到对应组织" };
  if (o.phase === "在外" || o.phase === "交锋") return { ok: false, error: "当前已有队伍在外执行任务，先待其归驻或撤回" };
  const actorSheet = state.sheets[input.actorName];
  if (!actorSheet || actorSheet.dead || actorSheet.orderId !== o.id) {
    return { ok: false, error: "只有本门在世成员可发起组队出勤" };
  }
  if (!line(input.mission) || !line(input.destination)) {
    return { ok: false, error: "请填写有效的行动目的与目的地" };
  }

  reconcileOrders(state, round);
  const allHere = activeMemberNames(o, state.sheets).filter((n) => {
    const s = state.sheets[n];
    return s && !s.dead && !s.injured && cardLocation(s) === o.base;
  });
  const ready = allHere.filter((n) => o.kit.every((k) => hasActiveVoucherFor(o, n, k.slot, state.items, state.sheets)));

  let team: string[];
  if (input.selectedMembers && input.selectedMembers.length) {
    const unique = Array.from(new Set(input.selectedMembers.map((x) => String(x || "").trim()).filter(Boolean)));
    for (const m of unique) {
      const ms = state.sheets[m];
      if (!ms || ms.dead || ms.orderId !== o.id) return { ok: false, error: `「${m}」不是本门在世成员` };
      if (ms.injured) return { ok: false, error: `「${m}」伤势未愈，不宜出队` };
      if (cardLocation(ms) !== o.base) return { ok: false, error: `「${m}」当前不在据点${o.base}` };
      if (!o.kit.every((k) => hasActiveVoucherFor(o, m, k.slot, state.items, state.sheets))) {
        return { ok: false, error: `「${m}」配装凭证或实物不全，无法出队` };
      }
    }
    team = unique;
  } else {
    team = ready.filter((n) => !state.sheets[n]?.onGuard);
  }

  if (team.length < 1) return { ok: false, error: "没有符合条件的可出队成员" };
  if (allHere.length >= 3 && allHere.every((n) => team.includes(n))) {
    return { ok: false, error: "据点至少须留一名成员看守，不可全员倾巢而出" };
  }

  const supplyCost = team.length;
  if (o.treasury.silver < supplyCost) {
    return { ok: false, error: `库房银两不足支付行粮路费（需${supplyCost}两，现有${o.treasury.silver}两）` };
  }
  o.treasury.silver -= supplyCost;
  syncMirrors(o);
  o.serial += 1;
  const duration = Math.max(2, Math.min(6, Math.trunc(input.duration || 2)));
  const risk = Math.max(1, Math.min(10, Math.trunc(input.risk || o.risk || 3)));
  const expedition: OrderExpedition = {
    id: `${o.id}-E${o.serial}`,
    mission: input.mission,
    destination: input.destination,
    team,
    leader: team.includes(input.actorName) ? input.actorName : team[0],
    startedRound: round,
    arriveRound: round + 1,
    returnRound: round + duration,
    stage: "outbound",
    risk,
    supplyCost,
    casualties: [],
    injured: [],
    lootSilver: 0,
    lootMaterials: {},
    meritAwarded: 0,
  };
  o.mission = input.mission;
  o.destination = input.destination;
  o.team = team;
  o.expedition = expedition;
  o.phase = "在外";
  o.last = round;
  for (const n of team) {
    setCardLocation(state.sheets[n], input.destination);
  }
  appendLedger(o, {
    round,
    kind: "expense",
    actor: expedition.leader,
    silverDelta: -supplyCost,
    materialDeltas: {},
    note: `出队赴${input.destination}（${team.join("、")}），行粮路费${supplyCost}两`,
  });
  appendLog(o, `${team.join("、")}赴${input.destination}，着手${input.mission}（预计第${expedition.returnRound}拍归队）`);
  return { ok: true, expedition };
}

export function recallOrder(
  state: State,
  orderName: string,
  actorName: string,
  round: number,
  reason = "提前收队"
): { ok: boolean; error?: string } {
  const o = state.orders.find((x) => x.name === orderName);
  if (!o) return { ok: false, error: "找不到对应组织" };
  if (o.phase !== "在外" && o.phase !== "交锋") return { ok: false, error: "当前没有在外队伍" };
  const s = state.sheets[actorName];
  if (!s || s.dead || s.orderId !== o.id) return { ok: false, error: "只有本门在世成员可下令撤回" };
  if (o.expedition) {
    o.expedition.manualRecall = true;
    o.expedition.outcome = "retreat";
    o.expedition.summary = `${actorName}下令回撤：${reason}`;
    o.expedition.stage = "returning";
    o.expedition.returnRound = round;
  }
  finishExpedition(o, state, round, "retreat");
  return { ok: true };
}

function finishExpedition(o: Order, state: State, round: number, outcome: ExpeditionOutcome): void {
  const exp = o.expedition;
  if (!exp) {
    o.phase = "归驻";
    return;
  }
  const survivors: string[] = [];
  for (const n of exp.team) {
    const s = state.sheets[n];
    if (!s || s.dead || s.orderId !== o.id) continue;
    survivors.push(n);
    setCardLocation(s, o.base);
  }
  // 真实战损：装备耐久消耗（每场一次）
  if (survivors.length) {
    state.items = wearAfterBout(state.items, state.sheets, survivors);
  }
  const meritDelta = outcome === "victory" ? 2 : outcome === "partial" ? 1 : outcome === "defeat" ? -1 : 0;
  exp.outcome = outcome;
  exp.meritAwarded = meritDelta;
  exp.stage = "done";

  if (outcome === "victory" || outcome === "partial") {
    const lootSilver = outcome === "victory" ? Math.max(2, exp.risk * 2) : Math.max(1, exp.risk);
    const lootMats: Record<string, number> = outcome === "victory" ? { "通用工料": 1 } : {};
    exp.lootSilver = lootSilver;
    exp.lootMaterials = lootMats;
    o.treasury.silver += lootSilver;
    for (const [k, v] of Object.entries(lootMats)) {
      o.treasury.materials[k] = (o.treasury.materials[k] || 0) + v;
    }
    syncMirrors(o);
    appendLedger(o, {
      round,
      kind: "loot",
      actor: exp.leader,
      silverDelta: lootSilver,
      materialDeltas: lootMats,
      note: `${exp.destination}行动${outcome === "victory" ? "得胜" : "小胜"}，缴获入库`,
    });
  } else if (outcome === "defeat" && survivors.length) {
    // 失利：队末一人可能负伤，且失利者不记功反扣功
    const wounded = survivors.at(-1)!;
    state.sheets[wounded].injured = true;
    exp.injured = [wounded];
  }

  for (const n of survivors) {
    if (meritDelta !== 0) {
      applyMeritAndPromotion(o, n, meritDelta, exp.mission, state.sheets, round, state.myFactions);
    }
  }
  const label = outcome === "victory" ? "得胜归队" : outcome === "partial" ? "受阻折返" : outcome === "defeat" ? "失利败退" : "见势回撤";
  exp.summary = exp.summary || `${exp.destination}${label}，生还${survivors.length}/${exp.team.length}人`;
  o.history = [...o.history.slice(-39), { ...exp }];
  o.phase = "归驻";
  o.team = [];
  appendLog(o, `${exp.summary}${meritDelta > 0 ? `，归队者各记${meritDelta}功` : meritDelta < 0 ? "，失利记过" : "，保全性命未记功"}`);
}

export function advance(state: State, round: number, opts: { forcedOutcome?: ExpeditionOutcome; autonomous?: boolean } = {}): void {
  const { sheets, orders } = state;
  for (const o of orders) {
    if (round <= o.last) continue;
    o.last = round;
    reconcileOrders(state, round);

    // 1. 据点完工后「下一回合」角色卡统一迁入宗门、认知到据点位置、留下护卫把守（绝不顺带泄露给未发现的玩家！）
    for (const s of o.sites) {
      if (s.status === "active" && s.pendingRally && typeof s.completedRound === "number" && s.completedRound < round) {
        rallyMembersToSite(o, s, sheets, round);
      }
    }
    // 2. 正在建造中的据点到达工期 → 标记完工与待下回合迁入（本回合绝不提前迁入）
    for (const s of o.sites) {
      if (s.status === "building" && round >= s.readyRound) {
        s.status = "active";
        s.completedRound = round;
        s.pendingRally = true;
        appendLedger(o, {
          round,
          kind: "site_ready",
          actor: o.members[0]?.name || o.name,
          silverDelta: 0,
          materialDeltas: {},
          note: `据点工程落成，待下回合门人迁入认知与派驻把守`,
        });
        appendLog(o, `新据点落成，待下回合统一迁入`);
      }
    }
    // 3. 若有拟建据点计划且当前无施工中工程，后端看准时机耗料真实开工
    if (o.plannedSite && !o.sites.some((s) => s.status === "building")) {
      startBuildingPlannedSite(o, round);
    }

    // 4. 定期回来办公开会商议事件（把守各据点的人员不动，绝不空城）
    const meetingSite = primarySite(o);
    if (!(opts.autonomous && o.society) && meetingSite && !meetingSite.pendingRally && round - o.lastMeetingRound >= o.meetingEveryRounds) {
      holdOrderMeeting(o, meetingSite, sheets, round);
    }

    // 自治宗门按当天的分工和预算决策，手动派出的队伍仍由原出勤链路结算。
    if (o.phase === "归驻" || (opts.autonomous && o.society && o.phase === "筹备")) continue;

    if (o.phase === "在外" || o.phase === "交锋") {
      const exp = o.expedition;
      if (!exp) {
        // 兼容旧版无 expedition 对象的在外状态
        o.expedition = {
          id: `${o.id}-legacy-${round}`,
          mission: o.mission,
          destination: o.destination,
          team: [...o.team],
          leader: o.team[0] || o.members[0].name,
          startedRound: round - 1,
          arriveRound: round,
          returnRound: round + 1,
          stage: "engaged",
          risk: o.risk || 3,
          supplyCost: 0,
          casualties: [],
          injured: [],
          lootSilver: 0,
          lootMaterials: {},
          meritAwarded: 0,
        };
        o.phase = "交锋";
        appendLog(o, `${o.team.join("、")}已抵${o.destination}，正与当地局势交锋`);
        continue;
      }
      if (exp.stage === "outbound" && round >= exp.arriveRound) {
        exp.stage = "engaged";
        o.phase = "交锋";
        appendLog(o, `${exp.team.join("、")}抵达${exp.destination}，展开「${exp.mission}」`);
        continue;
      }
      if (round >= exp.returnRound) {
        const power = teamCombatPower(o, exp.team, sheets, state.items);
        const threshold = exp.risk * 4;
        const outcome: ExpeditionOutcome =
          opts.forcedOutcome ||
          (power >= threshold + 4 ? "victory" : power >= threshold ? "partial" : power >= threshold - 3 ? "retreat" : "defeat");
        finishExpedition(o, state, round, outcome);
      }
      continue;
    }

    // 筹备阶段：需要首领在世（或至少有管事/留守主持）
    const host = sheets[o.members[0].name];
    if (!host || host.dead || host.orderId !== o.id) continue;

    // 尚未有已落成主据点时，暂不在虚空里造物或发兵
    const main = primarySite(o);
    if (!main || main.pendingRally) continue;

    // 5. 审理候审候选人（按 recruitPolicy 真实录用或拒绝，不再无条件全收！）
    if (o.candidates.length && !(opts.autonomous && o.society)) {
      const candidate = o.candidates[0];
      o.candidates = o.candidates.slice(1);
      const verdict = evaluateCandidate(o, candidate, sheets);
      o.applications = [
        ...o.applications.slice(-59),
        {
          name: candidate.name,
          round,
          decision: verdict.decision,
          reason: verdict.reason,
          source: "candidate",
          ...(verdict.accepted ? { rank: o.ranks[0] } : {}),
        },
      ];
      if (verdict.accepted) {
        admit(o, candidate, sheets, round, "candidate");
        o.joined = true;
        appendLedger(o, {
          round,
          kind: "recruit",
          actor: candidate.name,
          silverDelta: 0,
          materialDeltas: {},
          note: `${candidate.name}录用入门：${verdict.reason}`,
        });
        appendLog(o, `${candidate.name}入门：${candidate.motive}`);
      } else {
        if (!o.rejectedNames.includes(candidate.name)) {
          o.rejectedNames = [...o.rejectedNames.slice(-59), candidate.name];
        }
        appendLedger(o, {
          round,
          kind: "reject",
          actor: candidate.name,
          silverDelta: 0,
          materialDeltas: {},
          note: `${candidate.name}投帖被拒：${verdict.reason}`,
        });
        appendLog(o, `拒绝${candidate.name}入门：${verdict.reason}`);
      }
    }

    // 6. 在据点成员逐人按配方、工料、工钱与凭证配装（每拍至多推进 1 件，缺料记账不凭空造物）
    const present = activeMemberNames(o, sheets).filter((n) => {
      const s = sheets[n];
      return s && !s.dead && s.orderId === o.id && cardLocation(s) === main.name;
    });
    let crafted = 0;
    let shortageSeen = false;
    for (const n of present) {
      for (const k of o.kit) {
        const hasV = o.vouchers.some(
          (v) => v.issuedTo === n && v.slot === k.slot && (v.status === "issued" || v.status === "claimed" || v.status === "lost" || v.status === "transferred")
        );
        if (hasV) continue;
        const r = craftAndClaim(state, o.id, n, k.slot, round, { maker: n, issuedBy: o.members[0].name });
        if (r.ok) {
          crafted++;
          break;
        }
        if (r.shortage) shortageSeen = true;
      }
      if (crafted) break;
    }
    if (crafted) {
      appendLog(o, `完工并签发领用${crafted}件，当前余银${o.treasury.silver}两`);
      continue;
    }
    if (shortageSeen) {
      appendLog(o, `部分器物缺料或缺银，已记缺口账单，暂不造物`);
    }

    // 7. 备齐者自动集结出队（仍保留留守护卫）
    const readyTeam = present.filter(
      (n) => !sheets[n]?.onGuard && !sheets[n]?.injured && o.kit.every((k) => hasActiveVoucherFor(o, n, k.slot, state.items, sheets))
    );
    if (readyTeam.length >= 2 && o.treasury.silver >= readyTeam.length) {
      dispatchOrder(
        state,
        {
          orderName: o.name,
          actorName: o.members[0].name,
          selectedMembers: readyTeam,
          mission: o.mission,
          destination: o.destination,
          risk: o.risk || 3,
          duration: 2,
        },
        round
      );
    }
  }
}

export function orderSupplyReport(o: Order) {
  const demand: Record<string, number> = {};
  let silverDemand = 0;
  for (const s of o.shortages) {
    silverDemand += s.silverDeficit;
    for (const m of s.materials) demand[m.name] = (demand[m.name] || 0) + m.deficit;
  }
  return {
    orderId: o.id,
    name: o.name,
    base: o.base,
    silver: o.treasury.silver,
    materials: { ...o.treasury.materials },
    silverDemand,
    materialDemand: demand,
    shortages: o.shortages,
    recentExpenses: o.ledger.filter((e) => e.silverDelta < 0 || Object.values(e.materialDeltas).some((v) => v < 0)).slice(-10),
  };
}

export function orderLedgerSummary(o: Order, items: GameItem[], sheets: Cards) {
  const synced = syncCraftEquipment(items, sheets, "");
  const vouchers = o.vouchers;
  const activeVouchers = vouchers.filter((v) => v.status === "issued" || v.status === "claimed");
  const lostCount = vouchers.filter((v) => v.status === "lost").length;
  const transferredCount = vouchers.filter((v) => v.status === "transferred").length;
  const revokedCount = vouchers.filter((v) => v.status === "revoked").length;
  const physicalCount = synced.filter((i) => i.craft?.id?.startsWith(o.id + "/")).length;
  const wornCount = activeVouchers.filter((v) => {
    const it = synced.find((i) => i.craft?.id === v.craftId);
    return it && it.owner === v.issuedTo && it.equipped && !it.damaged && (it.craft?.durability ?? 0) > 0;
  }).length;
  const spentSilver = o.ledger.filter((e) => e.silverDelta < 0).reduce((s, e) => s + Math.abs(e.silverDelta), 0);
  const spentMaterials: Record<string, number> = {};
  for (const e of o.ledger) {
    for (const [k, v] of Object.entries(e.materialDeltas)) {
      if (v < 0) spentMaterials[k] = (spentMaterials[k] || 0) + Math.abs(v);
    }
  }
  const anomalies = activeVouchers
    .filter((v) => {
      const it = synced.find((i) => i.craft?.id === v.craftId);
      return !it || it.owner !== v.issuedTo;
    })
    .map((v) => `${v.id}:${v.itemName}(${v.issuedTo})账物不符`);
  return {
    issuedCount: vouchers.length,
    activeCount: activeVouchers.length,
    claimedCount: vouchers.filter((v) => v.status === "claimed").length,
    lostCount,
    transferredCount,
    revokedCount,
    physicalCount,
    wornCount,
    spentSilver,
    spentMaterials,
    balanced: anomalies.length === 0,
    anomalies,
  };
}

export function hearOrderRumor(
  o: Order,
  who: string,
  _sheets: Cards,
  opts: { hasClue?: boolean } = {}
): { kind: "none"; text: string } {
  // 严禁任何「得来全不费工夫」：点打听绝不凭空下发规模、真实门人姓名或隐藏据点坐标。
  // 据点、门人与规模只能经真实相遇、亲历事件、商路/传闻线索与剧情证据逐条拼凑。
  if (!opts.hasClue) return { kind: "none", text: "" };
  return { kind: "none", text: "" };
}

export function hasFactionClue(input: {
  order?: Order;
  factionName: string;
  playerName: string;
  knownNames: string[];
  events?: Array<{ who?: string[]; line?: string }>;
  facts?: Array<{ text?: string }>;
  playerPlace?: string;
}): boolean {
  const { order, factionName, playerName, knownNames, events, facts, playerPlace } = input;
  if (facts && facts.some((f) => String(f?.text || "").trim().length > 0)) return true;
  if (order) {
    if (order.sites.some((s) => s.status === "active" && (s.discoveredBy.includes(playerName) || s.discoveredBy.includes("*")) && (!playerPlace || s.name === playerPlace))) return true;
    const memberSet = new Set(order.members.map((m) => m.name));
    if (knownNames.some((n) => n !== playerName && memberSet.has(n))) return true;
    if ((order.rumoredMembers[playerName] || []).length > 0) return true;
  }
  if (events && events.some((e) => String(e?.line || "").includes(factionName))) return true;
  return false;
}

export function orderPublicView(
  o: Order,
  ctx: {
    inside: boolean;
    local: boolean;
    playerName: string;
    sheets: Cards;
    items: GameItem[];
    playerPlace?: string;
    inJourney?: boolean;
    knownNames?: string[];
  }
) {
  const names = activeMemberNames(o, ctx.sheets);
  const aliveNames = names.filter((n) => !ctx.sheets[n]?.dead);
  const visibleSites = knownSitesForPlayer(o, ctx.playerName, ctx.inside);
  const visibleBase = visibleSites.find((s) => s.kind === "main")?.name || visibleSites[0]?.name || "";
  const atSite = visibleSites.find((s) => !ctx.inJourney && ctx.playerPlace && s.name === ctx.playerPlace) || null;
  const hostsHere = atSite
    ? aliveNames.filter((n) => cardLocation(ctx.sheets[n]) === atSite.name)
    : [];
  // 冰山理论：仅凭已听说/内部身份得知传闻规模，绝不向外部泄露精确人数
  const heardScale = ctx.inside || o.rumorHeardBy.includes(ctx.playerName);
  const scale = heardScale ? rumorScaleOf(aliveNames.length) : { tier: "unknown" as OrderRumorTier, label: "未详" };
  // 仅显示玩家真正认识的真人（姓名 + 职位）
  const knownSet = new Set([...(ctx.knownNames || []), ...(o.rumoredMembers[ctx.playerName] || []), ...hostsHere]);
  const knownPeople = aliveNames
    .filter((n) => ctx.inside || knownSet.has(n))
    .map((n) => {
      const s = ctx.sheets[n] || {};
      const roleTag = s.orderLeader ? "首领" : s.orderRole === "steward" ? "管事" : s.orderRole === "artisan" ? "匠师" : s.orderRole === "guard" ? "把守" : "";
      const rank = String(s.rank || o.ranks[0] || "");
      return {
        name: n,
        rank,
        roleLabel: [roleTag, rank].filter(Boolean).join(" · ") || "门人",
      };
    });

  const base = {
    id: o.id,
    name: o.name,
    /** 冰山原则：未发现据点时绝不泄露后台 base 名称 */
    base: visibleBase,
    sitesKnown: visibleSites.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      purpose: s.purpose,
      guardCount: ctx.inside ? s.guards.filter((g) => !ctx.sheets[g]?.dead).length : null,
      here: Boolean(!ctx.inJourney && ctx.playerPlace && s.name === ctx.playerPlace),
    })),
    canNegotiateHere: Boolean(atSite && hostsHere.length > 0 && !ctx.inside),
    negotiateSite: atSite?.name || "",
    hostsHere: atSite ? hostsHere.slice(0, 4) : [],
    creed: o.creed,
    style: o.style || "",
    ranks: ctx.inside ? o.ranks : [],
    phase: ctx.inside ? o.phase : "",
    /** 冰山：门外绝不返回精确人数，只返回传闻规模 */
    memberCount: ctx.inside ? aliveNames.length : null,
    sizeTier: scale.tier,
    sizeRumor: scale.label,
    knownPeople,
    recruitPolicy: {
      minRealm: o.recruitPolicy.minRealm,
      requiredSkill: o.recruitPolicy.requiredSkill,
      openRecruit: o.recruitPolicy.openRecruit,
    },
    news: ctx.inside || ctx.local ? o.log.at(-1) || "" : "",
    inside: ctx.inside,
    team: ctx.inside ? o.team : [],
  };
  if (!ctx.inside) return base;

  const members = names.map((n) => {
    const s = ctx.sheets[n] || {};
    const rankIdx = Math.max(0, o.ranks.indexOf(s.rank));
    const gear = o.kit.map((k) => {
      const v = o.vouchers.filter((x) => x.issuedTo === n && x.slot === k.slot).at(-1);
      return {
        slot: k.slot,
        itemName: k.name,
        status: v?.status || "missing",
        voucherId: v?.id,
        ready: hasActiveVoucherFor(o, n, k.slot, ctx.items, ctx.sheets),
      };
    });
    return {
      name: n,
      realm: s.powerPanel?.realm || s.realm || "",
      rank: s.rank || o.ranks[0],
      role: s.orderRole || "field",
      onGuard: Boolean(s.onGuard),
      leader: Boolean(s.orderLeader),
      dead: Boolean(s.dead),
      injured: Boolean(s.injured),
      location: cardLocation(s),
      merit: Math.max(0, Math.trunc(Number(s.merit) || 0)),
      nextRankAt: o.rankThresholds[rankIdx + 1] ?? null,
      gear,
    };
  });
  return {
    ...base,
    ambition: o.ambition,
    mission: o.mission,
    destination: o.destination,
    treasury: o.treasury,
    shortages: o.shortages,
    members,
    candidates: o.candidates,
    applications: o.applications.slice(-10),
    vouchers: o.vouchers.slice(-40),
    ledger: o.ledger.slice(-20),
    ledgerSummary: orderLedgerSummary(o, ctx.items, ctx.sheets),
    supplyReport: orderSupplyReport(o),
    expedition: o.expedition || null,
    history: o.history.slice(-5),
    meetings: o.meetings.slice(-6),
    canRecall: o.phase === "在外" || o.phase === "交锋",
    canDispatch: o.phase === "归驻" || o.phase === "筹备",
    kit: o.kit,
  };
}

export function orderNarrativeLines(
  orders: Order[] | undefined,
  ctx: { place: string; words: string; playerName: string; myFactions?: MyFaction[]; sheets: Cards; items: GameItem[] }
): string[] {
  if (!orders?.length) return [];
  const out: string[] = [];
  for (const o of orders) {
    const inside = Boolean(ctx.myFactions?.some((f) => f.name === o.name));
    const visSites = knownSitesForPlayer(o, ctx.playerName, inside);
    const local = visSites.some((s) => s.name === ctx.place) || (inside && o.destination === ctx.place);
    const mentioned = ctx.words.includes(o.name) || activeMemberNames(o, ctx.sheets).some((m) => ctx.words.includes(m));
    if (!inside && !local && !mentioned) continue;
    const siteText = visSites.length ? `已知据点：${visSites.map((s) => s.name).join("、")}` : "据点未详";
    if (inside) {
      const supply = o.shortages.length ? "缺料" : "物料齐整";
      out.push([o.name, siteText, o.phase, supply, "库银" + o.treasury.silver + "两"].join("；"));
    } else {
      out.push([o.name, siteText].join("；"));
    }
  }
  return out;
}

export const designOrder =
  "只返回一个 JSON 对象，按玩家构想自由创作全新组织（可以是宗门、匪帮、行会、镖局、学塾、医馆或任何组织，仅受邀者可复用现有人名，其他人须新建）。" +
  "结构 {name,base?,plannedSite?,creed,style,ambition,ranks,rankThresholds,mission,destination,risk,kit,recruitPolicy,treasury,members,candidate,candidates}。" +
  "允许先有势力而无已建据点：若暂未落成总舵，请将 base 省略并填写 plannedSite:{name,kind:'main',purpose,costSilver,costMaterials,buildRounds}，后端将按时机耗料真实建起。" +
  "creed 须逐字保留给定门规，style 是行事风格，ambition 是首领真实野心，mission 是眼下围绕野心采取的具体行动，destination 是目的地，risk 为 1 到 10 的整数。" +
  "ranks 为从低到高 3 至 9 个职名；rankThresholds 为同长度递增整数数组（首位 0）。" +
  "kit 是每人制式装备数组（可空，至多 2 项），每项 {name,slot,kind,materials,labor,work}，slot 只许 accessory 或 held，每槽至多一件，kind 为 token/weapon/tool/other，materials 为原料对象如 {\"玄铁\":1}，labor 为工钱整数，work 为工期。" +
  "recruitPolicy 为可执行招人门槛 {minRealm?,requiredSkill?,maxMembers?,openRecruit?,note?}。" +
  "treasury 为初始预算 {silver,materials,source}，必须写明资金与工料真实来源，禁止无来源凭空造物。" +
  "members 为 7 至 24 名各不相同的真实人物，禁止全部复制粘贴相同的 skill 或 motive；每人 {name,realm,skill,motive,role,age,gender,preference,consent}。每人独立考虑是否接受全部门规，明确同意才填 consent:true，拒绝填 false，不能擅代受邀者同意。creed 写明门规，允许狂暴门派、敌视女角、见人就砍及只收战斗好手。可附 region、town、vacancies(0至3)、specialBuilding、artName、garment、dish、toolName、weaponName；按地形和技艺取名。role 为 leader/guard/artisan/steward/field 之一，首位必须为 leader，至少安排 1 到 2 位 guard 留守。" +
  "另给符合或不符合招人理念的 candidate 及可选 candidates 数组（体现真实考核筛选）。";
