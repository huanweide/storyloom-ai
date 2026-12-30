"use client";
import { useSyncExternalStore } from "react";
import { gameAudio } from "./game-audio";
const subscribe = (f: () => void) => gameAudio.subscribe(f);
const current = () =>
  gameAudio.getBgmMuted()
    ? "已静音"
    : gameAudio.getRainPaused()
      ? "已歇曲"
      : gameAudio.getCurrentSong()?.title || "";
export function RainMusic({ choose = false }: { choose?: boolean }) {
  const title = useSyncExternalStore(subscribe, current, () => "");
  return (
    <div data-testid="rain-music">
      <small aria-live="polite">楼中乐声 · {title}</small>{" "}
      {choose && (
        <>
          <button onClick={() => gameAudio.playRain("window")}>弹《雨过西窗》</button>
          <button onClick={() => gameAudio.playRain("curtain")}>弹《隔帘听雨》</button>
        </>
      )}
      <button onClick={() => gameAudio.playRain("hall")}>楼中原曲</button>
      <button onClick={() => gameAudio.playRain("pause")}>歇曲</button>
      {title === "已静音" && <button onClick={() => gameAudio.setBgmMuted(false)}>开启配乐</button>}
    </div>
  );
}
