import { it, expect } from "vitest";
import { gameAudio } from "./game-audio";
it("曲台与原曲共用播放器，离楼恢复偏好，旧场景退出不打断新场景", () => {
  const id = gameAudio.getTrackChoice(),
    original = gameAudio.getCurrentSong()?.id;
  const leave = gameAudio.enterRain();
  expect(gameAudio.getCurrentSong()?.id).toBe("wuxia-rain");
  gameAudio.playRain("window");
  expect(gameAudio.getCurrentSong()?.file).toBe("/rain-west-window.mp3");
  const back = gameAudio.enterRain();
  leave();
  gameAudio.playRain("curtain");
  expect(gameAudio.getCurrentSong()?.title).toBe("隔帘听雨");
  gameAudio.playRain("pause");
  expect(gameAudio.getRainPaused()).toBe(true);
  gameAudio.setMode("battle");
  expect(gameAudio.getCurrentSong()?.category).toBe("battle");
  gameAudio.setMode("game");
  expect(gameAudio.getRainPaused()).toBe(true);
  back();
  expect(gameAudio.getTrackChoice()).toBe(id);
  expect(gameAudio.getCurrentSong()?.id).toBe(original);
  gameAudio.stop();
});
