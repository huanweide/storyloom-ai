"use client";
import type { Emblem } from "@/core/game/sect-state";
const inks = { 朱: "#903b2b", 墨: "#252527", 青: "#205453", 金: "#8a611c" };
export function Insignia({ emblem, size = 34 }: { emblem: Emblem; size?: number }) {
  const frame =
    emblem.shape === "菱"
      ? "M32 1L63 32 32 63 1 32Z"
      : emblem.shape === "圆"
        ? "M32 2a30 30 0 1 0 .1 0Z"
        : "M6 4H58L61 7V57L58 60H6L3 57V7Z";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-label={emblem.mark + "印"}
      role="img"
      style={{ flex: "none", verticalAlign: "middle" }}
    >
      <path d={frame} fill={inks[emblem.tone]} stroke="#b58d50" strokeWidth="2" />
      <path d={frame} transform="translate(4 4) scale(.875)" fill="none" stroke="#f5d091" />
      <path d="M26 12L32 9 38 12M26 52L32 55 38 52" fill="none" stroke="#f8d599" strokeWidth="2" />
      <text
        x="32"
        y="34"
        dominantBaseline="middle"
        textAnchor="middle"
        fontFamily="KaiTi,SimSun,serif"
        fontWeight="bold"
        fontSize={emblem.mark.length > 1 ? 17 : 29}
        fill="#fff1c9"
      >
        {emblem.mark}
      </text>
    </svg>
  );
}
export function SectIdentity({
  title,
  setTitle,
  value,
  change,
}: {
  title: string;
  setTitle: (t: string) => void;
  value: Emblem;
  change: (e: Emblem) => void;
}) {
  return (
    <div className="pb-row" style={{ alignItems: "center" }}>
      <Insignia size={48} emblem={{ ...value, mark: value.mark || title[0] || "印" }} />
      <input
        aria-label="门名"
        className="pb-input"
        placeholder="门名"
        maxLength={24}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        aria-label="印文"
        className="pb-input pb-input-sm"
        placeholder="印文"
        maxLength={2}
        value={value.mark}
        onChange={(e) => change({ ...value, mark: e.target.value })}
      />
      <select
        className="pb-input pb-input-sm"
        aria-label="印色"
        value={value.tone}
        onChange={(e) => change({ ...value, tone: e.target.value as Emblem["tone"] })}
      >
        {Object.keys(inks).map((x) => (
          <option key={x} value={x}>
            {x}印
          </option>
        ))}
      </select>
      <select
        className="pb-input pb-input-sm"
        aria-label="印形"
        value={value.shape}
        onChange={(e) => change({ ...value, shape: e.target.value as Emblem["shape"] })}
      >
        {["方", "圆", "菱"].map((x) => (
          <option key={x} value={x}>
            {x}形
          </option>
        ))}
      </select>
    </div>
  );
}
