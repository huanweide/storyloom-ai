"use client";

/**
 * 游戏页音频引擎（2026-12-08 升级版）
 *
 * 解决三个老问题：
 *   1. 修复浏览器自动播放死锁：首次被拦截后不再静默降级到无声合成器，而是持续等待
 *      下一次点击/按键，在用户手势内同步拉起 `<audio>` 播放；
 *   2. 开源 CC0 曲库 + 分类循环：武侠古风（竹林月影/古刹晨钟/纸灯烟雨）、
 *      轻流行（流光晴午/落笔听雨）、战意（剑拔弩张），支持「同类循环」与「单曲循环」；
 *   3. BGM 与交互 SFX 完全独立开关 & 独立音量，交互音效（弹窗/推演/传音/落定）带节流与克制音量，绝不吵闹。
 */

export type BgmMode = "game" | "battle";
/**
 * 曲库分类（2026-12-12 扩充：用户要「武侠/仙剑/修仙/白噪，多几种」）。
 *
 * 白噪不是 mp3：它是 WebAudio 实时合成的环境声（雨/篝火/风/溪），
 * 零素材、离线可用、可无限循环——放 mp3 反而是 6MB 的浪费。
 */
export type MusicCategory = "wuxia" | "xianxia" | "xiuxian" | "noise" | "pop" | "battle";
/** 白噪类型：合成参数不同，听感不同 */
export type NoiseKind = "rain" | "fire" | "wind" | "stream";
export type BgmLoopMode = "single" | "category";
/**
 * 全站语义音效（2027-01-02 扩充）：基础 5 类 + 悬停/按下/确认/取消/关闭/
 * 切换/页签/报错/成功/问号/叹号/滚动/翻页/落点 14 类，均由 Kenney CC0 落盘 wav 驱动。
 */
export type SfxKind =
  | "modal" | "click" | "story" | "chat" | "seal"
  | "hover" | "press" | "confirm" | "cancel" | "close"
  | "toggle" | "tab" | "error" | "success" | "question"
  | "alert" | "scroll" | "paper" | "drop";

export interface MusicSong {
  id: string;
  title: string;
  desc: string;
  category: MusicCategory;
  categoryLabel: string;
  /** mp3 路径（noise 类没有文件） */
  file?: string;
  /** 播放方式：file＝音频文件；noise＝实时合成 */
  kind?: "file" | "noise";
  /** 合成类型（kind=noise 时必填） */
  noise?: NoiseKind;
}

export const MUSIC_CATEGORIES: Array<{ id: MusicCategory; label: string }> = [
  { id: "wuxia", label: "武侠古风" },
  { id: "xianxia", label: "仙侠·仙剑风" },
  { id: "xiuxian", label: "修仙" },
  { id: "noise", label: "白噪·纯音乐" },
  { id: "pop", label: "轻流行" },
  { id: "battle", label: "战意" },
];

/**
 * 开源曲库（2027-01-02 全分类扩充）：24 首，每类 4 首，全部离线落盘 public/audio/bgm/*.mp3。
 *
 * 古风三分库以 OpenGameArt 的 CC0 / CC-BY 东方器乐为主（作者与许可见 public/audio/LICENSE-CC0.txt），
 * 轻流行与战意补 FreePD 公共领域曲；白噪仍是 WebAudio 实时合成，零素材、可无限循环。
 */
