/**
 * 布偶音效（v3.107.0）—— 全部用 Web Audio 程序化合成，不依赖任何外部音频文件。
 *
 * 两块声音：
 *  1) 拍击：掌责（肉感闷响 + 脆「啪」+ 回弹余韵）/ 鞭责（破空 whoosh + 脆裂 + 短回声）
 *  2) 人声短音效（女声 / 男声）：轻哼（soft）/ 惊呼（gasp）/ 低吟（moan）/ 吐息（sigh）/ 高潮长吟（climax）
 *     做法是「声门源（锯齿波 + 颤音）→ 三路共振峰带通 → 气声噪声 → 包络」，按元音共振峰拼出「嗯 / 啊 / 呼」。
 *
 * 浏览器自动播放策略：AudioContext 必须在用户手势（点击）之后才能发声；本模块在首次调用时创建并 resume。
 * 全局开关写入 localStorage（doll.sfx.on），并导出 renderSfxOffline 供离线渲染验证（RMS / 峰值）。
 */
export type SlapKind = "hand" | "whip";
export type VoiceGender = "female" | "male";
export type VoiceMood = "soft" | "gasp" | "moan" | "sigh" | "climax";

const LS_KEY = "doll.sfx.on";

interface SfxStore {
  enabled: boolean;
  prefLoaded: boolean;
  ctx: AudioContext | null;
  master: AudioNode | null;
  slaps: number;
  voices: number;
  last: string;
  pulses: number[];
}

const store: SfxStore = { enabled: true, prefLoaded: false, ctx: null, master: null, slaps: 0, voices: 0, last: "", pulses: [] };
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function loadPref() {
  if (store.prefLoaded) return;
  store.prefLoaded = true;
  try {
    const v = window.localStorage.getItem(LS_KEY);
    if (v === "0") store.enabled = false;
  } catch { /* 隐私模式下读不到就用默认开 */ }
}

export function isDollSfxEnabled(): boolean {
  loadPref();
  return store.enabled;
}

export function setDollSfxEnabled(on: boolean): void {
  loadPref();
  store.enabled = !!on;
  try { window.localStorage.setItem(LS_KEY, on ? "1" : "0"); } catch { /* ignore */ }
  publishStats();
}

function publishStats() {
  try {
    (window as unknown as { __dollSfx?: unknown }).__dollSfx = {
      enabled: store.enabled, slaps: store.slaps, voices: store.voices, last: store.last,
      count: store.slaps + store.voices, pulses: store.pulses.slice(),
    };
  } catch { /* SSR */ }
}

function record(kind: "slap" | "voice", detail: string) {
  if (kind === "slap") store.slaps += 1;
  else store.voices += 1;
  store.last = `${kind}:${detail}`;
  store.pulses.push(Date.now());
  if (store.pulses.length > 60) store.pulses.shift();
  publishStats();
}

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AC = w.AudioContext || w.webkitAudioContext;
  if (!AC) return null;
  if (!store.ctx) {
    try {
      const c = new AC();
      // 总线上挂一级压缩器防爆音（连打/连鞭不会削波）
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;
      const out = c.createGain();
      out.gain.value = 0.9;
      comp.connect(out);
      out.connect(c.destination);
      store.ctx = c;
      store.master = comp;
    } catch { return null; }
  }
  if (store.ctx.state === "suspended") {
    try { void store.ctx.resume(); } catch { /* 等手势 */ }
  }
  return store.ctx;
}

function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  const hit = noiseCache.get(ctx);
  if (hit) return hit;
  const len = Math.floor(ctx.sampleRate * 1.0);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 0x9e3779b9;
  for (let i = 0; i < len; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    d[i] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseCache.set(ctx, buf);
  return buf;
}

