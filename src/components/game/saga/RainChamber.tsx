"use client";
import { Doll3D } from "./Doll3D";
import { pairMotion } from "@/core/game/pair-runtime";
import css from "./RainDesk.module.css";
export default function RainChamber({ seat }: { seat: Record<string, any> }) {
  const move = pairMotion(seat.last),
    pair = seat.mine !== seat.gender && move !== "none";
  const swap = pair && seat.gender === "male";
  const contact = pair && (move === "foot" || move === "hand") ? move : "none";
  const penetration = pair && (move === "anus" || move === "vagina") ? move : "none";
  return (
    <div className={css.chamber} aria-label="红帐厢房">
      <Doll3D
        key={seat.name + String(swap)}
        gender={swap ? seat.mine : seat.gender}
        stage="ward"
        showcase={false}
        allowTouch={false}
        hideControls
        pose={seat.last === "cowgirl" ? "stand" : "legsUp"}
        freePose={seat.last === "intercrural" ? "lie_side" : "none"}
        attire={swap ? seat.selfAttire : seat.attire}
        pairPartner={pair ? { attire: swap ? seat.attire : seat.selfAttire } : undefined}
        reactionPulse={seat.pulse ? "shiver" : "none"}
        pulseKey={seat.pulse || 0}
        contactMove={contact}
        contactKey={seat.pulse || 0}
        penetrateMove={penetration}
        penetrateKey={seat.pulse || 0}
      />
    </div>
  );
}