export const MUSIC_SONGS: MusicSong[] = [
  // ── 武侠古风（4）──
  {
    id: "wuxia-moon",
    title: "竹林月影",
    desc: "竹笛清幽 · 古风夜色",
    category: "wuxia",
    categoryLabel: "武侠古风",
    file: "/audio/bgm/wuxia-moon.mp3",
  },
  {
    id: "wuxia-liyan",
    title: "离燕归檐",
    desc: "东方弦管 · 江湖远行（elerya · CC-BY）",
    category: "wuxia",
    categoryLabel: "武侠古风",
    file: "/audio/bgm/wuxia-liyan.mp3",
  },
  {
    id: "wuxia-dynasty",
    title: "王朝破晓",
    desc: "古风铺陈 · 城楼晨光（Yottabyte1024 · CC-BY）",
    category: "wuxia",
    categoryLabel: "武侠古风",
    file: "/audio/bgm/wuxia-dynasty.mp3",
  },
  {
    id: "wuxia-oriental",
    title: "东方长风",
    desc: "东方调式短循环 · 街巷行走（Shadowfire452 · CC0）",
    category: "wuxia",
    categoryLabel: "武侠古风",
    file: "/audio/bgm/wuxia-oriental.mp3",
  },
  // ── 仙侠·仙剑风（4）──
  {
    // 仙剑那一挂的味道：江湖在雨里，灯在檐下（原「纸灯烟雨」归到这一类）
    id: "wuxia-rain",
    title: "纸灯烟雨",
    desc: "排箫绵柔 · 仙侠江湖的雨夜",
    category: "xianxia",
    categoryLabel: "仙侠·仙剑风",
    file: "/audio/bgm/wuxia-rain.mp3",
  },
  {
    id: "xianxia-jade",
    title: "玉京遥望",
    desc: "仙山云阙 · 宫阙远眺（Hitctrl · CC-BY）",
    category: "xianxia",
    categoryLabel: "仙侠·仙剑风",
    file: "/audio/bgm/xianxia-jade.mp3",
  },
  {
    id: "xianxia-misty",
    title: "雾山仙径",
    desc: "缥缈山色 · 剑宗问道（Hitctrl · CC-BY）",
    category: "xianxia",
    categoryLabel: "仙侠·仙剑风",
    file: "/audio/bgm/xianxia-misty.mp3",
  },
  {
    id: "xianxia-duet",
    title: "云间对答",
    desc: "东方二重奏 · 轻灵流转（elerya · CC-BY）",
    category: "xianxia",
    categoryLabel: "仙侠·仙剑风",
    file: "/audio/bgm/xianxia-duet.mp3",
  },
  // ── 修仙（4）──
  {
    // 修仙：山门晨课、古刹钟声（原「古刹晨钟」）
    id: "wuxia-dawn",
    title: "古刹晨钟",
    desc: "山风悠长 · 山门晨课",
    category: "xiuxian",
    categoryLabel: "修仙",
    file: "/audio/bgm/wuxia-dawn.mp3",
  },
  {
    id: "xiuxian-zen",
    title: "禅坐听松",
    desc: "禅意清韵 · 入定吐纳（beardalaxy · CC0）",
    category: "xiuxian",
    categoryLabel: "修仙",
    file: "/audio/bgm/xiuxian-zen.mp3",
  },
  {
    id: "xiuxian-strings",
    title: "松下弦歌",
    desc: "东方弦乐 · 静室打坐（BossLevelVGM · CC-BY）",
    category: "xiuxian",
    categoryLabel: "修仙",
    file: "/audio/bgm/xiuxian-strings.mp3",
  },
  {
    id: "xiuxian-darkzen",
    title: "静夜玄息",
    desc: "幽深远境 · 夜修观星（Tsorthan Grove · CC0）",
    category: "xiuxian",
    categoryLabel: "修仙",
    file: "/audio/bgm/xiuxian-darkzen.mp3",
  },
  // ── 白噪·纯音乐（4 种实时合成）──
  {
    id: "noise-rain",
    title: "雨落瓦檐",
    desc: "白噪 · 暴雨与滴水（实时合成，可无限循环）",
    category: "noise",
    categoryLabel: "白噪·纯音乐",
    kind: "noise",
    noise: "rain",
  },
  {
    id: "noise-fire",
    title: "篝火客栈",
    desc: "白噪 · 柴火爆裂与低鸣",
    category: "noise",
    categoryLabel: "白噪·纯音乐",
    kind: "noise",
    noise: "fire",
  },
  {
    id: "noise-wind",
    title: "风过竹林",
    desc: "白噪 · 长风过叶",
    category: "noise",
    categoryLabel: "白噪·纯音乐",
    kind: "noise",
    noise: "wind",
  },
  {
    id: "noise-stream",
    title: "山涧流水",
    desc: "白噪 · 溪石间的水声",
    category: "noise",
    categoryLabel: "白噪·纯音乐",
    kind: "noise",
    noise: "stream",
  },
  // ── 轻流行（4）──
  {
    id: "pop-golden",
    title: "流光晴午",
    desc: "木吉他轻拍 · 都市暖调",
    category: "pop",
    categoryLabel: "轻流行",
    file: "/audio/bgm/pop-golden.mp3",
  },
  {
    id: "pop-ink",
    title: "落笔听雨",
    desc: "舒缓轻韵 · 专注阅读",
    category: "pop",
    categoryLabel: "轻流行",
    file: "/audio/bgm/pop-ink.mp3",
  },
  {
    id: "pop-travel",
    title: "行旅手记",
    desc: "轻松漫游 · 闲步市井（Kevin MacLeod · Public Domain）",
    category: "pop",
    categoryLabel: "轻流行",
    file: "/audio/bgm/pop-travel.mp3",
  },
  {
    id: "pop-piano",
    title: "午后琴笺",
    desc: "温润钢琴 · 案前小憩（Kevin MacLeod · Public Domain）",
    category: "pop",
    categoryLabel: "轻流行",
    file: "/audio/bgm/pop-piano.mp3",
  },
  // ── 战意（4）──
  {
    id: "battle-strike",
    title: "剑拔弩张",
    desc: "急促鼓点 · 交锋战意",
    category: "battle",
    categoryLabel: "战意",
    file: "/audio/bgm/battle-strike.mp3",
  },
  {
    id: "battle-swords",
    title: "备剑待发",
    desc: "阵列战鼓 · 阵前对峙（bojidar-bg · CC0）",
    category: "battle",
    categoryLabel: "战意",
    file: "/audio/bgm/battle-swords.mp3",
  },
  {
    id: "battle-boss",
    title: "决战鼓角",
    desc: "史诗强拍 · 强敌压境（Kevin MacLeod · Public Domain）",
    category: "battle",
    categoryLabel: "战意",
    file: "/audio/bgm/battle-boss.mp3",
  },
  {
    id: "battle-night",
    title: "夜袭营盘",
    desc: "急促推进 · 伏兵突至（Kevin MacLeod · Public Domain）",
    category: "battle",
    categoryLabel: "战意",
    file: "/audio/bgm/battle-night.mp3",
  },
];

const DEFAULT_TRACK = "wuxia-moon";
const LEGACY_TRACK_MAP: Record<string, string> = {
  cycle: "wuxia-moon",
  "song-pine": "wuxia-moon",
  "song-moon": "wuxia-rain",
  "song-blade": "battle-strike",
};

const MUTE_KEY = "nf-audio-muted";
const VOLUME_KEY = "nf-audio-volume";
const BGM_MUTE_KEY = "nf-bgm-muted";
const BGM_VOLUME_KEY = "nf-bgm-volume";
const SFX_MUTE_KEY = "nf-sfx-muted";
const SFX_VOLUME_KEY = "nf-sfx-volume";
const TRACK_KEY = "nf-bgm-track";
const LOOP_KEY = "nf-bgm-loop";

const DICE_SFX = ["/audio/sfx/dice-throw-1.wav", "/audio/sfx/dice-throw-2.wav"];

/**
 * 全站语义音效表（2027-01-02 实质升级）：19 种，全部 Kenney CC0 / 既有落盘 wav。
 * gain 是克制后的峰值系数（乘 sfxVolume），gate 是该语义的最小间隔 ms——
 * 悬停/页签这类高频动作用短闸门但低音量，落定/报错用长闸门避免连响成噪音。
 */