/** 一段带滤波与包络的噪声爆裂（「啪」「嘶」「沙」的底子） */
function noiseBurst(
  ctx: BaseAudioContext, dest: AudioNode, t0: number,
  dur: number, peak: number, type: BiquadFilterType, freq: number, q: number, freqEnd?: number,
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseOf(ctx);
  const flt = ctx.createBiquadFilter();
  flt.type = type;
  flt.Q.value = q;
  flt.frequency.setValueAtTime(Math.max(30, freq), t0);
  if (freqEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
  const g = ctx.createGain();
  const atk = Math.min(0.006, Math.max(0.0015, dur * 0.18));
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0003, peak), t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.0006, t0 + dur);
  src.connect(flt);
  flt.connect(g);
  g.connect(dest);
  const off = Math.random() * 0.4;
  src.start(t0, off, dur + 0.04);
  src.stop(t0 + dur + 0.05);
}

/** 一记低频「肉/骨」闷响（正弦下滑） */
function toneSweep(
  ctx: BaseAudioContext, dest: AudioNode, t0: number,
  type: OscillatorType, f0: number, f1: number, dur: number, peak: number,
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, f0), t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  const g = ctx.createGain();
  const atk = Math.min(0.008, dur * 0.18);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0003, peak), t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.0006, t0 + dur);
  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.04);
}

function buildSlap(ctx: BaseAudioContext, dest: AudioNode, t0: number, kind: SlapKind, strength: number) {
  const s = Math.max(0.5, Math.min(1.9, strength));
  const rnd = 0.93 + Math.random() * 0.14;
  if (kind === "hand") {
    // 掌责：手掌落在臀肉上 —— 低频闷响 + 中频肉感 + 高频脆「啪」+ 一记回弹余韵
    toneSweep(ctx, dest, t0, "sine", 132 * rnd, 50, 0.17, 0.72 * s);
    noiseBurst(ctx, dest, t0, 0.095, 0.5 * s, "bandpass", 760 * rnd, 0.8);
    noiseBurst(ctx, dest, t0, 0.062, 0.78 * s, "bandpass", 2250 * rnd, 1.0);
    noiseBurst(ctx, dest, t0, 0.036, 0.34 * s, "highpass", 4300, 0.7);
    // 臀肉回弹的第二下（轻、钝一点）
    noiseBurst(ctx, dest, t0 + 0.048, 0.07, 0.18 * s, "bandpass", 1150 * rnd, 0.8);
    toneSweep(ctx, dest, t0 + 0.048, "sine", 96, 46, 0.1, 0.22 * s);
  } else {
    // 鞭责：破空 whoosh → 脆裂 crack → 短尾回声
    noiseBurst(ctx, dest, t0, 0.085, 0.26 * s, "bandpass", 520, 1.2, 2800);
    const tc = t0 + 0.085;
    toneSweep(ctx, dest, tc, "triangle", 214 * rnd, 68, 0.13, 0.52 * s);
    noiseBurst(ctx, dest, tc, 0.03, 1.25 * s, "bandpass", 3500 * rnd, 2.0);
    noiseBurst(ctx, dest, tc, 0.02, 0.62 * s, "highpass", 5200, 0.7);
    noiseBurst(ctx, dest, tc + 0.004, 0.08, 0.36 * s, "bandpass", 1500 * rnd, 0.8);
    noiseBurst(ctx, dest, tc + 0.09, 0.055, 0.13 * s, "bandpass", 2450, 1.4);
  }
}

interface FormantSpec { f: number[]; g: number; q: number }
interface VoicePreset {
  dur: number;
  f0: number[];
  formants: FormantSpec[];
  breath: number;
  breathF?: number;
  level: number;
  attack: number;
  lp?: number;
  vib?: { rate: number; depth: number; delay: number };
}

