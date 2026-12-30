type Row = Record<string, any>;
const penetrating = ["vaginal", "voluntary_sex", "cowgirl"];
export const tempos = { slow: "慢拨", even: "和拍", fast: "催弦" };
export function tempoOf(tempo: string) {
  if (tempo && !Object.hasOwn(tempos, tempo)) throw Error("请重新选择缓急");
  return (tempo || "even") as keyof typeof tempos;
}
export function advanceBeat(seat: Row, b: Row) {
  const tempo = tempoOf(b.tempo);
  const hold = ["edge_hold", "edge_abort"].includes(b.id);
  const old = seat.beat?.ended ? 0 : seat.beat?.level || 0;
  const gain = hold ? -28 : { slow: 22, even: 36, fast: 51 }[tempo];
  seat.beat = {
    edge: b.id === "edge_start" || (!hold && !!seat.beat?.edge),
    level: Math.max(0, Math.min(100, old + gain)),
    tempo,
    ended: false,
  };
}
export function availableEnds(s: Row) {
  if (!s.agreed || s.beat?.level !== 100) return [];
  const male = s.gender === "male" || s.mine === "male";
  const options = [
    { id: "hold", label: "留春 · 先忍住" },
    { id: "away", label: male ? "避身 · 用帕子" : "歇息 · 分开" },
  ];
  if (male) options.push({ id: "palm", label: "掌心" }, { id: "body", label: "身前" });
  if (s.gender !== s.mine && penetrating.includes(s.last))
    options.push({ id: "inside", label: "体内 · 再问意愿" });
  options.push({ id: "together", label: "相拥收势" });
  return options;
}
export function endRequest(s: Row, b: Row) {
  const opt = availableEnds(s).find((x) => x.id === b.id);
  if (!opt || b.name !== s.name) throw Error("席面或节奏已变，请重新查看");
  return opt.label + (b.text ? " · " + String(b.text).slice(0, 120) : "");
}
export function resolveBeat(seat: Row, b: Row, ai: Row, npc: Row) {
  const hold = b.id === "hold";
  const boundary = b.id === "away" || hold;
  // 违约是单独的冲突事件。叫停、拒绝和普通席不会触发。
  const dispute =
    boundary &&
    seat.host &&
    seat.beat?.level === 100 &&
    ai.result === "违约" &&
    /跋扈|蛮横|暴戾|恶霸|残忍|横行/.test(npc.personality || "");
  const decline = b.id === "inside" && ai.consent !== true;
  const ended = !hold && !decline;
  const reply = dispute
    ? "客人违背约定，你当即结束私席，叫来护院。"
    : decline
      ? "这一项先不应。换个办法，或者就此停下。"
      : String(
          ai.reply ||
            (
              {
                hold: "好，我缓一缓。",
                away: "我退开些，帕子在手边。",
                palm: "依你，就在掌心。",
                body: "好，照先前说的。",
                inside: "我愿意。",
                together: "坐到我身边来，再听会儿琴。",
              } as Row
            )[b.id],
        ).slice(0, 220);
  if (!dispute) {
    seat.beat = {
      level: decline ? 100 : hold ? 48 : 12,
      tempo: "slow",
      ended,
      result: decline ? "decline" : b.id,
    };
    seat.pulse = (seat.pulse || 0) + 1;
    if (!decline) {
      seat.gesture = hold ? "hold" : "rest";
      seat.last = "";
      seat.requested = "";
    }
  }
  return { reply, dispute, decline, ended };
}
