/**
 * dungeon-sfx —— 地牢合成音效（v3.103.0）
 *
 * 零资源包的 WebAudio 合成：不下载 mp3、不写 localStorage。只有玩家真的点了按钮（用户手势）才创建音频上下文。
 * 音效种类覆盖：点击、受击、惊颤、鞭梢、巴掌、高潮、审问问话、查证兑现、落空、中伏。
 */
export type DungeonSfx =
  | "ui" | "hit" | "shiver" | "whip" | "spank" | "climax"
  | "interrogate" | "success" | "fail" | "trap" | "discover";

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext || w.webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx || ctx.state === "closed") ctx = new Ctor();
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    return ctx;
  } catch {
    return null;
  }
}

function tone(c: AudioContext, freq: number, startIn: number, dur: number, opts: { type?: OscillatorType; gain?: number; to?: number } = {}) {
  const t0 = c.currentTime + startIn;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = opts.type || "sine";
  osc.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (opts.to != null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
  const peak = Math.max(0.001, opts.gain ?? 0.08);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.02, dur * 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(c: AudioContext, startIn: number, dur: number, opts: { gain?: number; freq?: number; to?: number; q?: number; type?: BiquadFilterType } = {}) {
  const t0 = c.currentTime + startIn;
  const frames = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, frames, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const filter = c.createBiquadFilter();
  filter.type = opts.type || "lowpass";
  filter.frequency.setValueAtTime(Math.max(40, opts.freq ?? 1200), t0);
  if (opts.to != null) filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.to), t0 + dur);
  filter.Q.value = opts.q ?? 0.8;
  const g = c.createGain();
  const peak = Math.max(0.001, opts.gain ?? 0.12);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.012, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(g).connect(c.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

/** 播放一个地牢音效；任何异常都静默吞掉（音效不该打断结算）。 */
export function playDungeonSfx(kind: DungeonSfx): void {
  try {
    const c = getCtx();
    if (!c) return;
    switch (kind) {
      case "ui":
        tone(c, 880, 0, 0.05, { type: "sine", gain: 0.04, to: 660 });
        break;
      case "hit":
        noise(c, 0, 0.16, { gain: 0.2, freq: 900, to: 120 });
        tone(c, 130, 0, 0.18, { type: "sine", gain: 0.16, to: 52 });
        break;
      case "shiver":
        tone(c, 600, 0, 0.07, { type: "triangle", gain: 0.06, to: 760 });
        tone(c, 760, 0.08, 0.09, { type: "triangle", gain: 0.05, to: 580 });
        noise(c, 0, 0.12, { gain: 0.04, freq: 2600, type: "highpass" });
        break;
      case "whip":
        noise(c, 0, 0.17, { gain: 0.26, freq: 4200, to: 800, type: "bandpass", q: 1.4 });
        tone(c, 1900, 0, 0.08, { type: "square", gain: 0.05, to: 220 });
        break;
      case "spank":
        noise(c, 0, 0.14, { gain: 0.28, freq: 1500, to: 280 });
        tone(c, 190, 0, 0.12, { type: "sine", gain: 0.18, to: 70 });
        break;
      case "climax":
        tone(c, 523.25, 0, 0.16, { gain: 0.1 });
        tone(c, 659.25, 0.1, 0.16, { gain: 0.09 });
        tone(c, 783.99, 0.2, 0.18, { gain: 0.09 });
        tone(c, 1046.5, 0.3, 0.34, { gain: 0.08, to: 1318.5 });
        noise(c, 0.28, 0.3, { gain: 0.035, freq: 5200, type: "highpass" });
        break;
      case "interrogate":
        tone(c, 220, 0, 0.16, { type: "sine", gain: 0.11, to: 196 });
        tone(c, 196, 0.2, 0.2, { type: "sine", gain: 0.09, to: 174 });
        break;
      case "success":
        tone(c, 523.25, 0, 0.1, { type: "triangle", gain: 0.1 });
        tone(c, 659.25, 0.09, 0.1, { type: "triangle", gain: 0.1 });
        tone(c, 783.99, 0.18, 0.1, { type: "triangle", gain: 0.1 });
        tone(c, 1046.5, 0.27, 0.26, { type: "triangle", gain: 0.1 });
        break;
      case "fail":
        tone(c, 392, 0, 0.12, { type: "sine", gain: 0.09, to: 330 });
        tone(c, 311, 0.13, 0.12, { type: "sine", gain: 0.09, to: 262 });
        tone(c, 247, 0.26, 0.2, { type: "sine", gain: 0.08, to: 196 });
        break;
      case "trap":
        noise(c, 0, 0.18, { gain: 0.26, freq: 700, to: 100 });
        tone(c, 110, 0, 0.26, { type: "sawtooth", gain: 0.12, to: 40 });
        tone(c, 247, 0.22, 0.2, { type: "sine", gain: 0.09, to: 165 });
        break;
      case "discover":
        tone(c, 740, 0, 0.1, { type: "sine", gain: 0.06, to: 880 });
        tone(c, 988, 0.1, 0.14, { type: "sine", gain: 0.06, to: 1046 });
        break;
      default:
        break;
    }
  } catch {
    /* 音效失败不影响结算 */
  }
}

/** 由结算返回值挑音效：pulse 优先，其次动作语义。 */
export function pickSfxFromResult(payload: { act?: string }, j: Record<string, unknown>): DungeonSfx {
  const act = String(payload?.act || "");
  const pulse = String(j?.pulse || "none");
  if (pulse === "climax") return "climax";
  if (pulse === "whip") return "whip";
  if (pulse === "spank") return "spank";
  if (pulse === "hit") return "hit";
  if (pulse === "shiver") return "shiver";
  if (act === "pursue_intel") {
    const v = String(j?.verdict || "");
    if (v === "confirmed") return "success";
    if (v === "trap") return "trap";
    return "fail";
  }
  if (act === "interrogate") return j?.clue ? "discover" : "interrogate";
  return "ui";
}
