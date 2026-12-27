// 门牌缺整幅原画时，在原有街景前画一个可点击的实物近景。物件按工作台摆放。
import { useId } from "react";

const layouts: Record<string, string> = {
  "tea/stall": "青瓷茶壶 pot tea tea",
  "tea/stove": "煎茶炉 burner pot tea",
  "tea/corner": "残局 board tea tea",
  "shop/counter": "戥秤 scale vial herbs",
  "shop/cabinet": "百子柜 drawers vial vial",
  "shop/yard": "晒药匾 herbs herbs tray",
  "shop/still": "药灶 burner vial herbs",
  "sword/counter": "断刃 blade blade seal",
  "sword/forge": "淬火炉 burner blade blade",
  "sword/rack": "藏剑架 rack blade paper",
  "merchant/stall": "杂货箱 chest fabric pot",
  "merchant/wagon": "封箱 chest chest seal",
  "merchant/ledger": "货簿 ledger seal paper",
  "cloth/hall": "绸缎架 fabric fabric fabric",
  "cloth/fitting": "试衣镜 mirror fabric spool",
  "cloth/pattern": "裁样案 paper spool fabric",
  "erotic-shop/shopfront": "饰物匣 chest spool bead",
  "erotic-shop/backroom": "扣环 mirror bead spool",
  "erotic-shop/tailor": "针线架 spool spool bead",
  "blackmarket/lane": "接头风灯 lamp chest paper",
  "black/counter": "暗柜 lamp seal bead",
  "black/vault": "禁物匣 chest lamp chest",
  "black/door": "夜路图 paper lamp seal",
  "slave/floor": "木牌架 tags paper seal",
  "slave/pen": "水桶 bucket tea paper",
  "slave/book": "契书 ledger paper seal",
  "workshop/bench": "榫卯台 mallet chest mallet",
  "workshop/stores": "木料架 timber timber mallet",
  "bank/counter": "银秤 scale ledger seal",
  "bank/escrow": "锁柜 drawers chest seal",
};
export function TownStillLife({ code, open }: { code: string; open: () => void }) {
  const id = useId().replace(/[^a-z0-9]/gi, "");
  const layout = layouts[code];
  if (!layout) return null;
  const [name, ...props] = layout.split(" ");
  const paint = (tag: string) => "url(#" + id + tag + ")";
  const gold = paint("gold"),
    wood = paint("wood"),
    jade = paint("jade"),
    ink = "#221912",
    paper = "#efd7a5";
  const many = (n: number) => Array.from({ length: n }, (_, i) => i);
  function draw(p: string) {
    switch (p) {
      case "drawers":
        return (
          <g>
            <rect x="-94" y="-179" width="188" height="178" fill={ink} />
            {many(20).map((i) => (
              <g
                key={i}
                transform={
                  "translate(" + (-90 + (i % 4) * 45) + " " + (-175 + Math.floor(i / 4) * 35) + ")"
                }
              >
                <rect width="43" height="33" fill={wood} />
                <path fill={paper} d="M11 6h21v9H11z" />
                <circle cx="21" cy="22" r="4" fill={gold} />
              </g>
            ))}
          </g>
        );
      case "blade":
      case "rack":
        return (
          <g>
            {many(p === "rack" ? 3 : 1).map((i) => (
              <g
                key={i}
                transform={
                  "translate(" + (-26 * i + 14) + " 0) rotate(" + (p === "rack" ? 14 : -31) + ")"
                }
              >
                <path d="M-9 -139L0 -201L10 -139L7 -48H-7Z" fill={jade} />
                <path d="M0 -180V-50" stroke="#ffefbd" />
                <rect x="-5" y="-48" width="10" height="48" fill={wood} />
                <path fill={gold} d="M-28 -57Q0 -42 28 -57V-44Q0 -34 -28 -44Z M-9 -9H9V0H-9Z" />
              </g>
            ))}
          </g>
        );
      case "herbs":
        return (
          <g>
            {many(11).map((i) => (
              <path
                key={i}
                fill={i % 2 ? "#648863" : "#9da870"}
                transform={"rotate(" + (i * 13 - 65) + ")"}
                d="M0 0Q-30 -85 5 -145Q24 -46 0 0Z"
              />
            ))}
            <path d="M-69 -50H69L46 0H-46Z" fill={wood} />
          </g>
        );
      case "tray":
      case "board":
      case "paper":
        return (
          <g transform="skewX(-17)">
            <path d="M-79 -115H76V0H-79Z" fill={p === "board" ? gold : paper} />
            {many(10).map((i) => (
              <path
                key={i}
                d={
                  "M-68 " +
                  (-108 + i * 11) +
                  "h133" +
                  (p === "board" ? " M" + (-67 + i * 14) + " -108v99" : "")
                }
                stroke="#673e28"
                opacity=".65"
                strokeWidth="1.2"
              />
            ))}
            {p === "board" ? (
              many(10).map((i) => (
                <circle
                  key={i}
                  r="6"
                  cx={-53 + ((i * i + 2) % 7) * 14}
                  cy={-97 + i * 9}
                  fill={i % 2 ? paper : ink}
                />
              ))
            ) : (
              <rect x="30" y="-45" width="27" height="27" fill="#ad442d" />
            )}
          </g>
        );
      case "lamp":
        return (
          <g>
            <path d="M-40 -146Q0 -239 40 -146" fill="none" stroke={gold} strokeWidth="7" />
            <path d="M-39 -140Q-89 -92 -41 -24H41Q89 -92 39 -140Z" fill={paint("light")} />
            {[-1, 0, 1].map((n) => (
              <path
                key={n}
                d={"M" + n * 22 + " -140q" + n * 25 + " 60 0 116"}
                fill="none"
                stroke="#983b20"
              />
            ))}
            <path d="M-44 -150H44V-137H-44ZM-46 -26H46V-7H-46Z" fill={gold} />
          </g>
        );
      case "mirror":
        return (
          <g>
            <path d="M-54 0Q0 -72 54 0Z" fill={wood} />
            <ellipse cy="-106" rx="69" ry="84" fill={jade} stroke={gold} strokeWidth="11" />
            <path d="M-39 -90L15 -166M-21 -75L26 -142" stroke="#ebe7c8" opacity=".6" strokeWidth="9" />
          </g>
        );
      case "pot":
      case "burner":
        return (
          <g>
            {p === "pot" ? (
              <path
                d="M-35 -54Q-96 -71 -96 -116L-78 -116Q-68 -76 -33 -99M35 -98C124 -137 107 -29 40 -40"
                fill={jade}
                stroke={gold}
                strokeWidth="7"
              />
            ) : (
              <path d="M-50 0V-79H50V0Z" fill={wood} />
            )}
            <path d="M-47 -106Q-92 -64 -41 -36H41Q92 -64 47 -106Z" fill={p === "pot" ? jade : wood} />
            <path d="M-50 -106Q0 -140 50 -106Z" fill={gold} />
            <circle cy="-127" r="8" fill={gold} />
            {p === "burner" ? (
              <ellipse cy="-21" rx="27" ry="11" fill={paint("light")} />
            ) : (
              <path d="M-37 -35H37L30 -18H-30Z" fill={jade} />
            )}
            <path
              d="M14 -141q22 -20 0 -39t0 -43"
              stroke="#fff4d7"
              strokeWidth="7"
              opacity=".38"
              fill="none"
            />
          </g>
        );
      case "bucket":
      case "tea":
        return (
          <g>
            {p === "bucket" && (
              <path d="M-59 -75V-147H59V-75" stroke={wood} strokeWidth="9" fill="none" />
            )}
            <path d="M-62 -75Q-53 -13 -29 0H29Q53 -13 62 -75Z" fill={p === "tea" ? jade : wood} />
            <ellipse
              cy="-75"
              rx="62"
              ry="13"
              fill={p === "tea" ? "#8d4621" : jade}
              stroke={gold}
              strokeWidth="5"
            />
          </g>
        );
      case "scale":
        return (
          <g>
            <path d="M0 0V-167M-90 -146L87 -169M-43 -5H43" stroke={gold} strokeWidth="10" />
            {[-1, 1].map((n) => (
              <g key={n} transform={"translate(" + n * 77 + " " + -n * 10 + ")"}>
                <path d="M-38 -51L0 -155L38 -51" stroke={gold} fill="none" />
                <path d="M-42 -53H42Q0 11 -42 -53Z" fill={gold} />
              </g>
            ))}
          </g>
        );
      case "chest":
        return (
          <g>
            <rect x="-81" y="-116" width="162" height="116" rx="12" fill={wood} />
            <path d="M-65 -116H-51V0H-65ZM65 -116H51V0H65ZM-81 -78H81V-71H-81Z" fill={gold} />
            <rect x="-15" y="-84" width="30" height="40" rx="4" fill={gold} />
            <circle r="5" cy="-64" />
          </g>
        );
      case "bead":
        return (
          <g>
            {many(12).map((i) => (
              <circle
                key={i}
                transform={"rotate(" + i * 30 + " 0 -66)"}
                cy="-119"
                r="15"
                fill={i % 3 === 0 ? gold : jade}
              />
            ))}
          </g>
        );
      case "spool":
      case "vial":
      case "seal":
        return (
          <g>
            <path
              d="M-19 -120H19V-90Q47 -86 44 -58L38 0H-38L-44 -58Q-47 -86 -19 -90Z"
              fill={p === "vial" ? jade : "#973b2d"}
            />
            <rect x="-23" y="-127" width="46" height="20" fill={gold} />
            <rect x="-40" y="-60" width="80" height="33" fill={p === "spool" ? gold : paper} />
          </g>
        );
      case "mallet":
        return (
          <g transform="rotate(32)">
            <rect x="-10" y="-155" width="20" height="160" fill={wood} />
            <rect x="-64" y="-165" width="128" height="64" rx="5" fill={gold} />
          </g>
        );
      case "tags":
        return (
          <g>
            {many(4).map((i) => (
              <g key={i} transform={"translate(" + (i * 39 - 78) + " 0)"}>
                <rect y="-145" width="36" height="135" rx="4" fill={wood} />
                <circle cy="-126" cx="18" r="5" fill={gold} />
                <path d="M18 -120v95" stroke={paper} strokeWidth="10" />
              </g>
            ))}
          </g>
        );
      default:
        return (
          <g>
            {many(4).map((i) => (
              <g key={i} transform={"translate(" + (i % 2) * 12 + " " + -35 * i + ")"}>
                <rect
                  x="-84"
                  y="-36"
                  width="161"
                  height="36"
                  rx="7"
                  fill={
                    p === "ledger"
                      ? jade
                      : p === "fabric"
                        ? ["#a1382d", "#dea474", "#255057", "#a57a4e"][i]
                        : wood
                  }
                />
                <rect x="-57" y="-36" width="13" height="36" fill={gold} />
                <rect x="49" y="-36" width="12" height="36" fill={gold} />
              </g>
            ))}
          </g>
        );
    }
  }
  return (
    <button className="fv-still" onClick={open} aria-label={name + " · 查看现场行动"}>
      <svg aria-hidden="true" viewBox="0 0 470 330">
        <defs>
          {Object.entries({
            gold: ["#69411c", "#f2c778", "#925525"],
            wood: ["#321c16", "#85482b", "#42251c"],
            jade: ["#284342", "#a7c4ae", "#345651"],
          }).map(([k, c]) => (
            <linearGradient id={id + k} key={k}>
              <stop stopColor={c[0]} />
              <stop offset=".38" stopColor={c[1]} />
              <stop offset="1" stopColor={c[2]} />
            </linearGradient>
          ))}
          <radialGradient id={id + "light"}>
            <stop stopColor="#fff6a8" />
            <stop offset="1" stopColor="#c4441c" />
          </radialGradient>
        </defs>
        <path d="M88 213H470V330H-20V280Z" fill={wood} stroke="#d59f58" strokeWidth="3" />
        <path d="M0 278H470V330H0Z" fill="#291b16" />
        <path d="M0 287H470" stroke={gold} strokeWidth="4" />
        {props.map((p, i) => (
          <g
            key={i}
            transform={
              [
                "translate(271 223) scale(1.18)",
                "translate(119 261) scale(.75)",
                "translate(386 259) scale(.7)",
              ][i]
            }
            stroke={ink}
            strokeWidth="3"
            strokeLinejoin="round"
          >
            <ellipse cy="-2" rx="86" ry="12" fill={ink} opacity=".55" />
            {draw(p)}
          </g>
        ))}
      </svg>
      <span>{name}　›</span>
    </button>
  );
}
