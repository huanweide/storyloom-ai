import { levelOf, type RelationMap } from "./relation-ledger";
import { townPossessions } from "./city-property";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "./state-write";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import { visitView, visitTime } from "./town-visit";
import { publicVisit } from "./night-story-server";
import { personNote, writeCityCards } from "./city-life";
import { remember } from "./inn-life";
import { appendEvent } from "./world-memory";
import { readSecrets, discover, addThread } from "./city-secrets";
import { seedCityRelics, mentionedRelic, cityRelicById, transferCityRelic } from "./city-relic";
import { directCity } from "./city-director";
import { applyTownDeal } from "./closing-negotiation";
import { bodyActionBlock } from "./body-state";
import type { GameItem } from "./types";

type Row = Record<string, any>;
const clean = (x: unknown, n = 60) =>
  typeof x === "string" ? x.trim().slice(0, n) : "";
const conflict = () => new Error("现场有了变化，请重新查看人物。");
const moving = new Set(["cityTalk", "cityTake", "cityShow", "cityReturn"]);
export const meetingOp = (op: string) =>
  moving.has(op) || op === "cityNext" || op === "cityImprovise";
export async function cityMeeting(b: Row, signal: AbortSignal) {
  const sessionId = String(b.sessionId);
  return stateWriter.exclusive("session:" + sessionId, async () => {
    const row = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        status: true,
        updatedAt: true,
        extensions: true,
        currentRound: true,
        saga: {
          select: {
            id: true,
            updatedAt: true,
            playAsName: true,
            relations: true,
            characterSheets: true,
            secretLedger: true,
            sourceSnapshot: true,
          },
        },
        states: {
          take: 1,
          orderBy: { round: "desc" },
          select: { id: true, items: true, narrative: true },
        },
      },
    });
    const saga = row?.saga,
      st = row?.states[0];
    if (!saga || !st || !row || row.status !== "active")
      throw Error("请在当前正在进行的章节中相遇");
    const ext = parseExtensions(row.extensions),
      me = saga.playAsName || "主角";
    const sheets = (saga.characterSheets || {}) as Row,
      items = (Array.isArray(st.items)
        ? st.items
        : []) as unknown as GameItem[];
    const actionType=b.op==="cityTalk"?"speech":moving.has(b.op)?"hand":"custom";
    const reason=bodyActionBlock(sheets[me],{actionType});
    if(reason)throw Error(reason);
    const view = visitView(ext, me, sheets),
      { v, clock } = view,
      prior = v.night.scene;
    if (ext.journey) throw Error("请先抵达城镇");
    if (v.revision !== b.revision || (prior && prior.seed !== "cityTalk"))
      throw conflict();
    const actor = prior?.guest || clean(b.target),
      s = sheets[actor];
    if (
      !actor ||
      actor === me ||
      !Object.hasOwn(sheets, actor) ||
      !s ||
      !view.people.includes(actor) ||
      view.sleeping.includes(actor) ||
      view.entry.outside ||
      view.entry.infiltrated ||
      s.dead ||
      s.imprisoned ||
      s.relationState?.imprisoned ||
      s.relationState?.dead ||
      s.alive === false
    )
      throw Error("只能与眼前清醒的人互动");
    if (prior && !prior.choices.length) throw Error("对方已经离开，请结束交谈");
    if (prior && moving.has(b.op)) throw Error("请先结束上一段交谈");
    const ledger = readSecrets(saga.secretLedger),
      links = [...(ext.links || [])],
      d = clock.day,
      round = row.currentRound;
    const relations = { ...((saga.relations || {}) as unknown as RelationMap) };
    const first = s.origin === "town-resident" && !s.cityStory;
    if (first && b.op === "cityTalk")
      addThread(ledger, actor, sheets, ext, me, d, round);
    let secret = ledger.find((t) => t.city && t.owner === actor);
    const relic = cityRelicById(items, s.cityRelicId);
    const social: string[] = [],
      known = new Set([actor, me]);
    let msg = "",
      delta = 0,
      personal = false,
      itemChanged = false,
      important = false;
    let brothelNext: unknown = undefined;
    function confirm(truth: (typeof ledger)[number]) {
      const kin = truth.city?.anchor;
      if (!kin || [kin, truth.owner].some((n) => v.estate.dead.includes(n)))
        return "";
      if (
        truth.city?.bond === "lover" &&
        v.estate.couples.some(
          (pair) => pair.includes(kin) || pair.includes(truth.owner),
        )
      )
        return "";
      const fact = discover(truth, sheets, links, round);
      if (!fact) return "";
      important = true;
      if (truth.owner !== actor) social.push(truth.owner);
      ledger.splice(ledger.indexOf(truth), 1);
      const peer = truth.city!.anchor;
      if (peer !== actor) social.push(peer);
      for (const [n, k] of [
        [peer, truth.owner],
        [truth.owner, peer],
      ]) {
        const card = sheets[n];
        card.cityKnown = [
          ...new Set([
            ...(Array.isArray(card.cityKnown) ? card.cityKnown : []),
            fact,
          ]),
        ].slice(-16);
        card.cityRelations = [
          ...new Set([
            ...(Array.isArray(card.cityRelations) ? card.cityRelations : []),
            fact,
          ]),
        ];
        personNote(v.city, n, d, fact, 0, true);
        const rec = v.city.people[n];
        if (rec)
          rec.ties[k] =
            truth.city?.bond === "rival"
              ? Math.min(-1, rec.ties[k] || 0)
              : Math.max(rec.ties[k] || 0, 2);
      }
      return fact;
    }
    if (b.op === "cityTake" || b.op === "cityReturn") {
      const take = b.op === "cityTake";
      if (
        !relic ||
        relic.hidden ||
        relic.cityRelic.id !== b.relic ||
        relic.owner !== (take ? actor : me) ||
        relic.cityRelic.originId !== s.streetId
      )
        throw Error("没有可交割的原物");
      if (take && v.city.people[actor]?.help === d)
        throw Error("对方已有防备，今天不能再试");
      const pass =
        !take ||
        Math.random() <
          Math.max(0.12, 0.62 - v.hot * 0.08 - (v.inn.wine || 0) * 0.05);
      if (pass) {
        if (
          !transferCityRelic(
            items,
            relic.cityRelic.id,
            take ? actor : me,
            take ? me : actor,
            round,
          )
        )
          throw conflict();
        itemChanged = true;
      }
      if (take) {
        v.hot += pass ? 1 : 2;
        delta = -3;
        msg = pass
          ? "你从" + actor + "手里夺走了" + relic.name + "。"
          : actor + "护住了" + relic.name + "，认出了你。";
        if (secret?.city) secret.city.wrong = msg;
        if (v.city.people[actor]) {
          const who = v.city.people[actor];
          who.help = d;
          who.wrong = { day: d, note: msg };
          who.needs.risk = 85;
        }
      } else {
        msg = "你把" + relic.name + "归还给了" + actor + "。";
        delta = 1;
        if (secret?.city && secret.city.wrong)
          secret.city.wrong = (secret.city.wrong + " " + msg).slice(-155);
      }
      important = true;
    } else if (b.op === "cityShow") {
      const item = cityRelicById(items, clean(b.relic, 90));
      if (!item || item.hidden || item.owner !== me)
        throw Error("你手中并没有这件原物");
      const truth = ledger.find(
        (t) =>
          t.city?.anchor === actor &&
          sheets[t.owner]?.cityRelicId === item.cityRelic.id &&
          sheets[t.owner]?.streetId === item.cityRelic.originId,
      );
      const fact = truth ? confirm(truth) : "";
      msg = actor + "看过" + item.name + "，没能确认它的来历。";
      if (fact && truth) {
        const harmed = !!(
          truth.city?.wrong || v.city.people[truth.owner]?.wrong
        );
        msg =
          actor +
          "认出" +
          item.name +
          "上的记号，承认" +
          fact +
          "。" +
          (harmed ? "对方开始追问你是怎么拿到的。" : "");
        delta = harmed ? -2 : 1;
        important = true;
        if (harmed && v.city.people[actor])
          v.city.people[actor].needs.risk = 85;
      }
    } else {
      const intent =
        b.op === "cityNext" && prior && Number.isInteger(b.index)
          ? prior.choices[b.index]
          : b.op === "cityImprovise" && prior
            ? clean(b.custom, 280)
            : b.op === "cityTalk" && !prior
              ? clean(b.custom, 280) || "我走近，听听对方想说什么。"
              : "";
      if (!intent) throw conflict();
      const blocked=bodyActionBlock(sheets[me],{actionType:"custom",actionText:intent});
      if(blocked)throw Error(blocked);
      // 亲近的旧识可在事后传话。尚未见到当事人、敌对或身陷囹圄时不提前揭示。
      let testimony = "";
      const trust =
        v.inn.people[actor]?.trust ?? v.city.people[actor]?.trust ?? 0;
      if (!prior && b.confide === true && trust >= 3 && secret && !first) {
        const fact = confirm(secret);
        if (fact) {
          testimony = actor + "自愿告诉你，" + fact + "。";
          secret = undefined;
        }
      }
      let confronted = false;
      if (!prior && !testimony) {
        const report = ledger.find((t) => {
          const victim = sheets[t.owner],
            wrong = v.city.people[t.owner]?.wrong;
          if (
            !wrong ||
            t.city?.anchor !== actor ||
            !victim ||
            victim.imprisoned ||
            victim.relationState?.imprisoned
          )
            return false;
          if (
            !["lover", "ally", "comrade", "sworn", "peer"].includes(t.city.bond)
          )
            return false;
          return (
            d - wrong.day >= 1 + ((Number(victim.streetSeed || 0) >>> 0) % 3)
          );
        });
        if (report) {
          const fact = confirm(report);
          if (fact) {
            const incident =
              report.city?.wrong ||
              v.city.people[report.owner]?.wrong?.note ||
              "";
            testimony =
              fact +
              "。" +
              report.owner +
              "已经托人告诉" +
              actor +
              "：" +
              incident;
            confronted = true;
            v.city.people[actor].needs.risk = 85;
          }
        }
      }
      const story = clean(saga.sourceSnapshot, 260);
      const current = await directCity({
        actor,
        me,
        intent,
        view,
        ext,
        sheet: s,
        items,
        secret,
        first,
        signal,
        standing: levelOf(relations, actor),
        story,
        narrative: clean(st.narrative.slice(-350), 350),
        proof: testimony || clean(s.cityKnown?.at(-1), 110),
      });
      if (signal.aborted) throw Error("已取消");
      if (first) {
        if (current.past)
          s.profile =
            s.bio =
            s.background =
              [s.background || s.profile, current.past]
                .filter(Boolean)
                .join(" ")
                .slice(-360);
        if (current.personality) s.personality = current.personality;
        if (current.voice) s.voice = s.speech = current.voice;
        if (current.goal) s.cares = current.goal;
        s.cityStory = { day: d, round };
        if (secret?.city) secret.city.motive = current.motive;
        const mentioned=mentionedRelic(current.text,current.relic,sheets);
        if(mentioned)itemChanged=seedCityRelics(items,sheets,round,[actor],mentioned)>0;
      }
      let itinerary = "";
      if (current.next) {
        s.cityPlan = current.next;
        itinerary =
          "第" +
          current.next.day +
          "日白天去" +
          current.next.place +
          "，" +
          current.next.purpose;
        important = true;
      }
      let dealNote = "";
      if (current.deal?.accepted) {
        const applied = applyTownDeal({
          venue: v.venue,
          place: view.place,
          host: actor,
          me,
          day: d,
          round,
          deal: current.deal,
          ext,
          v,
        });
        v.jobs = applied.jobs;
        if (applied.brothel) brothelNext = applied.brothel;
        if (applied.jobLabel && !["pending", "checked"].includes(v.job)) {
          v.job = applied.jobLabel;
        }
        dealNote = applied.dealNote;
        important = true;
        if (current.deal.kind === "stay" || current.deal.kind === "hire") {
          v.closingStay = {
            venue: v.venue,
            day: d,
            period: clock.period,
            host: actor,
            reply: current.memory || current.text.slice(0, 100),
            dealTerms: current.deal.terms,
          };
        }
      }
      const scene = {
        title: current.title,
        text: current.text,
        choices: current.choices,
        step: 1 + (prior?.step || 0),
        seed: "cityTalk",
        guest: actor,
        history: [
          ...(prior?.history || []),
          ...(prior ? [prior.text] : []),
          intent,
        ].slice(-6),
        clue: [testimony, itinerary, dealNote].filter(Boolean).join("　").slice(0, 160),
        proposal: current.deal?.accepted ? "" : current.proposal,
      };
      v.night.scene = scene;
      const intentHint =
        intent && intent.length <= 60 && !current.memory.includes(intent.slice(0, 12)) && intent !== "我走近，听听对方想说什么。"
          ? `（${me}：${intent.slice(0, 36)}）`
          : "";
      msg =
        (testimony ? testimony + "。" : "") +
        current.memory +
        intentHint +
        (dealNote ? " · " + dealNote : "") +
        (itinerary ? " · " + itinerary : "");
      personal = true;
      delta = confronted
        ? -2
        : v.city.people[actor]?.last === d
          ? Math.min(0, current.attitude)
          : current.attitude;
    }
    personNote(v.city, actor, d, msg, delta, important || first);
    const r = v.city.people[actor];
    if (personal) {
      r.last = d;
      r.needs.attention = 0;
      r.needs.isolation = Math.max(0, r.needs.isolation - 18);
    }
    if (v.venue === "inn" || v.inn.people[actor]) {
      const old = v.inn.people[actor];
      remember(v.inn, actor, d, msg, old ? delta : r.trust);
      r.trust = v.inn.people[actor]?.trust ?? r.trust;
    }
    v.trail = [...v.trail, view.time + " · " + view.place + " · " + msg].slice(
      -24,
    );
    const tick = visitTime({ ...ext, townVisit: v }, 1);
    const changes: Record<string, any> = {
      ...tick,
      links,
      ...(brothelNext ? { brothel: brothelNext } : {}),
      npcEvents: appendEvent(ext.npcEvents, {
        line: view.place + " · " + msg,
        who: [me, actor, ...social],
        knownBy: [...known],
        round,
        kind: "panel",
        weight: important ? "notable" : "minor",
      }),
    };
    const next = visitView({ ...ext, ...changes }, me, sheets);
    if (
      personal &&
      v.night.scene &&
      (!next.v.night.scene ||
        !next.people.includes(actor) ||
        next.sleeping.includes(actor) ||
        next.entry.outside)
    ) {
      // 保留玩家已经付费生成的最后一段，收起失效选项。
      next.v.night.scene = { ...v.night.scene, choices: [], proposal: "" };
      msg += " 时辰变了，谈话暂歇。";
    }
    next.v.last = msg;
    changes.townVisit = next.v;
    writeCityCards(next, sheets);
    const self = sheets[me];
    if (self)
      self.cityMemory = [
        ...new Set([
          ...(Array.isArray(self.cityMemory) ? self.cityMemory : []),
          "第" + d + "日 · " + view.place + " · " + actor + " · " + msg,
        ]),
      ].slice(-24);
    if (s.origin !== "town-resident")
      s.cityMemory = [
        ...new Set([
          ...(Array.isArray(s.cityMemory) ? s.cityMemory : []),
          ...r.memory,
        ]),
      ].slice(-12);
    const bag = townPossessions(items, me, round, next.v.estate.deed);
    if (delta) {
      const change = delta * 2;
      relations[actor] = {
        level: Math.max(
          -100,
          Math.min(100, levelOf(relations, actor) + change),
        ),
        reason: msg.slice(0, 130),
      };
      const axes = s.relationState?.axes;
      if (axes && typeof axes.trust === "number")
        axes.trust = Math.max(0, Math.min(100, axes.trust + change));
    }
    const data = mergeExtensions(row.extensions, changes);
    await stateWriter.exclusive("saga:" + saga.id, () =>
      prisma.$transaction(async (tx) => {
        if (signal.aborted) throw Error("已取消");
        const a = await tx.gameSession.updateMany({
          where: {
            id: sessionId,
            updatedAt: row.updatedAt,
            currentRound: round,
            status: "active",
          },
          data: { extensions: data as any },
        });
        const c = await tx.gameSaga.updateMany({
          where: { id: saga.id, updatedAt: saga.updatedAt },
          data: {
            ...(delta ? { relations: relations as any } : {}),
            characterSheets: sheets as any,
            secretLedger: JSON.stringify(ledger),
          },
        });
        if (!a.count || !c.count) throw conflict();
        if (itemChanged || bag !== items)
          await tx.gameState.update({
            where: { id: st.id },
            data: { items: bag as any },
          });
      }),
    );
    return { ok: true, msg, visit: publicVisit(next, sheets, bag) };
  });
}