const VOICE_PRESETS: Record<VoiceGender, Record<VoiceMood, VoicePreset>> = {
  female: {
    // 轻哼「嗯…」（被拍了一下，闷着没叫出声）
    soft: {
      dur: 0.36, f0: [312, 290, 248], attack: 0.045, level: 0.5, breath: 0.045, lp: 3600,
      formants: [
        { f: [420, 380, 330], g: 1.0, q: 4 },
        { f: [1320, 1220, 1080], g: 0.5, q: 6 },
        { f: [2720, 2660, 2560], g: 0.18, q: 8 },
      ],
    },
    // 短促惊呼「啊！」（巴掌/鞭子落下那一下）
    gasp: {
      dur: 0.3, f0: [430, 570, 410], attack: 0.02, level: 0.58, breath: 0.075, lp: 4300,
      formants: [
        { f: [890, 950, 780], g: 1.0, q: 4 },
        { f: [1550, 1680, 1330], g: 0.66, q: 6 },
        { f: [2880, 3000, 2680], g: 0.24, q: 8 },
      ],
    },
    // 低吟「嗯…啊…」（连打之后压不住的一声）
    moan: {
      dur: 0.86, f0: [318, 398, 470, 380, 296], attack: 0.075, level: 0.54, breath: 0.065, lp: 4200,
      formants: [
        { f: [400, 700, 830, 700, 520], g: 1.0, q: 4 },
        { f: [1180, 1400, 1510, 1320, 1140], g: 0.6, q: 6 },
        { f: [2680, 2760, 2850, 2760, 2600], g: 0.2, q: 8 },
      ],
      vib: { rate: 5.6, depth: 24, delay: 0.16 },
    },
    // 吐息「呼…」
    sigh: {
      dur: 0.62, f0: [262, 232, 208], attack: 0.06, level: 0.34, breath: 0.17, breathF: 1700, lp: 3000,
      formants: [
        { f: [560, 500, 460], g: 0.7, q: 4 },
        { f: [1280, 1180, 1100], g: 0.3, q: 6 },
        { f: [2620, 2560, 2500], g: 0.1, q: 8 },
      ],
    },
    // 高潮长吟（起伏、颤音、尾音收成气声）
    climax: {
      dur: 1.65, f0: [356, 476, 612, 560, 430, 312], attack: 0.1, level: 0.58, breath: 0.085, lp: 4500,
      formants: [
        { f: [440, 740, 930, 880, 700, 540], g: 1.0, q: 4 },
        { f: [1140, 1390, 1600, 1520, 1340, 1120], g: 0.62, q: 6 },
        { f: [2680, 2860, 2980, 2900, 2780, 2640], g: 0.22, q: 8 },
      ],
      vib: { rate: 6.1, depth: 30, delay: 0.22 },
    },
  },
  male: {
    // 低沉闷哼「嗯…」
    soft: {
      dur: 0.38, f0: [140, 126, 108], attack: 0.05, level: 0.56, breath: 0.04, lp: 2500,
      formants: [
        { f: [420, 380, 340], g: 1.0, q: 4 },
        { f: [1000, 930, 860], g: 0.45, q: 6 },
        { f: [2400, 2350, 2300], g: 0.15, q: 8 },
      ],
    },
    // 闷声吃痛「呃！」
    gasp: {
      dur: 0.32, f0: [166, 212, 150], attack: 0.02, level: 0.6, breath: 0.08, lp: 2800,
      formants: [
        { f: [560, 650, 520], g: 1.0, q: 4 },
        { f: [1020, 1130, 950], g: 0.5, q: 6 },
        { f: [2420, 2500, 2350], g: 0.16, q: 8 },
      ],
    },
    // 压着嗓子的一声低吟
    moan: {
      dur: 0.9, f0: [132, 166, 192, 150, 114], attack: 0.08, level: 0.54, breath: 0.06, lp: 2700,
      formants: [
        { f: [420, 560, 640, 560, 450], g: 1.0, q: 4 },
        { f: [950, 1100, 1180, 1080, 960], g: 0.5, q: 6 },
        { f: [2400, 2460, 2520, 2460, 2380], g: 0.16, q: 8 },
      ],
      vib: { rate: 4.8, depth: 18, delay: 0.18 },
    },
    sigh: {
      dur: 0.68, f0: [122, 105, 94], attack: 0.06, level: 0.36, breath: 0.2, breathF: 1400, lp: 2400,
      formants: [
        { f: [520, 470, 430], g: 0.7, q: 4 },
        { f: [1020, 960, 900], g: 0.26, q: 6 },
        { f: [2320, 2280, 2240], g: 0.08, q: 8 },
      ],
    },
    // 失控的一声长吟（压制不住 / 高潮）
    climax: {
      dur: 1.3, f0: [128, 176, 214, 190, 140, 104], attack: 0.09, level: 0.58, breath: 0.075, lp: 2800,
      formants: [
        { f: [430, 580, 690, 630, 520, 430], g: 1.0, q: 4 },
        { f: [940, 1120, 1240, 1160, 1020, 920], g: 0.52, q: 6 },
        { f: [2380, 2480, 2540, 2480, 2400, 2350], g: 0.17, q: 8 },
      ],
      vib: { rate: 5.2, depth: 24, delay: 0.2 },
    },
  },
};

