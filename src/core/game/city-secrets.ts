import {
  findLink,
  linkKey,
  type BondKind,
  type ContactLink,
} from "./world-contacts";
type R = Record<string, any>;
export type CityThread = {
  anchor: string;
  bond: BondKind;
  motive: string;
  day: number;
  clue?: string;
  wrong?: string;
  observed?: boolean;
};
export type Secret = {
  name: string;
  owner: string;
  truth: string;
  round: number;
  city?: CityThread;
};
export function readSecrets(raw: unknown): Secret[] {
  const a = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
  if (a == null) return [];
  if (!Array.isArray(a)) throw Error("原有暗线格式不完整，请先保留原档");
  return a;
}
const alive = (s?: R) =>
  !!s && !s.isPlayer && !s.dead && !s.relationState?.dead && s.alive !== false;
const adult = (s: R) =>
  Number(String(s.ageYears ?? s.age).replace(/岁$/, "")) >= 18;
const bonded = (n: string, links: ContactLink[], s: R) =>
  Boolean(
    s.spouse ||
    s.partner ||
    s.relationState?.spouse ||
    links.some(
      (l) =>
        (l.a === n || l.b === n) && ["lover", "spouse"].includes(l.bond || ""),
    ),
  );
const labels: Partial<Record<BondKind, string>> = {
  lover: "恋人",
  ally: "旧盟友",
  peer: "同门",
  rival: "对手",
  comrade: "旧日同袍",
  sworn: "结义故交",
  enemy: "仇敌",
};
const text = (n: string, a: string, b: BondKind) =>
  n + "和" + a + "是" + labels[b];
export function addThread(
  ledger: Secret[],
  name: string,
  sheets: R,
  ext: R,
  me: string,
  day: number,
  round: number,
) {
  const sh = sheets[name];
  if (
    !alive(sh) ||
    sh.origin !== "town-resident" ||
    !sh.streetId ||
    name === me ||
    sh.cityStory ||
    sh.cityKnown?.length ||
    ledger.some((l) => l?.city && l.owner === name)
  )
    return false;
  const links: ContactLink[] = ext.links || [];
  const scores = new Map<string, number>();
  const seed = (Number(sh.streetSeed) || day) >>> 0;
  const weight = (n: string) =>
    (Array.from(n).reduce(
      (a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0,
      seed,
    ) %
      100) /
    100;
  function add(n: string, w: number) {
    if (
      n &&
      n !== name &&
      n !== me &&
      Object.hasOwn(sheets, n) &&
      alive(sheets[n]) &&
      !sheets[n].imprisoned &&
      !sheets[n].relationState?.imprisoned &&
      !(ext.townVisit?.estate?.dead || []).includes(n) &&
      !findLink(links, n, name) &&
      !ledger.some((t) => t.city?.anchor === n && t.owner === name)
    )
      scores.set(n, Math.max(scores.get(n) || 0, w + weight(n)));
  }
  for (const l of links) {
    if (l.status !== "accepted" || (l.a !== me && l.b !== me)) continue;
    add(
      l.a === me ? l.b : l.a,
      l.bond === "sworn"
        ? 12
        : l.bond === "kin"
          ? 10
          : l.bond === "comrade"
            ? 9
            : 6,
    );
  }
  for (const n of ext.partyMembers || []) add(n, 8);
  for (const e of (ext.npcEvents || []).slice(-8))
    if (e.knownBy?.includes(me)) for (const n of e.who || []) add(n, 5);
  for (const n of Object.keys(sheets))
    if (!sheets[n]?.arrival && sheets[n]?.origin !== "town-resident") add(n, 2);
  const times = (n: string) =>
    ledger.filter((t) => t.city?.anchor === n).length;
  const anchor = [...scores].sort(
    (a, b) => b[1] - times(b[0]) * 5 - (a[1] - times(a[0]) * 5),
  )[0]?.[0];
  if (!anchor || times(anchor) >= 3) return false;
  if ((scores.get(anchor) || 0) < 4 && seed % 3 !== 0) return false;
  const personal = findLink(links, me, anchor);
  const romance =
    !(ext.townVisit?.estate?.couples || []).some(
      (pair: string[]) => pair.includes(anchor) || pair.includes(name),
    ) &&
    adult(sh) &&
    adult(sheets[anchor]) &&
    !bonded(anchor, links, sheets[anchor]) &&
    !bonded(name, links, sh) &&
    !ledger.some(
      (t) =>
        t.city?.bond === "lover" &&
        [t.owner, t.city.anchor].some((n) => n === anchor || n === name),
    ) &&
    !["kin", "lover", "spouse"].includes(personal?.bond || "") &&
    (personal?.bond === "sworn" || seed % 5 === 1);
  const bond: BondKind = romance
    ? "lover"
    : (["peer", "ally", "rival", "comrade"] as const)[seed % 4];
  ledger.push({
    owner: name,
    name: "故交·" + sh.streetId,
    truth: text(name, anchor, bond),
    round,
    city: { anchor, bond, day, motive: "" },
  });
  return true;
}
// 证实前不把任何一端写进公开关系图，也不替两人开通传音。
export function discover(
  t: Secret,
  sheets: R,
  links: ContactLink[],
  round: number,
) {
  const c = t.city;
  if (!c || !alive(sheets[t.owner]) || !alive(sheets[c.anchor])) return "";
  const [a, b] = [t.owner, c.anchor].sort();
  const present = findLink(links, a, b);
  if (present && present.bond !== c.bond) return "";
  if (!present) {
    if (
      c.bond === "lover" &&
      (bonded(a, links, sheets[a]) || bonded(b, links, sheets[b]))
    )
      return "";
    links.push({
      id: linkKey(a, b),
      a,
      b,
      bond: c.bond,
      origin: "story",
      requestedBy: t.owner,
      status: "accepted",
      round,
      ticket: "传音符",
    });
  }
  return text(t.owner, c.anchor, c.bond);
}
