import { describe, expect, it } from "vitest";
import { gameAudio, MUSIC_CATEGORIES, MUSIC_SONGS, planImpact, resolveTrackId, type NoiseKind } from "./game-audio";

/**
 * 曲库契约（2026-12-12 扩充后）。
 *
 * 用户要「武侠/仙剑奇侠传/修仙/纯音乐白噪，多添加几种」。这里钉三件事：
 *   ① 六个分类都在，且每一类**至少有一首能播的东西**——空分类就是点了没反应的按钮；
 *   ② mp3 走 /audio/bgm/，白噪走合成（kind=noise 且带 noise 参数、不带 file）；
 *   ③ 旧曲目 id 仍然能迁移，老存档不炸。
 */
/**
 * 3 下弹跳撞击音规划（2026-12-16「只跳 3 下、实时演算、不要吵」）。
 * 纯函数验证：不靠耳朵、不靠真机，钉住"计划好的三下"和速度缩放边界。
 */
describe("planImpact · 3 下受控撞击音", () => {
  it("恰好 3 下：越接近停稳，音越低、越短、越轻", () => {
    const one = planImpact(1, 450);
    const two = planImpact(2, 450);
    const three = planImpact(3, 450);
    expect([one.ordinal, two.ordinal, three.ordinal]).toEqual([1, 2, 3]);
    expect(one.freq).toBeGreaterThan(two.freq);
    expect(two.freq).toBeGreaterThan(three.freq);
    expect(one.dur).toBeGreaterThan(two.dur);
    expect(two.dur).toBeGreaterThan(three.dur);
    expect(one.gain).toBeGreaterThan(two.gain);
    expect(two.gain).toBeGreaterThan(three.gain);
  });

  it("速度实时演算：撞得越狠越响越亮，但限幅防爆音", () => {
    const soft = planImpact(1, 0);
    const mid = planImpact(1, 450);
    const hard = planImpact(1, 5000); // 超过 900 必须被 clamp
    expect(hard.gain).toBeGreaterThan(mid.gain);
    expect(mid.gain).toBeGreaterThan(soft.gain);
    expect(hard.freq).toBeGreaterThan(mid.freq);
    // 上限封顶：5000 和 900 结果一致
    expect(planImpact(1, 5000).gain).toBeCloseTo(planImpact(1, 900).gain);
    expect(hard.gain).toBeLessThan(0.3); // 单下绝不超过 0.3，叠 3 下也不吵
  });

  it("序号越界收敛到 1..3，不产生第 4 下的声音", () => {
    expect(planImpact(0, 300).ordinal).toBe(1);
    expect(planImpact(99, 300).ordinal).toBe(3);
    expect(planImpact(2.4, 300).ordinal).toBe(2); // round
  });
});

describe("game-audio", () => {
  it("六类都在，且每一类都有可播曲目", () => {
    expect(MUSIC_CATEGORIES.map((c) => c.id)).toEqual(["wuxia", "xianxia", "xiuxian", "noise", "pop", "battle"]);
    for (const cat of MUSIC_CATEGORIES) {
      const songs = MUSIC_SONGS.filter((s) => s.category === cat.id);
      expect(songs.length, `分类 ${cat.label} 没有曲目`).toBeGreaterThan(0);
      // 每首要么有文件、要么是合成白噪，不许两样都没有
      for (const s of songs) {
        const playable = s.kind === "noise" ? Boolean(s.noise) : Boolean(s.file);
        expect(playable, `${s.title} 没有播放源`).toBe(true);
      }
    }
  });

  it("白噪是合成，不占磁盘素材；mp3 都在 /audio/bgm/ 下", () => {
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
    }
  });

  it("古风三首分到武侠/仙侠/修仙，各自有歌", () => {
    expect(MUSIC_SONGS.filter((s) => s.category === "wuxia").length).toBe(1);
    expect(MUSIC_SONGS.filter((s) => s.category === "xianxia").length).toBe(1);
    expect(MUSIC_SONGS.filter((s) => s.category === "xiuxian").length).toBe(1);
    expect(MUSIC_SONGS.filter((s) => s.category === "pop").length).toBe(2);
    expect(MUSIC_SONGS.filter((s) => s.category === "battle").length).toBe(1);
  });

  it("migrates legacy track ids cleanly", () => {
    expect(resolveTrackId("cycle")).toBe("wuxia-moon");
    expect(resolveTrackId("song-pine")).toBe("wuxia-moon");
    expect(resolveTrackId("song-moon")).toBe("wuxia-rain");
    expect(resolveTrackId("song-blade")).toBe("battle-strike");
    expect(resolveTrackId("pop-golden")).toBe("pop-golden");
    expect(resolveTrackId("noise-rain")).toBe("noise-rain");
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