function isPresetMood(gender: VoiceGender, mood: VoiceMood): boolean {
  return !!VOICE_PRESETS[gender]?.[mood];
}

function buildVoice(ctx: BaseAudioContext, dest: AudioNode, t0: number, gender: VoiceGender, mood: VoiceMood) {
  const p = VOICE_PRESETS[gender][mood];
  const dur = p.dur;
  // 声门源：锯齿波（带齐次泛音，经共振峰滤波后出元音）
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  const n = p.f0.length;
  p.f0.forEach((f, i) => {
    const tt = t0 + (dur * i) / Math.max(1, n - 1);
    if (i === 0) osc.frequency.setValueAtTime(f, tt);
    else osc.frequency.linearRampToValueAtTime(f, tt);
  });
  // 微弱颤音（只在长音上，延迟进入）
  if (p.vib) {
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = p.vib.rate;
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t0 + p.vib.delay);
    lg.gain.linearRampToValueAtTime(p.vib.depth, t0 + p.vib.delay + 0.28);
    lfo.connect(lg);
    lg.connect(osc.detune);
    lfo.start(t0 + p.vib.delay);
    lfo.stop(t0 + dur + 0.06);
  }
  // 低通削掉锯齿的刺耳高频
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = p.lp ?? 4000;
  lp.Q.value = 0.5;
  // 主包络
  const vg = ctx.createGain();
  vg.gain.setValueAtTime(0.0001, t0);
  vg.gain.exponentialRampToValueAtTime(p.level, t0 + p.attack);
  vg.gain.linearRampToValueAtTime(p.level * 0.74, t0 + dur * 0.62);
  vg.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  osc.connect(lp);
  // 三路并联共振峰
  let fsum = 0;
  for (const fm of p.formants) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = fm.q;
    const m = fm.f.length;
    fm.f.forEach((f, i) => {
      const tt = t0 + (dur * i) / Math.max(1, m - 1);
      if (i === 0) bp.frequency.setValueAtTime(f, tt);
      else bp.frequency.linearRampToValueAtTime(f, tt);
    });
    const fg = ctx.createGain();
    fg.gain.value = fm.g * 2.6;
    lp.connect(bp);
    bp.connect(fg);
    fg.connect(vg);
    fsum += fm.g * 2.6;
  }
  // 一点直达声（给声音留"人味"的底子）
  const dry = ctx.createGain();
  dry.gain.value = 0.32;
  lp.connect(dry);
  dry.connect(vg);
  vg.connect(dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.06);
  // 气声（换气/叹气的「气音」）
  if (p.breath > 0) {
    const nsrc = ctx.createBufferSource();
    nsrc.buffer = noiseOf(ctx);
    const nb = ctx.createBiquadFilter();
    nb.type = "bandpass";
    nb.frequency.value = p.breathF ?? 2300;
    nb.Q.value = 0.7;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t0);
    bg.gain.exponentialRampToValueAtTime(p.breath, t0 + Math.min(0.07, dur * 0.22));
    bg.gain.exponentialRampToValueAtTime(0.0006, t0 + dur);
    nsrc.connect(nb);
    nb.connect(bg);
    bg.connect(dest);
    nsrc.start(t0, Math.random() * 0.3, dur + 0.05);
    nsrc.stop(t0 + dur + 0.06);
  }
  // fsum 只用于保证 TS 不把变量判成未使用（构建期已并入各路增益）
  void fsum;
}

