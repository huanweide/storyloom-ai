import { attireOfSheetGendered } from "./attire";
import { BROTHEL_PEOPLE, isBrothelBanned } from "./brothel";
import { streetAlive } from "./town-residents";
import { PERIODS_PER_DAY, normalizeClock } from "./world-clock";
import { appendEvent } from "./world-memory";
import type { RainState } from "./rain-house";

const adornments = new Map([
  ["簪", "白玉素簪"],
  ["绳", "朱绳发带"],
  ["花", "绢制海棠"],
  ["玉", "青玉耳坠"],
]);
export function courtStep(s: RainState, b: Record<string, string>) {
  const { me, ext, sheets } = s;
  const actor = sheets[me],
    visit = ext.townVisit,
    mirror = b.op === "adorn";
  if (!actor || !visit || visit.venue !== "brothel" || visit.room !== (mirror ? "bath" : "room"))
    throw Error("请回到原来的房间。");
  if (ext.brothel && isBrothelBanned(ext.brothel, s.round)) throw Error("暂不能在楼内办事。");
  const career = (actor.rainCareer ??= {});
  const note = (line: string, who = me) => {
    const people = who === me ? [me] : [me, who];
    ext.npcEvents = appendEvent(ext.npcEvents, {
      kind: "deed",
      line,
      who: people,
      knownBy: people,
      round: s.round,
      weight: "notable",
      turnId: null,
      source: "panel",
      action: "rain:" + b.op,
      target: who,
      outcome: line.slice(0, 75),
    });
    return line;
  };
  if (mirror) {
    const name = adornments.get(b.id);
    if (!name) throw Error("镜台上找不到这件配饰。");
    const attire = attireOfSheetGendered(actor);
    if (attire.worn.accessory?.name === name) return "已经戴着" + name;
    if (attire.worn.accessory?.itemId) throw Error("请先在衣装中收好身上的配饰。");
    actor.attire = {
      ...actor.attire,
      ...attire,
      worn: { ...attire.worn, accessory: { name, state: "worn", slot: "accessory" } },
    };
    return note(me + "在听雨楼镜前戴上了" + name + "。");
  }
  const clock = normalizeClock(ext.clock),
    now = clock.day * PERIODS_PER_DAY + clock.period;
  const letter = career.letter;
  const alive = (n: string) => n !== me && Object.hasOwn(sheets, n) && streetAlive(sheets[n]);
  if (b.op === "postLetter") {
    if (letter?.status === "sent") throw Error("上封信还在路上。");
    if (!BROTHEL_PEOPLE.some((x) => x.name === b.name) || !alive(b.name) || !b.text?.trim())
      throw Error("请选一位可收信的人，写上要说的话。");
    career.letter = { to: b.name, text: b.text.trim().slice(0, 240), status: "sent", sentAt: now };
    return note(me + "托人捎了一封信给" + b.name + "，还未送达。");
  }
  if (!letter || letter.status !== "sent") throw Error("没有待送的信。");
  if (now <= letter.sentAt) throw Error("送信人还没回来，下个时段再问。");
  if (!alive(letter.to)) {
    letter.status = "returned";
    return note("送信人没找到收信人，原信已退回。");
  }
  letter.status = "delivered";
  return note(letter.to + "收到" + me + "的信「" + letter.text + "」。", letter.to);
}
