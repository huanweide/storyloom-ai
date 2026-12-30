import { useId } from "react";
import s from "./EncounterScenery.module.css";

type Kind = "shore" | "forge" | "shrine";
const sequence = (length: number) => Array.from({ length }, (_, i) => i);
// 固定位置，服务端与浏览器首帧一致。
const scatter = (i: number) => (((Math.sin(i * 72.789 + 17) * 46211.51) % 1) + 1) % 1;

function Jetty({ light }: { light: string }) {
  return (
    <>
      <path fill="#76bcde" opacity=".32" d="M0 0H1600V900H0z" />
      <path fill="#a6d9e6" opacity=".36" d="M0 487Q755 415 1600 458V900H0Z" />
      {sequence(88).map((i) => (
        <path
          key={i}
          stroke="#e7faff"
          strokeWidth={1 + (i % 3)}
          opacity={0.1 + scatter(i) * 0.46}
          d={`M${scatter(i + 288) * 1600} ${457 + scatter(i + 1) * 254}l${10 + scatter(i + 2) * 150} -2`}
        />
      ))}
      <g transform="translate(925 424)">
        <path fill="#192d39" d="M-23 43Q127 72 302 31L271 68Q175 83 10 70Z" />
        <path fill="#394c53" d="M58 51Q71 -69 153 3Q168 10 175 43Z" />
        <path fill="#182831" d="M125 52Q144 -35 172 46Z" />
        <path fill="#e0f4ff" d="M43 40Q80 -56 159 5Q86 -22 53 40Z" />
        <path fill="none" stroke="#28404d" strokeWidth="5" d="M215 46L223 -113M34 53L-53 90" />
        <path fill="#922e24" d="M223 -113Q254 -98 304 -103L272 -91L282 -83L223 -91Z" />
      </g>
      <path fill="#192e39" d="M0 587L437 563L1600 695V900H0Z" />
      {sequence(23).map((i) => (
        <path
          key={i}
          fill={i % 3 === 1 ? "#52636a" : "#475963"}
          stroke="#293b46"
          strokeWidth="3"
          d={`M${i * 72 - 102} ${585 + i * 6}l68 6 -324 310h-116Z`}
        />
      ))}
      <path
        fill="#daeef7"
        d="M0 565L430 553L1600 688V718L1380 691L1412 708L1020 650L670 617L690 626L347 580L60 610L117 596L0 603Z"
      />
      <path
        fill="none"
        stroke="#342c2a"
        strokeWidth="10"
        d="M-55 335Q98 479 218 417Q465 600 640 526Q1020 707 1396 595L1650 657"
      />
      {[205, 630, 1387].map((x, i) => (
        <g key={x} transform={`translate(${x} ${402 + i * 77})`}>
          <path fill="#263442" d="M-19 -12H24L27 186L-16 182Z" />
          <path fill="#ccebf6" d="M-26 -9Q-18 -42 30 -20V-4L-14 1L-22 21Z" />
          <path stroke="#927763" strokeWidth="7" d="M-23 12l49 5m-48 3l47 5m-43 5l44 4" />
        </g>
      ))}
      <path
        fill="#182733"
        d="M142 643L119 57L163 63L176 630ZM59 128L374 108L378 132L72 155ZM157 213L268 130L234 129L153 187Z"
      />
      <path fill="#edfaff" d="M41 131L67 111L348 94L395 111L324 117L312 143L307 116L82 137Z" />
      <path stroke="#5b3a32" strokeWidth="5" d="M320 126V380" />
      <circle className={s.glow} cx="320" cy="254" r="151" fill={light} />
      <rect
        x="285"
        y="208"
        width="70"
        height="90"
        rx="26"
        fill="#ffac54"
        stroke="#a34323"
        strokeWidth="5"
      />
      <path stroke="#6b3022" strokeWidth="12" d="M297 205h46M297 301h46" />
      <path stroke="#e66f38" strokeWidth="3" d="M285 228h70M285 245h70M285 262h70M285 279h70" />
      <path stroke="#932825" strokeWidth="9" d="M320 330v57" />
    </>
  );
}