/** 掌责 / 鞭责的落点拍击声。strength: 1 = 常态，连击/鞭打可到 1.4–1.8 */
export function playSlap(kind: SlapKind, opts?: { strength?: number }): boolean {
  if (!isDollSfxEnabled()) return false;
  const ctx = ensureCtx();
  if (!ctx || !store.master) return false;
  buildSlap(ctx, store.master, ctx.currentTime + 0.004, kind, opts?.strength ?? 1);
  record("slap", kind);
  return true;
}

/** 人声短音效：女声 / 男声 × 轻哼 / 惊呼 / 低吟 / 吐息 / 长吟 */
export function playVoice(gender: VoiceGender, mood: VoiceMood): boolean {
  if (!isDollSfxEnabled()) return false;
  if (!isPresetMood(gender, mood)) return false;
  const ctx = ensureCtx();
  if (!ctx || !store.master) return false;
  buildVoice(ctx, store.master, ctx.currentTime + 0.004, gender, mood);
  record("voice", `${gender}:${mood}`);
  return true;
}

/** 拍击 + 人声（一声落手：先拍击，再叠人声） */
export function playStrikeSfx(kind: SlapKind, gender: VoiceGender, mood: VoiceMood | null, strength?: number): boolean {
  const a = playSlap(kind, { strength });
  const b = mood ? playVoice(gender, mood) : false;
  return a || b;
}

export interface SfxStats { enabled: boolean; slaps: number; voices: number; last: string; count: number; pulses: number[] }

export function getDollSfxStats(): SfxStats {
  loadPref();
  return { enabled: store.enabled, slaps: store.slaps, voices: store.voices, last: store.last, count: store.slaps + store.voices, pulses: store.pulses.slice() };
}

export type SfxOfflineSpec =
  | { kind: "slap"; tool: SlapKind; strength?: number }
  | { kind: "voice"; gender: VoiceGender; mood: VoiceMood };

/**
 * 离线渲染一段音效并返回 RMS / 峰值（浏览器内验证"确实出声了、没爆音"用）。
 * 不触碰全局单例，也不依赖用户手势。
 */
export async function renderSfxOffline(spec: SfxOfflineSpec): Promise<{ rms: number; peak: number; dur: number }> {
  const w = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const OAC = w.OfflineAudioContext || w.webkitOfflineAudioContext;
  if (!OAC) return { rms: 0, peak: 0, dur: 0 };
  const dur = spec.kind === "slap" ? (spec.tool === "whip" ? 0.75 : 0.5) : VOICE_PRESETS[spec.gender][spec.mood].dur + 0.25;
  const rate = 44100;
  const oc = new OAC(1, Math.ceil(rate * dur), rate);
  if (spec.kind === "slap") buildSlap(oc, oc.destination, 0.01, spec.tool, spec.strength ?? 1);
  else buildVoice(oc, oc.destination, 0.01, spec.gender, spec.mood);
  const buf = await oc.startRendering();
  const d = buf.getChannelData(0);
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < d.length; i++) {
    const v = d[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  return { rms: Math.sqrt(sum / Math.max(1, d.length)), peak, dur };
}

// 浏览器端调试 / 端到端验证入口：暴露合成器与离线渲染（Node/SSR 下跳过）
if (typeof window !== "undefined") {
  (window as unknown as { __dollSfxEngine?: unknown }).__dollSfxEngine = {
    playSlap, playVoice, playStrikeSfx, getDollSfxStats, isDollSfxEnabled, setDollSfxEnabled, renderSfxOffline,
  };
}