export const SFX_FILES: Record<SfxKind, { file: string; gain: number; gate: number }> = {
  modal:    { file: "/audio/sfx/ui-modal.wav",    gain: 0.30, gate: 160 },
  click:    { file: "/audio/sfx/ui-click.wav",    gain: 0.25, gate: 180 },
  story:    { file: "/audio/sfx/story-turn.wav",  gain: 0.35, gate: 180 },
  chat:     { file: "/audio/sfx/chat-recv.wav",   gain: 0.42, gate: 180 },
  seal:     { file: "/audio/sfx/verdict-seal.wav",gain: 0.55, gate: 180 },
  hover:    { file: "/audio/sfx/ui-hover.wav",    gain: 0.10, gate: 70 },
  press:    { file: "/audio/sfx/ui-press.wav",    gain: 0.24, gate: 90 },
  confirm:  { file: "/audio/sfx/ui-confirm.wav",  gain: 0.34, gate: 160 },
  cancel:   { file: "/audio/sfx/ui-cancel.wav",   gain: 0.28, gate: 160 },
  close:    { file: "/audio/sfx/ui-close.wav",    gain: 0.26, gate: 160 },
  toggle:   { file: "/audio/sfx/ui-toggle.wav",   gain: 0.24, gate: 100 },
  tab:      { file: "/audio/sfx/ui-tab.wav",      gain: 0.24, gate: 100 },
  error:    { file: "/audio/sfx/ui-error.wav",    gain: 0.30, gate: 180 },
  success:  { file: "/audio/sfx/ui-success.wav",  gain: 0.36, gate: 180 },
  question: { file: "/audio/sfx/ui-question.wav", gain: 0.30, gate: 180 },
  alert:    { file: "/audio/sfx/ui-alert.wav",    gain: 0.34, gate: 180 },
  scroll:   { file: "/audio/sfx/ui-scroll.wav",   gain: 0.12, gate: 120 },
  paper:    { file: "/audio/sfx/ui-paper.wav",    gain: 0.22, gate: 160 },
  drop:     { file: "/audio/sfx/ui-drop.wav",     gain: 0.28, gate: 160 },
};

/**
 * 翅端（2026-12-31）：发现事件「起飞一声短风 + 落地一种音色」。
 * 素材：Kenney RPG Audio / Digital Audio（CC0 1.0，已转 44.1k 单声道 wav 落盘，见 public/audio/LICENSE-CC0.txt）。
 * 一类一音：物品＝铜钱串响，人物＝街机式「叮」，世界书＝书页翻开，线索＝相位跃迁，……
 * 用 HTMLAudio（不是合成器）：素材本身带颗粒感，比合成拨弦更像「游戏机里捡到东西」。
 */
const CHIDUAN_FLY: { file: string; gain: number } = { file: "/audio/sfx/chiduan-fly.wav", gain: 0.34 };
const CHIDUAN_LAND: Record<string, { file: string; gain: number }> = {
  item: { file: "/audio/sfx/chiduan-item.wav", gain: 0.62 },
  character: { file: "/audio/sfx/chiduan-person.wav", gain: 0.5 },
  title: { file: "/audio/sfx/chiduan-title.wav", gain: 0.48 },
  relation: { file: "/audio/sfx/chiduan-relation.wav", gain: 0.48 },
  clue: { file: "/audio/sfx/chiduan-clue.wav", gain: 0.5 },
  world: { file: "/audio/sfx/chiduan-world.wav", gain: 0.7 },
  time: { file: "/audio/sfx/chiduan-time.wav", gain: 0.46 },
  event: { file: "/audio/sfx/chiduan-event.wav", gain: 0.5 },
};

export function resolveTrackId(raw: string | null | undefined): string {
  const key = (raw || "").trim();
  if (!key) return DEFAULT_TRACK;
  if (LEGACY_TRACK_MAP[key]) return LEGACY_TRACK_MAP[key];
  if (MUSIC_SONGS.some((s) => s.id === key)) return key;
  return DEFAULT_TRACK;
}