function Smithy({ light }: { light: string }) {
  return (
    <>
      <path fill="#3b1d14" opacity=".45" d="M0 0H1600V900H0Z" />
      <path
        fill="#221816"
        d="M0 0H1600V84L0 122ZM92 0H166V900H92ZM1380 0H1480V900H1380ZM0 635H1600V900H0Z"
      />
      <path stroke="#452b22" strokeWidth="21" d="M0 113L1600 68M116 298L372 88M1413 300L1180 75" />
      <path
        fill="#482d25"
        stroke="#20151a"
        strokeWidth="13"
        d="M239 0H562L571 166L671 306V639H129V315L227 171Z"
      />
      {sequence(13).map((i) => (
        <path
          key={i}
          opacity=".38"
          stroke="#150f17"
          strokeWidth="5"
          d={`M${i < 4 ? 235 : i < 7 ? 235 - (i - 4) * 32 : 134} ${i * 47 + 24}h${i < 4 ? 330 : i < 7 ? 330 + (i - 4) * 67 : 530}m-211 0v47m-135 -47v47`}
        />
      ))}
      <path
        fill="#251519"
        stroke="#714130"
        strokeWidth="23"
        d="M213 560V446C213 240 576 240 576 446V560Z"
      />
      <circle className={s.glow} cx="396" cy="479" r="423" fill={light} />
      <path
        fill="#f75819"
        d="M235 536Q220 477 261 418Q263 472 295 478Q351 437 319 357Q386 390 394 459Q471 389 442 332Q537 420 487 476L549 426L548 533Z"
      />
      <path
        className={s.glow}
        fill="#ffeb8e"
        d="M247 536L273 478Q315 547 346 413Q404 465 389 506Q465 459 462 409Q505 505 485 514L535 487L520 534Z"
      />
      <path fill="#2c1f1d" stroke="#74412a" strokeWidth="6" d="M78 534H712L675 654H122Z" />
      <path stroke="#ff9c4e" strokeWidth="6" d="M80 534H708" />
      <g fill="none" stroke="#1b1314" strokeWidth="8">
        {[720, 815, 1290].map((x, i) => (
          <g key={x}>
            {sequence(9 + i * 2).map((y) => (
              <ellipse key={y} cx={x} cy={86 + y * 18} rx={y % 2 ? 4 : 9} ry="14" />
            ))}
            <path d={`M${x} ${243 + i * 36}q-8 21 7 31a15 15 0 1 1 -23 10`} />
          </g>
        ))}
      </g>
      <path fill="#211519" d="M949 191H1411V213H949ZM946 425H1421V449H946Z" />
      {sequence(6).map((i) => (
        <g key={i} transform={`translate(${998 + i * 67} ${243 + (i % 2) * 20}) rotate(${i * 3 - 9})`}>
          <path fill="#281a15" stroke="#946546" strokeWidth="2" d="M-7 -96H7V0H-7Z" />
          <path fill="#b18048" d="M-28 -6H28V7H-28Z" />
          <path fill="#806c60" d="M-12 7H12V210L0 249L-12 210Z" />
          <path fill="#cead89" d="M-12 7H-6L0 249L-12 210Z" />
        </g>
      ))}
      <path
        fill="#21191a"
        stroke="#533729"
        strokeWidth="6"
        d="M899 522H1544V558H899ZM934 557H994V741H934ZM1472 557H1533V738H1472Z"
      />
      <path
        fill="#1c1417"
        stroke="#754428"
        strokeWidth="4"
        d="M1009 463H1234V486L1180 496L1196 518H1060L1083 493Q1026 489 1009 463Z"
      />
      <path fill={light} opacity=".45" d="M-190 620H954V1110H-190Z" />
    </>
  );
}

