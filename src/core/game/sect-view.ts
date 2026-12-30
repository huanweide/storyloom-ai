import { violated } from "./sect-law";
import { activeGateBattle } from "./sect-location";
import type { Order } from "./orders";
import { recipes, shortfall, orderPrice } from "./sect-petition";
import { defenders, standingOf } from "./sect-gate";
import { emblemOf, atHome, living, type SectWorld } from "./sect-state";

export function sectView(w: SectWorld, o: Order, safe: (s?: string) => boolean) {
  const s = o.society;
  if (!s) return;
  const inside = living(w.sheets[w.me]) && w.sheets[w.me].orderId === o.id;
  const here = !!o.base && w.ext.places?.current === o.base && !w.ext.journey;
  const found = o.sites.some(
    (x) =>
      x.name === o.base &&
      x.status === "active" &&
      (x.discoveredBy.includes(w.me) || x.discoveredBy.includes("*")),
  );
  const trial = s.cases.find((c) => c.actor === w.me && c.stage === "question");
  const accused = trial ? { rule: trial.rule, answered: !!trial.answer } : undefined;
  if (!here && !found && !inside && !trial) return;
  const union = s.union;
  const agreement = union?.stage === "unified" ? "共约通行" : union?.stage;
  const shown = (here || inside) && safe(s.region);
  const meeting = inside && s.motion && atHome(w, o).includes(w.me) ? s.motion : undefined;
  const evidence =
    inside && here
      ? (w.ext.npcEvents || [])
          .filter(
            (e) =>
              e.who[0] !== w.me &&
              w.sheets[e.who[0]]?.orderId === o.id &&
              e.knownBy.includes(w.me) &&
              !s.checked.includes(e.id) &&
              safe(e.line) &&
              violated(w, o, e),
          )
          .slice(-5)
          .map((e) => ({ id: e.id, line: e.line }))
      : [];
  return {
    emblem: emblemOf(o.name, s.emblem),
    reputation: standingOf(o),
    fallen: !!s.fallen,
    petitions: inside
      ? (s.petitions || [])
          .filter((p) => safe(p.name))
          .filter((p, i, all) => p.by === w.me || i >= all.length - 8)
          .map((p) => ({
            name: p.name,
            kind: p.kind,
            mine: p.by === w.me,
            stage: p.stage,
            result: p.result&&safe(p.result)?p.result:undefined,
            brief:p.by===w.me&&safe(p.design?.brief)?p.design?.brief:undefined,
            price:p.by===w.me&&p.design&&p.stage==="待料"?orderPrice(p):undefined,
            maker:p.madeBy&&safe(p.madeBy)?p.madeBy:undefined,
          }))
      : [],
    myPetition: inside
      ? s.petitions?.find((x) => x.by === w.me && (x.stage === "待料" || x.stage === "试制"))?.stage
      : undefined,
    vault: inside && s.vault?.[0] && safe(s.vault[0].name) ? s.vault[0].name : undefined,
    minutes: inside
      ? s.minutes?.slice(-4).map((m) => ({
          proposal: safe(m.proposal) ? m.proposal : "堂议",
          decision: m.decision,
          round: m.round,
        }))
      : undefined,
    entry: here && found && !inside,
    targets:
      here && found && !inside
        ? defenders(w, o).filter(
            (n) =>
              safe(n) &&
              w.ext.acquaintances?.some(
                (a) => (a.a === n && a.b === w.me) || (a.a === w.me && a.b === n),
              ),
          )
        : [],
    quote: inside && here ? shortfall(o, w.me)?.total : undefined,
    manuals: inside && here ? s.manuals?.filter((m) => safe(m.name)).map((m) => m.name) : undefined,
    costs: here && inside ? Object.entries(recipes).map(([kind, r]) => ({ kind, label: r.label })) : [],
    fighting: !!activeGateBattle(w, o),
    evidence,
    canVisit: found && !here && !w.ext.journey && !!w.ext.places?.current,
    passage: inside && here ? s.charters?.find((p) => p !== o.base) : undefined,
    manages:
      inside && here && (w.sheets[w.me].orderLeader === true || w.sheets[w.me].orderRole === "steward"),
    here,
    inside,
    accused,
    region: shown ? s.region : undefined,
    town: here && safe(s.town) ? s.town : undefined,
    agreement: here || inside ? agreement : undefined,
    rules: inside || here ? s.rules.filter(safe) : [],
    buildings:
      (here || inside) && !s.fallen
        ? s.buildings
            .filter(
              (b) =>
                safe(b.name) &&
                safe(b.use) &&
                (inside || !["room", "library", "store"].includes(b.kind)),
            )
            .map((b) => ({
              name: b.name,
              kind: b.kind,
              state: b.state,
              use: b.use,
              improvement: b.improvement,
            }))
        : [],
    motion: meeting && {
      subject: meeting.subject,
      proposal: safe(meeting.proposal) ? meeting.proposal : "待议",
    },
    news: inside ? s.news.filter(safe).slice(-3) : [],
    trade: inside || here ? s.market.status : undefined,
    arts: inside && s.lineage.manuscript && safe(s.lineage.art) ? s.lineage.art : undefined,
    cash: inside ? (o.silver < s.market.reserve ? "拮据" : o.silver < 30 ? "够用" : "宽裕") : undefined,
  };
}