class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private mode: BgmMode | null = null;
  // 临时场景只借用播放通道，不改写玩家选曲与循环偏好。
  private rain: { owner:symbol; song:MusicSong; saved?:string; position:number; paused:boolean } | null=null;
  private resumeSong?: {file:string;position:number};
  enterRain() {
    const owner=Symbol();
    const old=this.rain;
    const bg=this.bgmEl;
    this.rain={owner,song:old?.song??MUSIC_SONGS.find(x=>x.id==="wuxia-rain")!,saved:old?.saved??bg?.getAttribute("src")??undefined,position:old?.position??bg?.currentTime??0,paused:old?.paused??false};
    if(this.mode==="game")this.startBgmFile(true);
    this.emit();
    return ()=>{
      if(this.rain?.owner!==owner)return;
      const {saved,position}=this.rain;
      this.rain=null;
      this.stopNoise();
      if(saved&&position>0)this.resumeSong={file:saved,position};
      if(this.mode==="game")this.startBgmFile(true);
      this.emit();
    };
  }
  getRainPaused(){return !!this.rain?.paused;}
  playRain(id:"hall"|"window"|"curtain"|"pause"){
    if(!this.rain)return;
    this.rain.paused=id==="pause";
    if(id==="pause"){
      if(this.mode==="game"){this.clearFade();this.stopNoise();this.bgmEl?.pause();}
    }else{
      this.rain.song=id==="hall"?MUSIC_SONGS.find(x=>x.id==="wuxia-rain")!:{
        id:"rain-"+id,title:id==="window"?"雨过西窗":"隔帘听雨",
        category:"wuxia",categoryLabel:"听雨楼",desc:"席间琴曲",
        file:id==="window"?"/rain-west-window.mp3":"/rain-behind-curtain.mp3"
      };
      if(this.mode==="game"){
        if(this.bgmEl&&this.bgmEl.getAttribute("src")===this.rain.song.file)this.bgmEl.currentTime=0;
        this.startBgmFile(true);
      }
    }
    this.emit();
  }

  private bgmMuted = false;
  private sfxMuted = false;
  private bgmVolume = 0.32;
  private sfxVolume = 0.38;
  private trackChoice = DEFAULT_TRACK;
  private loopMode: BgmLoopMode = "category";

  private armed = false;
  private bgmUnlocked = false;
  private pendingUnlock = false;
  private unlockHandler: (() => void) | null = null;
  private fadeTimer: number | null = null;

  private lastTickAt = 0;
  /** 本次掷骰开始时刻（ms）：rollTick 用它算「骰子渐停」的衰减（2027-01-02） */
  private rollStartedAt = 0;
  private lastChimeAt = 0;
  private lastSfxAt: Record<string, number> = {};
  /** 最近一次非 hover 音效时刻：给全站桥接去重，避免显式 playSfx 与全局监听双响 */
  private lastAnySfxAt = 0;
  private duckTimer: number | null = null;

  private sfxEls = new Map<string, HTMLAudioElement>();
  private bgmEl: HTMLAudioElement | null = null;
  private rollLoopEl: HTMLAudioElement | null = null;
  private listeners = new Set<() => void>();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage() {
    if (typeof window === "undefined") return;
    try {
      const legacyMuted = localStorage.getItem(MUTE_KEY);
      const bm = localStorage.getItem(BGM_MUTE_KEY);
      const sm = localStorage.getItem(SFX_MUTE_KEY);
      this.bgmMuted = bm !== null ? bm === "1" : legacyMuted === "1";
      this.sfxMuted = sm !== null ? sm === "1" : legacyMuted === "1";

      const legacyVol = Number(localStorage.getItem(VOLUME_KEY));
      const bv = Number(localStorage.getItem(BGM_VOLUME_KEY));
      const sv = Number(localStorage.getItem(SFX_VOLUME_KEY));
      if (Number.isFinite(bv) && localStorage.getItem(BGM_VOLUME_KEY) !== null) {
        this.bgmVolume = Math.max(0, Math.min(1, bv));
      } else if (Number.isFinite(legacyVol) && localStorage.getItem(VOLUME_KEY) !== null) {
        this.bgmVolume = Math.max(0, Math.min(1, legacyVol));
      }
      if (Number.isFinite(sv) && localStorage.getItem(SFX_VOLUME_KEY) !== null) {
        this.sfxVolume = Math.max(0, Math.min(1, sv));
      } else if (Number.isFinite(legacyVol) && localStorage.getItem(VOLUME_KEY) !== null) {
        this.sfxVolume = Math.max(0, Math.min(1, legacyVol));
      }

      this.trackChoice = resolveTrackId(localStorage.getItem(TRACK_KEY));
      const lm = localStorage.getItem(LOOP_KEY);
      this.loopMode = lm === "single" ? "single" : "category";
    } catch {
      /* 隐私模式等，忽略 */
    }
  }

  private emit() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  // ── 独立读写（BGM & SFX） ─────────────────────────────────

  getBgmMuted(): boolean {
    return this.bgmMuted;
  }

  getSfxMuted(): boolean {
    return this.sfxMuted;
  }

  getBgmVolume(): number {
    return this.bgmVolume;
  }

  getSfxVolume(): number {
    return this.sfxVolume;
  }

  getLoopMode(): BgmLoopMode {
    return this.loopMode;
  }

  getTrackChoice(): string {
    return this.trackChoice;
  }

  getCurrentSong(): MusicSong | null {
    if (!this.mode) return this.resolveCurrentSong();
    return this.resolveCurrentSong();
  }

  setBgmMuted(next: boolean) {
    this.bgmMuted = next;
    try {
      localStorage.setItem(BGM_MUTE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
    // 白噪走合成，静音要停流（只把 gain 设 0 也能静，但白占一条音频流）
    if (next) {
      this.stopNoise();
    } else if (this.resolveCurrentSong().kind === "noise" && this.mode) {
      this.startBgmFile(true);
    }
    if (this.bgmEl) {
      if (next) {
        this.clearFade();
        this.bgmEl.volume = 0;
        try {
          this.bgmEl.pause();
        } catch {
          /* ignore */
        }
      } else {
        this.startBgmFile(true);
      }
    } else if (!next && this.mode) {
      this.startBgmFile(true);
    }
    this.emit();
  }

  setSfxMuted(next: boolean) {
    this.sfxMuted = next;
    try {
      localStorage.setItem(SFX_MUTE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (next) this.stopRollLoop();
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxLevel(), this.ctx.currentTime, 0.04);
    }
    this.emit();
  }

  setBgmVolume(next: number) {
    this.bgmVolume = Math.max(0, Math.min(1, next));
    try {
      localStorage.setItem(BGM_VOLUME_KEY, String(this.bgmVolume));
    } catch {
      /* ignore */
    }
    if (this.bgmEl && !this.bgmMuted) {
      this.clearFade();
      this.bgmEl.volume = this.fileVolume();
    }
    this.syncNoiseVolume();
    this.emit();
  }

  setSfxVolume(next: number) {
    this.sfxVolume = Math.max(0, Math.min(1, next));
    try {
      localStorage.setItem(SFX_VOLUME_KEY, String(this.sfxVolume));
    } catch {
      /* ignore */
    }
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxLevel(), this.ctx.currentTime, 0.04);
    }
    this.emit();
  }

  setLoopMode(next: BgmLoopMode) {
    this.loopMode = next === "single" ? "single" : "category";
    try {
      localStorage.setItem(LOOP_KEY, this.loopMode);
    } catch {
      /* ignore */
    }
    if (this.bgmEl) {
      this.bgmEl.loop = !!this.rain || this.loopMode === "single";
    }
    this.emit();
  }

  setTrackChoice(id: string) {
    this.trackChoice = resolveTrackId(id);
    if(this.rain){this.rain.song=MUSIC_SONGS.find(x=>x.id===this.trackChoice)!;this.rain.paused=false;this.rain.saved=undefined;}
    try {
      localStorage.setItem(TRACK_KEY, this.trackChoice);
    } catch {
      /* ignore */
    }
    if (!this.bgmMuted) {
      this.startBgmFile(true);
    }
    this.emit();
  }

  // ── 兼容旧 API（供已有调用方使用） ────────────────────────

  getMuted(): boolean {
    return this.bgmMuted && this.sfxMuted;
  }

  setMuted(next: boolean) {
    this.setBgmMuted(next);
    this.setSfxMuted(next);
    try {
      localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  getVolume(): number {
    return this.bgmVolume;
  }

  setVolume(next: number) {
    this.setBgmVolume(next);
    try {
      localStorage.setItem(VOLUME_KEY, String(this.bgmVolume));
    } catch {
      /* ignore */
    }
  }

  // ── 生命周期与自动播放解锁（修死锁） ───────────────────────

  arm() {
    if (typeof window === "undefined" || this.armed) return;
    this.armed = true;
    const onGesture = () => {
      this.warmSfx();
      const ctx = this.ensureCtx();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      if (!this.bgmMuted && this.mode && (!this.bgmUnlocked || this.pendingUnlock || this.bgmEl?.paused)) {
        this.startBgmFile(false);
      }
    };
    this.unlockHandler = onGesture;
    window.addEventListener("pointerdown", onGesture, { passive: true });
    window.addEventListener("keydown", onGesture, { passive: true });
    window.addEventListener("touchstart", onGesture, { passive: true });
  }

  private disarmIfUnlocked() {
    if (typeof window === "undefined" || !this.bgmUnlocked || !this.unlockHandler) return;
    window.removeEventListener("pointerdown", this.unlockHandler);
    window.removeEventListener("keydown", this.unlockHandler);
    window.removeEventListener("touchstart", this.unlockHandler);
    this.unlockHandler = null;
    this.armed = false;
  }

  start(mode: BgmMode = "game") {
    this.mode = mode;
    if (this.bgmMuted) return;
    this.startBgmFile(true);
    this.emit();
  }

  setMode(mode: BgmMode) {
    if (this.mode === mode) return;
    this.start(mode);
  }

  stop() {
    this.mode = null;
    this.clearFade();
    if (this.bgmEl) {
      try {
        this.bgmEl.pause();
      } catch {
        /* ignore */
      }
    }
    this.stopRollLoop();
    this.emit();
  }

  // ── BGM 播放与同类/单曲循环 ────────────────────────────────

  private resolveCurrentSong(): MusicSong {
    if (this.mode === "battle") {
      // 战意也是 4 首曲库：尊重玩家在面板里挑过的战意曲，并允许同类轮换
      const chosen = MUSIC_SONGS.find((s) => s.id === this.trackChoice);
      if (chosen?.category === "battle") return chosen;
      return MUSIC_SONGS.find((s) => s.category === "battle") || MUSIC_SONGS[0];
    }
    return this.rain?.song ?? MUSIC_SONGS.find((s) => s.id === this.trackChoice) ?? MUSIC_SONGS[0];
  }

  private advanceTrackInCategory() {
    const cur = this.resolveCurrentSong();
    const pool = MUSIC_SONGS.filter((s) => s.category === cur.category);
    if (pool.length <= 1) return;
    const idx = pool.findIndex((s) => s.id === cur.id);
    const next = pool[(idx + 1) % pool.length];
    this.trackChoice = next.id;
    try {
      localStorage.setItem(TRACK_KEY, this.trackChoice);
    } catch {
      /* ignore */
    }
    this.emit();
  }

  private clearFade() {
    if (this.fadeTimer != null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private fadeInBgm(targetVol: number, durationMs = 360) {
    if (!this.bgmEl || typeof window === "undefined") return;
    this.clearFade();
    const steps = 12;
    const stepMs = Math.max(16, Math.floor(durationMs / steps));
    let tick = 0;
    this.bgmEl.volume = Math.min(targetVol, 0.02);
    this.fadeTimer = window.setInterval(() => {
      tick += 1;
      if (!this.bgmEl || this.bgmMuted) {
        this.clearFade();
        return;
      }
      const ratio = Math.min(1, tick / steps);
      this.bgmEl.volume = targetVol * ratio;
      if (ratio >= 1) this.clearFade();
    }, stepMs);
  }

  private startBgmFile(withFade: boolean) {
    if(this.mode==="game"&&this.rain?.paused)return;
    if (typeof window === "undefined" || this.bgmMuted) return;
    try {
      /**
       * 白噪先分流（2026-12-12）：这一类没有 mp3，是 WebAudio 实时合成的环境声。
       * 放在这里而不是另起一个入口，是因为所有调用点（选曲、开局、静音恢复、
       * 解锁手势）都会走到 startBgmFile —— 只有一个出口才不会漏。
       */
      const songNow = this.resolveCurrentSong();
      if (songNow.kind === "noise") {
        if (this.bgmEl && !this.bgmEl.paused) this.bgmEl.pause();
        this.startNoise(songNow.noise || "rain");
        this.bgmUnlocked = true;
        return;
      }
      this.stopNoise();

      if (!this.bgmEl) {
        this.bgmEl = new Audio();
        this.bgmEl.preload = "auto";
        this.bgmEl.addEventListener("ended", () => {
          if (this.bgmMuted || !this.mode) return;
          if (!this.rain && this.loopMode === "category") {
            this.advanceTrackInCategory();
          }
          this.startBgmFile(false);
        });
      }
      const song = this.resolveCurrentSong();
      const current = this.bgmEl.getAttribute("src") || "";
      const file = song.file || "";
      if (file && !current.endsWith(file)) {
        this.bgmEl.src = file;
      }
      this.bgmEl.loop = !!this.rain || this.loopMode === "single";
      if(!this.rain&&this.mode==="game"&&this.resumeSong){
        const resume=this.resumeSong;this.resumeSong=undefined;
        if(file===resume.file)this.bgmEl.currentTime=resume.position;
      }
      const targetVol = this.fileVolume();
      if (withFade) this.fadeInBgm(targetVol);
      else this.bgmEl.volume = targetVol;

      const p = this.bgmEl.play();
      if (p && typeof p.then === "function") {
        void p
          .then(() => {
            this.bgmUnlocked = true;
            this.pendingUnlock = false;
            this.disarmIfUnlocked();
          })
          .catch(() => {
            // 浏览器拦住了无手势播放：不要切去无声模式，留待下一次点击拉起
            this.pendingUnlock = true;
            if (!this.armed) this.arm();
          });
      }
    } catch {
      this.pendingUnlock = true;
    }
  }

  // ── 克制交互音效 ──────────────────────────────────────────

  private warmSfx() {
    if (typeof window === "undefined") return;
    const allPaths = [
      ...DICE_SFX,
      ...Object.values(SFX_FILES).map((s) => s.file),
      CHIDUAN_FLY.file,
      ...Object.values(CHIDUAN_LAND).map((s) => s.file),
    ];
    for (const src of allPaths) {
      if (this.sfxEls.has(src)) continue;
      try {
        const el = new Audio(src);
        el.preload = "auto";
        el.volume = 0;
        this.sfxEls.set(src, el);
      } catch {
        /* ignore */
      }
    }
  }

  /** 播一个一次性音效（克隆预热的音频节点，允许连响） */
  private playOneShot(spec: { file: string; gain: number }, rate = 1) {
    if (typeof window === "undefined" || this.sfxMuted || this.sfxVolume <= 0) return;
    this.warmSfx();
    try {
      const base = this.sfxEls.get(spec.file);
      const el = base ? (base.cloneNode(true) as HTMLAudioElement) : new Audio(spec.file);
      el.loop = false;
      el.volume = Math.max(0.02, Math.min(0.7, this.sfxVolume * spec.gain));
      if (rate && Math.abs(rate - 1) > 0.01) el.playbackRate = Math.max(0.8, Math.min(1.25, rate));
      void el.play().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  /** 翅端起飞：一声短促上挑的风（每类发现可给不同速率，同一道光也听听出轻重） */
  chiduanFly(rate = 1) {
    if (this.sfxMuted || this.sfxVolume <= 0) return;
    const now = Date.now();
    if (now - (this.lastSfxAt.chiduanFly || 0) < 110) return;
    this.lastSfxAt.chiduanFly = now;
    this.playOneShot(CHIDUAN_FLY, rate);
  }

  /** 翅端落地：按发现类别给一种音色（物品铜钱 / 人物叮 / 世界书翻页 / 线索相位跃迁…） */
  chiduanLand(kind: string) {
    if (this.sfxMuted || this.sfxVolume <= 0) return;
    const spec = CHIDUAN_LAND[kind] || CHIDUAN_LAND.event;
    const now = Date.now();
    const gate = `land:${kind}`;
    if (now - (this.lastSfxAt[gate] || 0) < 90) return;
    this.lastSfxAt[gate] = now;
    this.playOneShot(spec);
  }

  getLastSfxAt(): number {
    return this.lastAnySfxAt;
  }

  /** 播一个语义音效；rate 用来给连击/重复点击做细微音高变化，避免机械感 */
  playSfx(kind: SfxKind, rate = 1) {
    if (typeof window === "undefined" || this.sfxMuted || this.sfxVolume <= 0) return;
    const spec = SFX_FILES[kind];
    if (!spec) return;
    const now = Date.now();
    if (now - (this.lastSfxAt[kind] || 0) < spec.gate) return;
    this.lastSfxAt[kind] = now;
    if (kind !== "hover") this.lastAnySfxAt = now;
    this.playOneShot(spec, rate);
  }

  // ── 投骰：压低 BGM，骰声独占 ──────────────────────────────

  duckBgm(ms = 1900) {
    if (typeof window === "undefined") return;
    if (this.bgmEl && !this.bgmMuted) {
      this.clearFade();
      this.bgmEl.volume = this.fileVolume() * 0.14;
    }
    if (this.duckTimer != null) window.clearTimeout(this.duckTimer);
    this.duckTimer = window.setTimeout(() => {
      if (this.bgmEl && !this.bgmMuted) this.bgmEl.volume = this.fileVolume();
    }, ms);
  }

  private stopRollLoop() {
    if (this.rollLoopEl) {
      try {
        this.rollLoopEl.pause();
        this.rollLoopEl.currentTime = 0;
      } catch {
        /* ignore */
      }
      this.rollLoopEl = null;
    }
  }

  rollStart() {
    if (this.sfxMuted) return;
    this.duckBgm(2200);
    const ctx = this.ensureCtx();
    this.warmSfx();
    this.rollStartedAt = Date.now();
    if (DICE_SFX.length > 0) {
      this.stopRollLoop();
      const el = this.sfxEls.get(DICE_SFX[Math.floor(Math.random() * DICE_SFX.length)]);
      if (el) {
        try {
          // 起手一声「掷出」：只播一遍，不循环——滚动中的连响交给 rollTick 的实时碰撞声。
          // 循环一段投掷录音会听成卡带的滴答声（2027-01-02 用户令：要实时音效）
          el.loop = false;
          el.volume = Math.min(0.75, this.sfxVolume * 1.0);
          el.currentTime = 0;
          void el
            .play()
            .then(() => {
              this.rollLoopEl = el;
            })
            .catch(() => {});
        } catch {
          /* ignore */
        }
      }
    }
    if (!ctx) return;
    const t = ctx.currentTime;
    this.wood(t, 190, 0.24, 0.34);
    this.noise(t + 0.02, 0.2, 900, 0.14);
  }

  rollTick() {
    if (this.sfxMuted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastTickAt < 0.05) return;
    this.lastTickAt = now;
    // 实时滚动声（2027-01-02）：骰子在空中互碰、落盘、弹起——
    // 起初又密又响，越往后越稀越轻（骰子要停了）。每一次是随机高低木声 + 一点砂砾噪声。
    const elapsed = Date.now() - this.rollStartedAt;
    const decay = Math.exp(-elapsed / 2400);
    const freq = 320 + Math.random() * 560;
    const vol = 0.05 + 0.15 * decay * (0.45 + Math.random() * 0.55);
    this.wood(now, freq, 0.03 + Math.random() * 0.04, vol);
    if (Math.random() < 0.4) this.noise(now + 0.004, 0.028, 2200 + Math.random() * 1800, vol * 0.34);
  }

  rollReveal(label: string) {
    this.stopRollLoop();
    if (this.sfxMuted) return;
    const ctx = this.ensureCtx();
    if (DICE_SFX.length > 0) {
      const el = this.sfxEls.get(DICE_SFX[Math.floor(Math.random() * DICE_SFX.length)]);
      if (el) {
        try {
          el.loop = false;
          el.volume = Math.min(0.8, this.sfxVolume * 1.1);
          el.currentTime = 0;
          void el.play().catch(() => {});
        } catch {
          /* ignore */
        }
      }
    }
    if (!ctx) return;
    const t = ctx.currentTime + 0.06;
    this.duckBgm(1300);
    this.wood(t, 210, 0.12, 0.3); // 骰子落盘的那一下
    this.playSfx("seal"); // 朱印盖下：判定落定
    if (label === "大成功") {
      this.gong(t, 2.1, 0.42);
      this.pluck(587.33, t + 0.02, 1.1, 0.22);
      this.pluck(880.0, t + 0.1, 0.9, 0.12);
    } else if (label === "成功") {
      this.wood(t, 330, 0.2, 0.26);
      this.pluck(440.0, t + 0.02, 0.9, 0.2);
    } else if (label === "勉强成功") {
      this.wood(t, 240, 0.24, 0.22);
    } else if (label === "大失败") {
      this.gong(t, 1.8, 0.38, true);
      this.noise(t, 0.6, 320, 0.18);
    } else {
      this.wood(t, 140, 0.32, 0.28);
    }
  }

  /**
   * 尝试回执落定的一声轻响（2026-12-19）：按判定档位给不同音色。
   * 不是战利品音效、不喧宾夺主——很小声，不压 BGM，只为让「这一拍落了」被听见。
   * 未定也有极轻的一声木片：落了，但还没定，事情还在走。
   */
  attemptReveal(outcome: string) {
    if (this.sfxMuted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    if (outcome === "gained") {
      this.pluck(587.33, t, 0.55, 0.13);
      this.pluck(783.99, t + 0.06, 0.6, 0.09);
    } else if (outcome === "costly") {
      this.wood(t, 260, 0.2, 0.16);
      this.pluck(392.0, t + 0.03, 0.5, 0.1);
    } else if (outcome === "blocked") {
      this.wood(t, 170, 0.26, 0.18);
    } else if (outcome === "fatal") {
      this.gong(t, 1.4, 0.2, true);
    } else {
      this.wood(t, 320, 0.12, 0.1);
    }
  }

  clash(intensity: number) {
    if (this.sfxMuted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const power = Math.max(0.2, Math.min(1, intensity));
    const t = ctx.currentTime;
    this.noise(t, 0.1 + power * 0.12, 3200 + power * 1800, 0.14 + power * 0.18);
    this.blade(t, 1700 + power * 900, 0.16 + power * 0.1, 0.18 + power * 0.18);
    this.blade(t + 0.01, 2600 + power * 1200, 0.12, 0.12 + power * 0.12);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = power > 0.7 ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(150 + power * 60, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.1 + power * 0.12);
    gain.gain.setValueAtTime((0.05 + power * 0.06) * this.sfxLevel(), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16 + power * 0.12);
    osc.connect(gain);
    gain.connect(this.sfxBus || this.master!);
    osc.start(t);
    osc.stop(t + 0.3 + power * 0.15);
  }

  battleSfx(kind: "hit" | "heavy" | "guard" | "evade" | "counter" | "break" | "combo" | "recoil") {
    if (this.sfxMuted) return;
    const ctx = this.ensureCtx();
    if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime;
    if (kind === "heavy") {
      this.clash(1);
      return;
    }
    if (kind === "hit") {
      this.clash(0.65);
      return;
    }
    if (kind === "guard") {
      this.blade(t, 1950, 0.14, 0.16);
      this.blade(t + 0.02, 2860, 0.11, 0.12);
      this.noise(t, 0.05, 3200, 0.1);
      return;
    }
    if (kind === "evade") {
      this.noise(t, 0.14, 1500, 0.12);
      this.noise(t + 0.04, 0.1, 2800, 0.08);
      return;
    }
    if (kind === "break") {
      this.clash(0.95);
      this.blade(t + 0.015, 2900, 0.1, 0.18);
      this.blade(t + 0.06, 860, 0.22, 0.2);
      this.wood(t + 0.03, 210, 0.18, 0.22);
      return;
    }
    if (kind === "counter") {
      this.blade(t, 1800, 0.07, 0.14);
      this.noise(t + 0.055, 0.08, 2000, 0.2);
      this.blade(t + 0.065, 2400, 0.14, 0.18);
      this.wood(t + 0.06, 175, 0.12, 0.14);
      return;
    }
    if (kind === "combo") {
      this.noise(t, 0.07, 2500, 0.18);
      this.blade(t, 2100, 0.1, 0.14);
      this.blade(t + 0.09, 2550, 0.08, 0.12);
      return;
    }
    this.gong(t, 0.22, 0.18, true);
    this.noise(t, 0.09, 1200, 0.14);
  }

  async testSound(): Promise<{ ok: boolean; reason?: string }> {
    this.ensureCtx();
    this.warmSfx();
    const file = SFX_FILES.seal.file;
    try {
      const el = new Audio(file);
      el.loop = false;
      el.volume = Math.max(0.15, Math.min(0.85, this.sfxVolume || 0.45));
      await el.play();
      if (!this.bgmMuted && this.mode && this.bgmEl?.paused) {
        this.startBgmFile(true);
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "浏览器拦截了播放：请先点击页面任意位置再试" };
    }
  }

  discoverChime(kind: "item" | "person" | "insight" | "exp" = "insight") {
    if (this.sfxMuted) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastChimeAt < 1.5) return;
    this.lastChimeAt = now;
    const base = kind === "item" ? 660 : kind === "person" ? 784 : kind === "exp" ? 523.25 : 880;
    this.pluck(base, now, 0.45, 0.08);
    this.pluck(base * 1.5, now + 0.08, 0.4, 0.05);
  }

  // ── 内部音量与合成音色 ────────────────────────────────────

  private sfxLevel(): number {
    return this.sfxMuted ? 0 : Math.min(1.0, this.sfxVolume * 0.9);
  }

  private fileVolume(): number {
    return this.bgmMuted ? 0 : Math.min(0.65, this.bgmVolume * 0.65);
  }

  // ── 白噪合成（2026-12-12）──────────────────────────────────
  //
  // 为什么合成而不是 mp3：雨/火/风/溪是**噪声**，没有旋律也不该循环出接缝。
  // 六秒棕噪 buffer 循环＋单段滤波，体积为零、离线可用、听感连绵不断。

  private noiseNode: { gain: GainNode; stop: () => void } | null = null;

  private noiseLevel(): number {
    return this.bgmMuted ? 0 : Math.min(0.65, this.bgmVolume * 0.65);
  }

  private startNoise(kind: NoiseKind) {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return;
    if (this.noiseNode) return; // 已经在放同一条流，不叠第二份（叠了会越来越响）
    const seconds = 6;
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // 一阶积分成棕噪：比纯白噪柔和，更接近真实的雨与风
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    const preset: Record<NoiseKind, { type: BiquadFilterType; freq: number; q: number }> = {
      rain: { type: "highpass", freq: 1200, q: 0.7 },
      fire: { type: "lowpass", freq: 900, q: 0.9 },
      wind: { type: "lowpass", freq: 480, q: 0.5 },
      stream: { type: "bandpass", freq: 1600, q: 0.8 },
    };
    const p = preset[kind] || preset.rain;
    filter.type = p.type;
    filter.frequency.value = p.freq;
    filter.Q.value = p.q;

    const gain = ctx.createGain();
    gain.gain.value = this.noiseLevel();

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.noiseNode = {
      gain,
      stop: () => {
        try { src.stop(); } catch { /* 已停 */ }
        try { src.disconnect(); filter.disconnect(); gain.disconnect(); } catch { /* ignore */ }
      },
    };
  }

  private stopNoise() {
    if (!this.noiseNode) return;
    try { this.noiseNode.stop(); } catch { /* ignore */ }
    this.noiseNode = null;
  }

  /** 音量/静音变化时同步白噪（否则调了滑块只有 mp3 变、白噪不变） */
  private syncNoiseVolume() {
    if (!this.noiseNode || !this.ctx) return;
    try {
      this.noiseNode.gain.gain.setTargetAtTime(this.noiseLevel(), this.ctx.currentTime, 0.08);
    } catch { /* ignore */ }
  }

  private ensureCtx(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      const created: AudioContext = new AC();
      const master = created.createGain();
      master.gain.value = 0.7;
      master.connect(created.destination);
      const sfxBus = created.createGain();
      sfxBus.gain.value = this.sfxLevel();
      sfxBus.connect(master);
      this.ctx = created;
      this.master = master;
      this.sfxBus = sfxBus;
    }
    const ctx = this.ctx;
    if (!ctx) return null;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    return ctx;
  }

  private pluck(freq: number, at: number, dur: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const osc = ctx.createOscillator();
    const over = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    over.type = "sine";
    over.frequency.value = freq * 2.01;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2200, at);
    filter.frequency.exponentialRampToValueAtTime(700, at + dur);
    const peak = Math.max(0.0002, vol * this.sfxLevel());
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(filter);
    over.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(at);
    over.start(at);
    osc.stop(at + dur + 0.05);
    over.stop(at + dur + 0.05);
  }

  private wood(at: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.45), at + dur);
    gain.gain.setValueAtTime(Math.max(0.0002, vol * this.sfxLevel()), at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  private blade(at: number, freq: number, dur: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, at + dur);
    gain.gain.setValueAtTime(Math.max(0.0002, vol * this.sfxLevel()), at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  private gong(at: number, dur: number, vol: number, dark = false) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const base = dark ? 130 : 220;
    const partials = dark ? [1, 1.51, 2.13] : [1, 1.5, 2.01, 2.66];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = base * p;
      const peak = Math.max(0.0002, (vol / partials.length) * this.sfxLevel());
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(at);
      osc.stop(at + dur + 0.05);
    }
  }

  private noise(at: number, dur: number, cutoff: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const frames = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = cutoff;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0002, vol * this.sfxLevel()), at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    src.start(at);
    src.stop(at + dur + 0.02);
  }
}

export const gameAudio = new GameAudio();