function Shrine({ light }: { light: string }) {
  return (
    <>
      <path fill="#322147" opacity=".41" d="M0 0H1600V900H0Z" />
      <path
        fill="#8293ae"
        d="M0 540V150L213 323L363 182L433 260L480 238L712 525L956 461L1215 141L1298 245L1344 218L1600 434V700H0Z"
      />
      <path
        fill="#d0def2"
        d="M130 434L363 182L433 260L480 238L550 320L481 265L451 309L365 212L377 277L341 263L252 372L269 319ZM965 450L1215 141L1298 245L1344 218L1480 332L1346 246L1306 299L1228 214L1253 315L1191 211L1127 335L1124 293Z"
      />
      <path fill="#27314c" d="M0 274L195 431L325 347L493 551L883 617L1271 381L1399 462L1600 275V900H0Z" />
      <path fill="#b9cce7" d="M0 566L360 524L807 551L1362 506L1600 527V900H0Z" />
      <ellipse cx="800" cy="635" rx="647" ry="119" fill="#312743" stroke="#977595" strokeWidth="11" />
      {[575, 519, 284].map((r) => (
        <ellipse
          key={r}
          cx="800"
          cy="635"
          rx={r}
          ry={r * 0.168}
          stroke="#f8789d"
          strokeWidth="3"
          fill="none"
        />
      ))}
      {[258, 498, 1102, 1342].map((x, i) => (
        <g
          key={x}
          transform={`translate(${x} ${i === 1 || i === 2 ? 564 : 645}) scale(${i === 1 || i === 2 ? 0.69 : 1})`}
        >
          <path fill="#201b34" stroke="#45405a" strokeWidth="7" d="M-68 0L-52 -392L0 -469L53 -406L68 0Z" />
          <path fill="#494259" d="M-68 0L-52 -392L0 -469L-4 -378L-21 -16Z" />
          <path fill="#d4daeb" d="M-58 -370L0 -469L56 -406L21 -425L2 -396L-5 -418Z" />
          <path
            fill="none"
            stroke="#d94a76"
            strokeWidth="6"
            d="M16 -330L-6 -286L29 -248L5 -212L19 -174L17 -78M-5 -264L27 -284M-7 -175L36 -207"
          />
          <path fill="#831d3d" d="M-67 -149L70 -183L61 -136L-36 -123L-154 -62L-139 -84L-222 -62Z" />
        </g>
      ))}
      <circle className={s.glow} cx="800" cy="331" r="337" fill={light} />
      <g className={s.ring} fill="none" stroke="#ffc2ca" strokeWidth="2">
        {[113, 125, 168, 174].map((r) => (
          <circle key={r} cx="800" cy="331" r={r} />
        ))}
        {sequence(24).map((i) => (
          <path
            key={i}
            transform={`rotate(${i * 15} 800 331)`}
            d={
              i % 3 === 0
                ? "M800 121L788 185L800 210L812 185ZM800 224L755 332L800 438"
                : "M790 174H810M790 183H798M802 183H810M790 191H810"
            }
          />
        ))}
      </g>
      <path fill="#49122f" stroke="#ffc2ca" strokeWidth="3" d="M800 274L820 330L800 392L780 330Z" />
    </>
  );
}

export function EncounterScenery({ kind }: { kind: Kind }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "") + "-scene";
  const light = `url(#${id})`;
  const forge = kind === "forge";
  const hue = kind === "shrine" ? "#f22a73" : "#ff802c";
  return (
    <div aria-hidden="true" className={`${s.stage} ${s[kind]}`}>
      <div className={s.plate} />
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id={id}>
            <stop stopColor={kind === "shrine" ? "#ffb5ae" : "#ffda83"} />
            <stop offset=".38" stopColor={hue} stopOpacity=".57" />
            <stop offset="1" stopColor={hue} stopOpacity="0" />
          </radialGradient>
        </defs>
        {forge ? (
          <Smithy light={light} />
        ) : kind === "shore" ? (
          <Jetty light={light} />
        ) : (
          <Shrine light={light} />
        )}
        {[0, 1, 2].map((layer) => (
          <g key={layer} className={s.dust} fill={forge ? "#ffb75e" : "#fff"}>
            {sequence(52).map((i) => (
              <circle
                key={i}
                cx={scatter(66 * layer + i) * (forge ? 630 : 1600) + (forge ? 110 : 0)}
                cy={scatter(700 + 66 * layer + i) * (forge ? 413 : 900) + (forge ? 103 : 0)}
                r={0.6 + layer * 0.74}
                opacity={0.23 + scatter(i) * 0.58}
              />
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
