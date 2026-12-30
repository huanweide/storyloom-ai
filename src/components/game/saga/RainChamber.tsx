"use client";
import { useState, useEffect } from "react";
import { Doll3D, type PartnerState } from "./Doll3D";
import {canRehearse} from "@/core/game/yunxi";
import {useRoster3D} from "./YunxiCast";
import { pairMotion } from "@/core/game/pair-runtime";
import { resolveActionForButton } from "@/core/game/action-model-registry";
import css from "./RainDesk.module.css";

const linkText = {
  loading: "同伴载入中",
  aligning: "双人对位中",
  linked: "双人动作已衔接",
  failed: "同伴未载入，保留单人视角",
};
// 仅展示服务端已经生效的动作。切换镜头或重置姿态不触发新回合。
export default function RainChamber({
  seat,
  self,
  busy,
}: {
  seat: Record<string, any>;
  self: string;
  busy: boolean;
}) {
  const [back, turn] = useState(false),
    [mine, showSelf] = useState(false),
    [stance, stand] = useState("sit");
  const [near, zoom] = useState(false);
  const [view, reset] = useState(0),
    [paused, pause] = useState(false),
    [state, report] = useState<PartnerState>("loading");
  const agreed = !!seat.agreed && !seat.art && !seat.refused;
  const high = seat.beat?.level === 100,
    rested = seat.beat?.ended;
  const last =
      agreed && !high && !rested && seat.lead !== "partner" && seat.mine !== seat.gender ? seat.last : "",
    motion = pairMotion(last);
  const pair = seat.mine !== seat.gender && motion !== "none";
  const swap = pair ? seat.gender === "male" : mine;
  const actor = swap ? self : seat.name;
  const roster=useRoster3D();
  const gender = swap ? seat.mine : seat.gender,
    attire = swap ? seat.selfAttire : seat.attire;
  const interaction = agreed && !swap && !last ? seat.gesture : "";
  useEffect(() => {
    zoom(interaction === "kiss");
  }, [interaction, seat.pulse]);
  const line = seat.lines?.at(-1);
  const mood = high
    ? "shy"
    : rested
      ? "happy"
      : seat.beat?.result === "hold"
        ? "glance"
        : agreed && seat.last
          ? "aroused"
          : interaction === "kiss"
            ? "aroused"
            : interaction === "decline"
              ? "pout"
              : swap
                ? "auto"
                : line?.change > 0
                  ? "happy"
                  : line?.change < 0
                    ? "pout"
                    : line
                      ? "curious"
                      : "auto";
  const pose = pair ? (last === "cowgirl" ? "stand" : "legsUp") : stance;
  const labels = high
    ? "临界 · 等待回应"
    : rested
      ? "收势 · 歇息"
      : seat.beat?.result === "hold"
        ? "留春 · 放缓"
        : interaction === "kiss"
          ? "亲吻 · 唇上水光"
          : interaction === "touch"
            ? "轻抚"
            : pair
              ? linkText[state]
              : last
                ? "单人姿态"
                : stance === "lie"
                  ? "卧姿"
                  : stance === "stand"
                    ? "站姿"
                    : "入座";
  useEffect(() => {
    pause(false);
    report("loading");
  }, [pair, last, seat.pulse]);
  useEffect(() => {
    if (!agreed) showSelf(false);
  }, [agreed]);
  return (
    <div
      className={css.booth}
      data-actor={actor}
      data-mood={mood}
      data-stance={pose}
      data-level={seat.beat?.level || 0}
      data-coat={swap ? "self" : seat.coatOff ? "off" : "on"}
    >
      <div className={css.cameras}>
        <strong>
          {agreed ? "帘内" : "席间"} · {actor}
        </strong>
        {!pair && <button onClick={() => showSelf(!mine)}>{mine ? "看对方" : "看本人"}</button>}
        {!pair &&
          [
            ["sit", "入座"],
            ["lie", "躺下"],
            ["stand", "起身"],
          ].map(([id, t]) => (
            <button key={id} aria-pressed={stance === id} onClick={() => stand(id)}>
              {t}
            </button>
          ))}
        {!pair && (
          <button
            aria-pressed={near}
            onClick={() => {
              turn(false);
              zoom(!near);
            }}
          >
            {near ? "全身" : "近景"}
          </button>
        )}
        <button onClick={() => turn(!back)}>{back ? "正面" : "背面"}</button>
        <button
          onClick={() => {
            zoom(false);
            turn(false);
            reset((x) => x + 1);
          }}
        >
          复位
        </button>
        {pair && (
          <button aria-pressed={paused} onClick={() => pause(!paused)}>
            {paused ? "继续动作" : "暂停动作"}
          </button>
        )}
      </div>
      <div className={css.chamber} aria-label="席间三维场景" data-private={agreed}>
        <Doll3D actorName={actor} wardrobeBody={canRehearse(roster.sheets[actor])}
          key={actor + gender}
          gender={gender}
          portrait={near && !pair}
          actorHair={swap ? seat.selfHair : seat.hair}
          kissGlow={interaction === "kiss"}
          stage="ward"
          showcase={false}
          allowTouch={false}
          hideControls
          pose={pose}
          side={back ? "back" : "front"}
          viewKey={view}
          gesture={mood}
          arousal={agreed ? seat.beat?.level || 0 : 0}
          rainTempo={agreed && seat.last && !high && !rested ? seat.beat?.tempo : undefined}
          freePose={last === "intercrural" && stance === "sit" ? "lie_side" : "none"}
          attire={attire}
          wounds={attire?.wounds || []}
          restraints={attire?.restraints || []}
          pairPartner={pair ? { attire: swap ? seat.attire : seat.selfAttire } : undefined}
          pairPaused={paused}
          pairHold={busy}
          onPairState={report}
          reactionPulse={
            rested && line?.kind === "cadence"
              ? "climax"
              : ((!high && seat.last) || interaction === "touch") && seat.pulse
                ? "shiver"
                : "none"
          }
          pulseKey={rested || seat.last || interaction === "touch" ? seat.pulse || 0 : 0}
          contactMove={pair && (motion === "foot" || motion === "hand") ? motion : "none"}
          contactKey={last ? seat.pulse || 0 : 0}
          penetrateMove={pair && (motion === "anus" || motion === "vagina") ? motion : "none"}
          penetrateKey={last ? seat.pulse || 0 : 0}
        />
      </div>
      <div className={css.caption}>
        <span role="status">{paused ? "动作已暂停" : labels}</span>
        <span>
          {(() => {
            const slotDef = resolveActionForButton(last || interaction || "");
            return slotDef ? `当前动作 · ${slotDef.brothelName}` : "拖动环绕　滚轮缩放";
          })()}
        </span>
      </div>
      {line && (
        <p className={css.echo}>
          {seat.name}　{line.reply}
        </p>
      )}
    </div>
  );
}
