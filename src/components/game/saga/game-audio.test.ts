import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  gameAudio,
  MUSIC_CATEGORIES,
  MUSIC_SONGS,
  SFX_FILES,
  resolveTrackId,
  type NoiseKind,
  type SfxKind,
} from "./game-audio";

const PUBLIC = path.join(process.cwd(), "public");
const assetSize = (url: string) => {
  const file = path.join(PUBLIC, url.replace(/^\//, ""));
  return fs.existsSync(file) ? fs.statSync(file).size : 0;
};

/**
 * 曲库与音效契约（2027-01-02 全站音效 + 开源古风曲库升级版）。
 *
 * 钉四件事：
 *   ① 六个分类都在，且每类至少 3 首**真的能播**的东西——空分类或单曲分类就是点了没得切；
 *   ② mp3 走 /audio/bgm/，白噪走合成（kind=noise 且带 noise 参数、不带 file），
 *      且每个 mp3 文件真实落盘、非空（防止引用了下载失败的空文件）；
 *   ③ 古风三分库（武侠/仙侠/修仙）合计至少 9 首开源曲目；
 *   ④ 交互音效覆盖全套语义（悬停/按下/确认/取消/关闭/切换/页签/报错/成功/问号/叹号/翻页/滚动/落点），
 *      每个 wav 都真实落盘；旧曲目 id 仍能迁移，老存档不炸。
 */
describe("game-audio", () => {
  it("六类都在，且每一类至少 3 首可播曲目", () => {
    expect(MUSIC_CATEGORIES.map((c) => c.id)).toEqual(["wuxia", "xianxia", "xiuxian", "noise", "pop", "battle"]);
    for (const cat of MUSIC_CATEGORIES) {
      const songs = MUSIC_SONGS.filter((s) => s.category === cat.id);
      expect(songs.length, `分类 ${cat.label} 曲目不足 3 首`).toBeGreaterThanOrEqual(3);
      for (const s of songs) {
        const playable = s.kind === "noise" ? Boolean(s.noise) : Boolean(s.file);
        expect(playable, `${s.title} 没有播放源`).toBe(true);
      }
    }
  });

  it("所有 BGM 文件真实落盘且非空；白噪是合成、不占磁盘素材", () => {
    const noise = MUSIC_SONGS.filter((s) => s.category === "noise");
    expect(noise.length).toBe(4);
    const kinds: NoiseKind[] = ["rain", "fire", "wind", "stream"];
    expect(noise.map((s) => s.noise).sort()).toEqual([...kinds].sort());
    for (const s of noise) {
      expect(s.file).toBeUndefined();
      expect(s.kind).toBe("noise");
    }
    for (const s of MUSIC_SONGS.filter((x) => x.category !== "noise")) {
      expect(s.file?.startsWith("/audio/bgm/")).toBe(true);
      expect(assetSize(s.file!), `${s.title} 的音频文件缺失或为空: ${s.file}`).toBeGreaterThan(10000);
    }
  });

  it("古风三分库各 ≥3 首开源曲目，战意与轻流行也各 ≥3 首", () => {
    for (const cat of ["wuxia", "xianxia", "xiuxian", "pop", "battle"] as const) {
      expect(MUSIC_SONGS.filter((s) => s.category === cat).length, `${cat} 曲目不足`).toBeGreaterThanOrEqual(3);
    }
    const guofeng = MUSIC_SONGS.filter((s) => ["wuxia", "xianxia", "xiuxian"].includes(s.category));
    expect(guofeng.length).toBeGreaterThanOrEqual(9);
    const ids = MUSIC_SONGS.map((s) => s.id);
    expect(new Set(ids).size, "曲目 id 不得重复").toBe(ids.length);
  });

  it("全站语义音效齐全，且每个 wav 都真实落盘", () => {
    const required: SfxKind[] = [
      "modal", "click", "story", "chat", "seal",
      "hover", "press", "confirm", "cancel", "close",
      "toggle", "tab", "error", "success", "question",
      "alert", "scroll", "paper", "drop",
    ];
    for (const kind of required) {
      const spec = SFX_FILES[kind];
      expect(spec, `缺少语义音效 ${kind}`).toBeTruthy();
      expect(spec.file.startsWith("/audio/sfx/")).toBe(true);
      expect(assetSize(spec.file), `${kind} 音效文件缺失或为空`).toBeGreaterThan(500);
      expect(spec.gate).toBeGreaterThan(0);
    }
  });

  it("migrates legacy track ids cleanly", () => {
    expect(resolveTrackId("cycle")).toBe("wuxia-moon");
    expect(resolveTrackId("song-pine")).toBe("wuxia-moon");
    expect(resolveTrackId("song-moon")).toBe("wuxia-rain");
    expect(resolveTrackId("song-blade")).toBe("battle-strike");
    expect(resolveTrackId("pop-golden")).toBe("pop-golden");
    expect(resolveTrackId("noise-rain")).toBe("noise-rain");
    expect(resolveTrackId("wuxia-liyan")).toBe("wuxia-liyan");
    expect(resolveTrackId("xianxia-jade")).toBe("xianxia-jade");
    expect(resolveTrackId("battle-boss")).toBe("battle-boss");
    expect(resolveTrackId("unknown-xyz")).toBe("wuxia-moon");
  });

  it("keeps BGM and SFX mute/volume controls independent", () => {
    gameAudio.setBgmMuted(false);
    gameAudio.setSfxMuted(false);
    gameAudio.setBgmVolume(0.4);
    gameAudio.setSfxVolume(0.6);

    gameAudio.setBgmMuted(true);
    expect(gameAudio.getBgmMuted()).toBe(true);
    expect(gameAudio.getSfxMuted()).toBe(false);
    expect(gameAudio.getMuted()).toBe(false);

    gameAudio.setSfxMuted(true);
    expect(gameAudio.getMuted()).toBe(true);

    gameAudio.setBgmVolume(0.22);
    expect(gameAudio.getBgmVolume()).toBeCloseTo(0.22);
    expect(gameAudio.getSfxVolume()).toBeCloseTo(0.6);

    gameAudio.setLoopMode("single");
    expect(gameAudio.getLoopMode()).toBe("single");
    gameAudio.setLoopMode("category");
    expect(gameAudio.getLoopMode()).toBe("category");
  });
});
