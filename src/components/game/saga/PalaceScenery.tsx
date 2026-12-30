"use client";

import {royalRoom} from "@/core/game/royal-house";
import { useId, useMemo } from "react";

type SceneryProps = { room: string; night: boolean };
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);

// 只随房间、光照切换重绘。对话输入和选人不会重新铺瓦。
export function PalaceScenery({ room, night }: SceneryProps) {
  const prefix = "pal" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return useMemo(() => paint(prefix, room, night), [prefix, room, night]);
}

function paint(prefix: string, room: string, night: boolean) {
  const id = (key: string) => prefix + "-" + key;
  const ink = (key: string) => "url(#" + id(key) + ")";
  const stamp = (key: string, x = 0, y = 0, scale = 1, flip = false) => (
    <use href={"#" + id(key)} transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`} />
  );
  const tint = (day: string, dark: string) => night ? dark : day;
  const gilt = tint("#f4ce77", "#dfaa61");
  const edge = tint("#754029", "#392738");
  const jade = tint("#315e59", "#16353e");
  const jadeLight = tint("#75a294", "#437075");
  const wood = tint("#601f18", "#35171e");
  const marble = tint("#eee0bd", "#889898");
  const shadow = tint("#6a6358", "#364550");
  const windowLight = tint("#fff2cd", "#ffb362");
  const gradient = (name: string, stops: string[], across = false) => (
    <linearGradient id={id(name)} x2={across ? "100%" : "0%"} y2={across ? "0%" : "100%"}>
      {stops.map((stopColor, i) => <stop key={i} offset={i / (stops.length - 1)} stopColor={stopColor} />)}
    </linearGradient>
  );
  const light = (name: string, color: string) => (
    <radialGradient id={id(name)}>
      <stop stopColor={color} stopOpacity=".92" />
      <stop offset=".38" stopColor={color} stopOpacity=".4" />
      <stop offset="1" stopColor={color} stopOpacity="0" />
    </radialGradient>
  );
  const defs = <defs>
    {gradient("sky", night ? ["#0b172f","#254865","#637987","#dda473"] : ["#548d9b","#b5d2c9","#f5dfb6","#ffe8b7"])}
    {gradient("tileShade", night ? ["#886341","#493335","#74503a","#be8446"] : ["#fcdf8a","#aa5926","#df8b36","#ffcd60"])}
    {gradient("red", night ? ["#160f1d","#40191e","#70232a","#411623"] : ["#40161b","#88251d","#ba4228","#852019"])}
    {gradient("lacquer", night ? ["#1d1521","#69232a","#9e4232","#391420","#1b111e"] : ["#511414","#a3311b","#ed7641","#8c271d","#380e14"], true)}
    {gradient("metal", ["#704121","#d79540","#ffdf8c","#ae6628","#553325"], true)}
    {gradient("stone", [marble,tint("#aaa088","#5a666e"),shadow])}
    {gradient("ground", night ? ["#657077","#364451","#15202d"] : ["#dfc8a4","#b5a28a","#706965"])}
    {gradient("pond", night ? ["#506278","#214052","#092634"] : ["#acb895","#528e82","#285e5a"])}
    {gradient("lamp", ["#9c2219","#fc7332","#ffe197","#fb8336","#9b2018"], true)}
    {gradient("cell", ["#111b23","#35454c","#495154","#18232e"])}
    {gradient("iron", ["#0b1117","#3d4b50","#596268","#20252a","#090e12"],true)}
    {gradient("silk", ["#49161a","#a23020","#67131c","#c3552e","#611827","#32151a"],true)}
    {light("shine","#ffd887")}{light("mist",tint("#ffedc3","#94b5c9"))}
    {light("moon","#f2faf2")}
    <radialGradient id={id("shade")} cx=".5" cy=".42" r=".68">
      <stop offset=".48" stopColor="#0b1420" stopOpacity="0" />
      <stop offset="1" stopColor="#090d16" stopOpacity=".68" />
    </radialGradient>
    <pattern id={id("paper")} width="180" height="180" patternUnits="userSpaceOnUse">
      <rect width="180" height="180" filter={ink("grain")} />
    </pattern>
    <filter id={id("grain")} x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency=".53" numOctaves="3" stitchTiles="stitch" />
      <feColorMatrix type="saturate" values="0" />
    </filter>
    <pattern id={id("lattice")} width="38" height="60" patternUnits="userSpaceOnUse">
      <rect width="38" height="60" fill={windowLight} />
      <path d="M0 0V60H38V0ZM0 15H12V6H26V15H38M0 45H12V54H26V45H38M12 15V45M26 15V45M12 30H26" fill="none" stroke="#562a20" strokeWidth="3" />
    </pattern>
    <pattern id={id("brick")} width="196" height="78" patternUnits="userSpaceOnUse">
      {[0,1].map(r=><g key={r} transform={`translate(${-49*r} ${r*39})`}>
        {seq(3).map(i=><g key={i} transform={`translate(${i*98} 0)`}>
          <path d="M2 6L7 1H91L97 7V34L94 38H5L1 33Z" fill={(i+r)%2 ? "#9da297" : "#656561"} fillOpacity=".18" stroke="#141923" strokeWidth="2" />
          <path d="M2 24L4 7L10 3H85M80 24l-12 5-6-3" fill="none" stroke="#c9c6a6" strokeOpacity=".24"/>
        </g>)}
      </g>)}
    </pattern>
    <pattern id={id("stud")} width="34" height="36" patternUnits="userSpaceOnUse">
      <path d="M0 0V36" stroke="#200d13" strokeWidth="3" opacity=".55"/>
      <circle cx="17" cy="20" r="6.4" fill="#331217" />
      <circle cx="16" cy="18" r="5.6" fill={ink("metal")} />
      <circle cx="15" cy="16" r="1.9" fill="#fff1ac"/>
    </pattern>
    <pattern id={id("beam")} width="84" height="42" patternUnits="userSpaceOnUse">
      <path d="M0 0H84V42H0" fill={jade} stroke={gilt} strokeWidth="3"/>
      <path d="M0 15H12L22 6H62L72 15H84V27H72L62 36H22L12 27H0" fill="#183337" stroke={jadeLight} strokeWidth="3"/>
      <path d="M18 21L42 11L66 21L42 31ZM4 15L10 21L4 27M80 15L74 21L80 27" fill="none" stroke={gilt} strokeWidth="2"/>
      <circle cx="42" cy="21" r="5" fill={gilt}/>
    </pattern>
    <g id={id("lantern")}>
      <path d="M0 -83V4M0 65V113" stroke="#573323" strokeWidth="3"/>
      <circle cy="34" r={night?142:78} fill={ink("shine")} opacity={night?.65:.24} />
      <path d="M-12 68L-7 114L0 118L8 114L12 68" fill="#c63720" />
      <path d="M-4 75V110M3 75V111" stroke="#f18c38" strokeWidth="3"/>
      <rect x="-35" y="2" width="70" height="67" rx="30" fill={ink("lamp")} stroke="#8b351e" strokeWidth="3"/>
      {[-24,-12,0,12,24].map(x=><path key={x} d={`M${x/2} 4Q${x*1.9} 34 ${x/2} 66`} fill="none" stroke="#9e3117" opacity=".57" strokeWidth="2"/>)}
      <path d="M-18 2H18M-18 68H18" stroke={wood} strokeWidth="11" />
      <path d="M-18 6H18M-18 64H18M-8 78H8" stroke={gilt} strokeWidth="4"/>
    </g>
    <g id={id("column")}>
      <path d="M-28 0H28L32 264H-32Z" fill={ink("lacquer")} />
      <path d="M-29 27H29M-32 241H32M-32 251H32" stroke={gilt} strokeWidth="5"/>
      <path d="M-37 259H37L42 279H-42Z" fill={ink("stone")} stroke={shadow} strokeWidth="3"/>
      <path d="M-44 280H44" stroke={marble} strokeWidth="6"/>
    </g>
    <g id={id("post")}>
      <rect x="-12" y="-80" width="24" height="80" fill={ink("stone")} stroke={shadow} strokeWidth="2" />
      <path d="M-12 -79Q-16 -93 0 -107Q16 -93 12 -79Z" fill={marble} />
      <path d="M-10 -72V-8M-15 -78H15M-15 -4H15" stroke={marble} strokeWidth="6" />
    </g>
    <g id={id("roof")}>
      <path d="M-493 72Q-430 161 0 149Q430 161 493 72L423 146Q340 184 0 177Q-340 184 -423 146Z" fill="#24171a" />
      <path d="M-436 125Q-313 164 0 153Q313 164 436 125L409 155Q285 180 0 175Q-285 180 -409 155Z" fill={jade} stroke={edge} strokeWidth="4"/>
      {seq(21).map(i=><g key={i} transform={`translate(${(i-10)*40} ${150-22*((i-10)/10)**4})`}>
        <path d="M-15 0H15L11 19H6V27H-6V19H-11Z" fill={wood} stroke={gilt} strokeWidth="2"/>
        <path d="M-11 10H11" stroke={jadeLight} strokeWidth="5"/>
      </g>)}
      <path d="M-307 2Q-416 117-500 72Q-417 161 0 145Q417 161 500 72Q416 117 307 2Q0 14 -307 2Z" fill={ink("tileShade")} stroke={edge} strokeWidth="5"/>
      {seq(75).map(i=>{
        const k=(i-37)/37, a=Math.abs(k);
        const x=k*464, y=145-46*a**5;
        return <g key={i}>
          <path d={`M${k*299} 7Q${k*374} ${95-19*a} ${x} ${y}`} fill="none" stroke="#663217" strokeOpacity=".6" strokeWidth="5"/>
          <path d={`M${k*299+2} 7Q${k*374+3} ${95-19*a} ${x+3} ${y}`} fill="none" stroke={gilt} strokeOpacity=".65" strokeWidth="2.5"/>
          <circle cx={x} cy={y} r="5.5" fill={gilt} stroke={edge} strokeWidth="2" />
        </g>;
      })}
      <path d="M-307 -4Q0 7 307 -4" stroke={edge} strokeWidth="16" fill="none"/>
      <path d="M-307 -10Q0 1 307 -10" stroke={gilt} strokeWidth="6" fill="none"/>
      {[-1,1].map(sign=><g key={sign} transform={`scale(${sign} 1)`} fill={ink("tileShade")} stroke={edge} strokeWidth="3">
        <path d="M296 1L283 -15Q311 -9 315 -42Q330 -18 313 -4L329 11Z"/>
        <path d="M310 0Q440 115 497 66L512 42Q520 67 491 93Q424 133 301 6Z"/>
        {seq(5).map(i=><path key={i} transform={`translate(${411+i*16} ${64+i*7-i*i*1.4})`} d="M-6 6L-5 -6L-2 -9L1 -15L4 -7L9 -5L5 -1L7 8Z"/>)}
      </g>)}
    </g>
    <g id={id("hall")}>
      <rect x="-422" y="-32" width="844" height="365" fill={ink("red")} />
      {seq(6).map(i=><g key={i} transform={`translate(${i*140-420} 0)`}>
        <rect x="16" y="40" width="108" height="205" fill={ink("lattice")} stroke={wood} strokeWidth="13" />
        <path d="M70 45V245M18 195H122" stroke={wood} strokeWidth="11"/>
        <rect x="10" y="256" width="120" height="51" fill="none" stroke={gilt} strokeWidth="3"/>
      </g>)}
      {seq(7).map(i=><g key={i} transform={`translate(${i*140-420} 50) scale(.8 1)`}>{stamp("column")}</g>)}
      <rect x="-455" y="3" width="910" height="58" fill={ink("beam")} stroke={edge} strokeWidth="8"/>
      {stamp("lantern",-350,79,.75)}{stamp("lantern",350,79,.75)}
      <rect x="-470" y="330" width="940" height="36" fill={ink("stone")} />
      <rect x="-347" y="-106" width="694" height="76" fill={ink("red")} />
      <rect x="-347" y="-91" width="694" height="43" fill={ink("beam")}/>
      {stamp("roof",0,-228,.83)}
      {stamp("roof",0,-135)}
    </g>
    <g id={id("pine")}>
      <path d="M-68 17Q-12 -38 -32 -91Q-66 -190 42 -257L111 -345L89 -273L151 -311L86 -242Q-30 -172 17 -101Q45 -50 43 11Z" fill="#2b2524"/>
      <path d="M-26 8Q22 -66 -13 -126Q-39 -188 78 -251M-9 -136L91 -183L191 -173M-1 -219L-83 -267" fill="none" stroke="#67503b" strokeWidth="8"/>
      {[[26,-255],[87,-304],[138,-315],[-85,-268],[137,-195],[197,-180],[67,-196],[-35,-223]].map(([x,y],i)=>
        <g key={i} transform={`translate(${x} ${y}) rotate(${i%2?-8:9})`}>
          <path d="M-100 9L-74 -3L-83 -9L-55 -12Q-46 -41 -20 -27Q14 -62 45 -26Q75 -29 74 -15L99 -9L83 -3L106 2Q35 14 3 6L11 16L-44 6Z" fill={tint("#163e37","#10222b")}/>
          <path d="M-78 -4L-43 -19L-25 -15L-9 -30L13 -24L25 -33L64 -17L42 -19L23 -12L-22 -14Z" fill={tint(i%2?"#5a7544":"#638561","#274849")}/>
        </g>)}
    </g>
  </defs>;

  const sky = <g>
    <rect width="1600" height="900" fill={ink("sky")}/>
    <circle cx="1110" cy="202" r="365" fill={ink(night?"moon":"shine")} opacity=".8"/>
    <circle cx="1110" cy="202" r={night?56:65} fill={night?"#edf4e5":"#fff1bc"}/>
    {night&&seq(60).map(i=><circle key={i} cx={(i*491)%1600} cy={15+i*i*37%320} r={.5+i%4*.34} fill="#e9ece4" opacity=".7"/>)}
    <g fill={tint("#597c79","#273e53")} opacity=".62">
      <path d="M0 235L53 220L86 223L194 125L214 161L269 183L330 152L359 219L404 239L524 156L580 214L631 192L705 246L793 208L874 240L928 217L1055 311L1210 232L1252 251L1360 152L1401 193L1447 169L1529 215L1600 185V650H0Z"/>
      <path d="M0 329L81 278L182 302L246 248L276 270L330 252L461 334L539 287L673 336L863 300L933 317L1115 237L1149 266L1202 255L1326 308L1467 229L1557 241L1600 213V720H0Z"/>
    </g>
    {seq(9).map(i=><ellipse key={i} cx={(i*389)%1630} cy={130+(i*71)%215} rx={220+i*21} ry={8+i*4} fill={ink("mist")} opacity=".64"/>)}
    <path d="M73 190Q172 171 227 168Q311 161 395 167Q265 170 73 190M830 226Q1073 204 1164 209L1264 215L1110 213L1006 222ZM230 262Q368 235 470 254L377 249Z" fill={windowLight} opacity=".42"/>
  </g>;
  const flags = (x:number,y:number,scale:number) => <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <path d="M0 0V-400" stroke={wood} strokeWidth="8"/>
    <path d="M-6 -403L0 -435L6 -403L0 -388Z" fill={gilt}/>
    <path d="M-10 -390L110 -377Q112 -234 86 -195L63 -218L38 -196L18 -220L-9 -193Q11 -252 -10 -390Z" fill={ink("silk")} stroke={gilt} strokeWidth="4"/>
    <path d="M22 -356L62 -367L95 -347L77 -242L45 -232L18 -249Z" fill="none" stroke={gilt} strokeWidth="3"/>
    <path d="M40 -302L56 -343L71 -304L53 -262Z" fill={gilt}/>
  </g>;
  const pavement = (y:number) => <g>
    <rect y={y} width="1600" height={900-y} fill={ink("ground")}/>
    {seq(25).map(i=><path key={i} d={`M${800+(i-12)*73} ${y}L${800+(i-12)*260} 916`} stroke={shadow} opacity=".65" strokeWidth="2"/>)}
    {seq(12).map(i=><path key={i} d={`M0 ${y+(903-y)*(i/11)**1.8}h1600`} stroke={shadow} opacity=".6" strokeWidth="2"/>)}
  </g>;
  const stairs = (y:number,width:number,height:number,count:number) => <g transform={`translate(800 ${y})`}>
    {seq(count).map(i=><rect key={i} x={-width-i*13} y={i*height/count} width={width*2+26*i} height={height/count} fill={ink("stone")}/>)}
    {[-1,1].map(side=><g key={side} transform={`scale(${side} 1)`}>
      <path d={`M${width-18} 0h50l${count*13} ${height}h-67Z`} fill={marble} stroke={shadow} strokeWidth="6"/>
      <path d={`M${width} -48l${count*13} ${height}`} stroke={marble} strokeWidth="14"/>
      {seq(5).map(i=><g key={i}>{stamp("post",width+i*count*3.25,height*i/4,.72+i*.09)}</g>)}
    </g>)}
  </g>;
  const gate = <g>
    {sky}{pavement(592)}
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      {stamp("hall",666,292,.42)}
      <path d="M340 332L830 275V617L340 585Z" fill={ink("red")}/>
      <path d="M340 332L830 275M340 581L830 604" stroke={shadow} strokeWidth="32"/>
      <path d="M340 319L830 262" stroke={gilt} strokeWidth="7"/>
      <path d="M340 339L830 283" stroke={wood} strokeWidth="10"/>
    </g>)}
    <path d="M331 227H1269L1327 586H273Z" fill={ink("red")} stroke={wood} strokeWidth="8"/>
    <path d="M280 570H1320" stroke={ink("stone")} strokeWidth="40"/>
    <path d="M545 590V431A255 194 0 0 1 1055 431V590Z" fill="#211419" stroke={ink("stone")} strokeWidth="34"/>
    <path d="M592 587V433A208 164 0 0 1 1008 433V587Z" fill={ink("red")}/>
    <path d="M597 587V438A203 155 0 0 1 1003 438V587Z" fill={ink("stud")}/>
    <path d="M800 284V581" stroke="#190e12" strokeWidth="15"/>
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      <path d="M68 405L103 441L68 478L33 441Z" fill={ink("metal")} stroke={edge} strokeWidth="4"/>
      <circle cx="68" cy="454" r="21" fill="none" stroke="#4f2a18" strokeWidth="9"/>
      <circle cx="68" cy="452" r="20" fill="none" stroke={gilt} strokeWidth="5"/>
      {flags(426,587,.74)}
      {stamp("lantern",319,309,1.06)}
      {stamp("pine",769,635,1.13)}
    </g>)}
    <rect x="280" y="217" width="1040" height="43" fill={ink("beam")} stroke={wood} strokeWidth="6"/>
    {stamp("roof",800,53,1.13)}
    {stairs(587,274,105,8)}
  </g>;
  const court = <g>
    {sky}{pavement(491)}
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      {stamp("hall",652,285,.64)}
      {stamp("pine",756,531,.8)}
      {flags(485,540,.74)}
    </g>)}
    <rect x="295" y="414" width="1010" height="116" fill={ink("stone")}/>
    <rect x="286" y="404" width="1028" height="15" fill={marble}/>
    {stamp("hall",800,228,.57)}
    <path d="M300 374H1300M300 396H1300" stroke={marble} strokeWidth="8"/>
    {seq(17).map(i=><g key={i}>{stamp("post",304+62*i,419,.6)}</g>)}
    {stairs(417,186,128,13)}
    <path d="M664 548H936L1118 900H482Z" fill={ink("red")} stroke={gilt} strokeWidth="5"/>
    <path d="M692 548L538 900M908 548L1062 900" fill="none" stroke={gilt} strokeWidth="5"/>
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      <path d="M404 480L903 666M404 518L903 790" stroke={marble} strokeWidth="17"/>
      {seq(7).map(i=><g key={i}>{stamp("post",405+i*42+i*i*7,558+i*24+i*i*4,.92+i*.2)}</g>)}
    </g>)}
  </g>;
  const garden = <g>
    {sky}
    {stamp("hall",1012,241,.47)}
    <path d="M0 376Q167 337 403 353T780 375T1253 361T1600 333V476H0Z" fill={tint("#3f6251","#162f32")}/>
    {stamp("pine",609,424,.62)}{stamp("pine",1320,419,.71,true)}
    <path d="M707 424L765 383L845 392L899 366L1035 379L1097 354L1281 392L1460 389L1600 338V446H734Z" fill={shadow}/>
    <rect y="423" width="1600" height="477" fill={ink("pond")}/>
    <ellipse cx="1094" cy="526" rx="284" ry="317" fill={ink("mist")} opacity=".64"/>
    <g opacity=".22" transform="translate(5 850) scale(1 -1)">{stamp("hall",1012,241,.47)}</g>
    {seq(87).map(i=><path key={i} d={`M${i*1237%1596} ${425+i*i*43%362}q30 4 ${10+i*53%146} -2`} fill="none" stroke={i%3?marble:jade} strokeWidth={1+i%4} opacity=".47"/>)}
    <path d="M89 486Q501 36 948 456L916 466Q523 146 170 502Z" fill={ink("stone")} stroke={shadow} strokeWidth="6"/>
    <path d="M103 416Q509 -1 935 389M100 446Q509 30 940 419" fill="none" stroke={wood} strokeWidth="13"/>
    {seq(16).map(i=>{
      const f=i/15;
      return <g key={i} transform={`translate(${103+832*f} ${480-850*f*(1-f)-27*f})`}>
        <path d="M0 0V-84" stroke={ink("red")} strokeWidth="14"/>
        <circle cy="-84" r="8" fill={gilt}/>
      </g>;
    })}
    {stamp("pine",107,543,1.48)}
    {stamp("pine",1540,586,1.39,true)}
    {seq(4).map(i=><g key={i} transform={`translate(${i%2?1487:97} ${597+i*75}) scale(${i%2?-1:1} 1)`}>
      <path d="M-160 66L-64 -47L-19 -53L31 -144L66 -111L58 -84L100 -42L143 -52L223 35L257 82H-160" fill={ink("stone")} stroke={shadow} strokeWidth="4"/>
      <path d="M31 -144L66 -111L58 -84L100 -42L143 -52L223 35L89 3L48 -19L25 -62L-12 -44Z" fill={shadow}/>
    </g>)}
    {seq(24).map(i=><g key={i} transform={`translate(${210+i*359%1250} ${540+i*i*29%268}) scale(${.51+(i%7)/10})`}>
      <path d="M-46 4C-76 -22 22 -31 49 -12Q84 16 -38 13L-4 1Z" fill={tint(i%2?"#34715b":"#488460","#153737")} stroke={jadeLight} strokeWidth="2"/>
      {i%4===0&&<g fill={tint("#ffd1bc","#d69d94")} stroke="#af605c">
        <path d="M0 0Q-24 -15 0 -54Q28 -12 0 0Z"/>
        <path d="M0 0Q-33 0 -38 -34Q-10 -30 0 0Q8 -35 37 -37Q27 4 0 0Z"/>
      </g>}
    </g>)}
    {[-1,1].map(sign=><g key={sign} transform={`translate(${sign===1?0:1600} 0) scale(${sign} 1)`}>
      <path d="M0 0H465Q296 31 201 155L0 235Z" fill={tint("#264538","#11212a")}/>
      {seq(24).map(i=><path key={i} transform={`translate(${i*18} ${113-i*6})`} d={`M4 0Q46 72 14 ${137+i*53%150}Q41 59 0 0Z`} fill={i%4?jade:jadeLight}/>)}
    </g>)}
  </g>;

  const screen = (x:number) => <g transform={`translate(${x} 40)`}>
    <rect x="-157" width="314" height="461" fill={ink("lattice")} stroke={wood} strokeWidth="18"/>
    <path d="M-79 0V465M0 0V465M79 0V465M-152 360H152M-152 75H152" stroke={wood} strokeWidth="13"/>
    <ellipse cy="203" rx="211" ry="265" fill={ink("shine")} opacity={night?.23:.56}/>
  </g>;
  const interior = <g>
    <rect width="1600" height="900" fill={ink("red")}/>
    {pavement(515)}
    {screen(258)}{screen(1342)}
    <path d="M0 0H1600V53L1132 118H468L0 53Z" fill="#241519"/>
    <rect x="0" y="54" width="1600" height="64" fill={ink("beam")} stroke={wood} strokeWidth="14"/>
    {[65,463,1137,1535].map(x=><g key={x} transform={`translate(${x} 110) scale(1.56)`}>{stamp("column")}</g>)}
  </g>;
  const cabinet = (x:number) => <g transform={`translate(${x} 0)`}>
    <rect x="-204" y="93" width="408" height="463" fill="#2a1716" stroke={edge} strokeWidth="18" />
    {seq(5).map(row=><g key={row} transform={`translate(-185 ${113+row*84})`}>
      {seq(4).map(col=><g key={col} transform={`translate(${col*94} 0)`}>
        {(col+row)%3===1?<g>
          {seq(6).map(i=><g key={i} transform={`translate(${14+i%3*25} ${36+Math.floor(i/3)*24})`}>
            <circle r="12" fill="#d9b57e" stroke="#774625" strokeWidth="3" />
            <circle r="6" fill="#513226" stroke="#f7d99d" strokeWidth="3" />
          </g>)}
        </g>:seq(6).map(i=><g key={i} transform={`translate(${3+i*13} ${15+(i+col*7+row*11)%4*4})`}>
          <rect width="12" height="55" fill={["#a9783f","#365454","#974832","#3c4057"][(i*3+row+col)%4]}/>
          <rect x="3" y="5" width="6" height="19" fill="#dfc690"/>
        </g>)}
        <path d="M-3 0V77" stroke={edge} strokeWidth="8"/>
      </g>)}
      <path d="M-22 77H392" stroke={edge} strokeWidth="16"/>
      <path d="M-22 71H392" stroke="#b7854d" strokeWidth="3"/>
    </g>)}
    <path d="M-222 84H222" stroke={wood} strokeWidth="24"/>
    <path d="M-222 74H222" stroke={gilt} strokeWidth="4"/>
  </g>;
  const archive = <g>
    {interior}
    {screen(800)}
    {cabinet(260)}{cabinet(1340)}
    {[557,1043].map(x=><g key={x}>{stamp("lantern",x,186,.91)}</g>)}
    <path d="M672 118L960 118L1290 844H426Z" fill={ink("mist")} opacity={night?.07:.3}/>
    <path d="M382 436H1218L1366 599H234Z" fill="#79412a" stroke={edge} strokeWidth="9"/>
    <rect x="230" y="593" width="1140" height="69" fill={ink("red")} stroke={wood} strokeWidth="14"/>
    <rect x="224" y="597" width="1152" height="9" fill={gilt}/>
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      <rect x="435" y="660" width="70" height="240" fill={ink("lacquer")}/>
      <path d="M302 663L426 752H460V663Z" fill={wood}/>
    </g>)}
    <path d="M628 481L920 463L1028 552L603 574Z" fill="#efe0b5" stroke="#b99a6d" strokeWidth="3"/>
    <path d="M629 480L593 572M927 465L1036 551" stroke="#d1ae75" strokeWidth="22"/>
    <path d="M750 503L888 558" stroke="#34211c" strokeWidth="7"/>
    <ellipse cx="748" cy="503" rx="18" ry="4" fill="#151f24" transform="rotate(23 748 503)" />
    {seq(6).map(i=><g key={i} transform={`translate(${400+6*(i%3)} ${533-i*16})`}>
      <rect width="160" height="16" fill="#dec594" stroke={i%2?jade:wood} strokeWidth="5" />
      <rect x="44" width="13" height="16" fill={wood}/>
    </g>)}
    <path d="M1091 446L1056 315M1093 430L1125 302M1097 430L1096 340" stroke="#eab962" strokeWidth="8"/>
    <path d="M1045 393H1142L1129 481Q1098 492 1059 481Z" fill={ink("metal")} stroke="#5d3b29" strokeWidth="6"/>
    <ellipse cx="1068" cy="528" rx="59" ry="19" fill="#151f24" stroke="#384140" strokeWidth="9"/>
  </g>;
  // 茶房沿用内廷梁柱，后窗借后苑一景。茶具和屏风留在两侧，给台前的人物留出视线。
  const teaNook=room==="teaNook"&&<g>
    {interior}
    <defs>
      <clipPath id={id("roundWindow")}><circle cx="800" cy="315" r="224"/></clipPath>
      {gradient("celadon", [jade,jadeLight,"#ecedd0","#a3cebb",jadeLight,jade],true)}
    </defs>
    <rect x="492" y="95" width="616" height="430" fill={jade} stroke={wood} strokeWidth="12"/>
    <g clipPath={ink("roundWindow")}><g transform="translate(365 91) scale(.53)">{garden}</g></g>
    <circle cx="800" cy="315" r="227" fill="none" stroke={wood} strokeWidth="19"/>
    <circle cx="800" cy="315" r="223" fill="none" stroke={gilt} strokeWidth="3"/>
    {[-1,1].map(s=><g key={s} transform={s===1?"translate(1600 0) scale(-1 1)":""}>
      {stamp("lantern",407,208,.86)}
      <path d="M0 0H690Q534 122 197 304L292 772H0Z" fill={ink("silk")} stroke={edge} strokeWidth="12"/>
      <path d="M663 0Q513 113 172 302L260 770M626 0Q423 112 148 275" fill="none" stroke={gilt} strokeWidth="5"/>
      <path d="M0 334Q149 322 203 295L244 387" fill="none" stroke={ink("metal")} strokeWidth="13"/>
      <path d="M240 376Q213 428 228 451L261 445Z" fill={gilt}/>
    </g>)}
    <path d="M255 459H1345L1515 655H85Z" fill="#653824" stroke={wood} strokeWidth="13"/>
    <rect x="87" y="652" width="1426" height="56" rx="6" fill={ink("red")} stroke={wood} strokeWidth="13"/>
    <path d="M96 666H1504M274 471H1326L1476 632H124Z" fill="none" stroke={gilt} strokeWidth="4"/>
    <path d="M535 470H1065L1201 645H399Z" fill={jade}/>
    {[175,1326].map(x=><rect key={x} x={x} y="700" width="99" height="200" fill={ink("lacquer")}/>)}
    <g transform="translate(442 464)">
      <ellipse cy="36" rx="132" ry="27" fill="#200d0d" opacity=".5"/>
      <path d="M77 -52Q194 -113 147 -9Q126 33 80 12" stroke={ink("celadon")} fill="none" strokeWidth="19"/>
      <path d="M-61 -15Q-136 -19 -147 -99L-172 -98Q-158 -5 -84 9Z" fill={ink("celadon")} stroke={jade} strokeWidth="4"/>
      <path d="M-66 -82H66C129 -36 128 32 43 39H-43C-128 32 -129 -36 -66 -82Z" fill={ink("celadon")} stroke={jade} strokeWidth="5"/>
      <path d="M-76 -81Q0 -122 76 -81Q0 -67 -76 -81" fill={ink("celadon")} stroke={jade} strokeWidth="4"/>
      <circle cy="-105" r="15" fill={jadeLight} stroke={jade} strokeWidth="3"/>
    </g>
    {[565,1028].map(x=><g key={x} transform={"translate("+x+" 551)"}>
      <ellipse cy="43" rx="103" ry="20" fill={ink("celadon")} stroke={jade} strokeWidth="3"/>
      <path d="M-69 -12Q-48 53 0 44Q48 53 69 -12Z" fill={ink("celadon")} stroke={jade} strokeWidth="4"/>
      <ellipse cy="-12" rx="68" ry="17" fill="#a56124" stroke={marble} strokeWidth="7"/>
      <path d="M-12 -33C-72 -84 63 -90 7 -155M14 -51Q41 -75 31 -93" fill="none" stroke="#fff4d5" strokeWidth="8" strokeLinecap="round" opacity=".56"/>
    </g>)}
  </g>;
  const throne = <g>
    {interior}
    <path d="M683 464H917L1120 900H480Z" fill={ink("red")} stroke={gilt} strokeWidth="9"/>
    <path d="M468 374H1132L1240 470H360Z" fill={ink("metal")} stroke={edge} strokeWidth="10"/>
    <rect x="485" y="87" width="630" height="316" fill={ink("red")} stroke={gilt} strokeWidth="12"/>
    <rect x="500" y="99" width="600" height="290" fill="none" stroke={gilt} strokeWidth="3"/>
    <circle cx="800" cy="237" r="257" fill={ink("shine")}/>
    <g transform="translate(800 234)" stroke={gilt} fill="none">
      <circle r="133" strokeWidth="10"/><circle r="121" strokeWidth="3"/>
      {seq(36).map(i=><path key={i} transform={`rotate(${i*10})`} d="M-5 -125L0 -115L5 -125" strokeWidth="3"/>)}
      <path d="M20 -65C-95 -137 -141 66 -2 34S89 -72 38 -34S-7 88 72 56" stroke={edge} strokeWidth="27"/>
      <path d="M20 -65C-95 -137 -141 66 -2 34S89 -72 38 -34S-7 88 72 56" strokeWidth="19"/>
      <path d="M20 -65C-95 -137 -141 66 -2 34S89 -72 38 -34S-7 88 72 56" strokeWidth="11" stroke={edge} strokeDasharray="2 5"/>
      <path d="M27 -73L43 -91L43 -77L68 -67L40 -60L47 -46L17 -53L29 -63L2 -70L-7 -102L13 -86Z" fill={gilt}/>
      <path d="M25 -60Q70 -50 83 -31T100 -21M25 -59Q17 -39 -26 -42M-71 -16L-41 -2L-22 -19M-61 22L-83 47L-60 62" strokeWidth="4"/>
      <circle cx="84" cy="-45" r="9" fill={gilt}/>
    </g>
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      <path d="M335 0H810V705L641 653Q703 382 608 300Q477 142 335 0Z" fill={ink("silk")} stroke={gilt} strokeWidth="9"/>
      <path d="M401 0Q566 198 699 290Q706 464 674 646M585 0Q656 174 735 290L733 672M720 0L768 289V683" fill="none" stroke="#391021" strokeWidth="26" opacity=".51"/>
      <path d="M645 316L821 260" stroke={ink("metal")} strokeWidth="34"/>
      <path d="M145 101H280V348H145Z" fill={ink("metal")} stroke={edge} strokeWidth="4"/>
      {seq(3).map(i=><path key={i} transform={`translate(209 ${159+i*64})`} d="M-47 11Q-62 -13 -27 -11Q-14 -37 8 -12Q43 -12 18 5Q8 8 2 -3M-44 10H52" stroke={edge} strokeWidth="5" fill="none"/>)}
      {stamp("lantern",399,179,1.23)}
      <path d="M365 383V517M322 393H408M341 521H389" stroke={ink("metal")} strokeWidth="18"/>
      <ellipse cx="365" cy="363" rx="70" ry="37" fill={ink("metal")} stroke={edge} strokeWidth="5"/>
      <path d="M288 345H442L415 319H315Z" fill={ink("metal")}/>
      <path d="M367 321Q345 282 375 258T355 177" stroke="#f9eacc" strokeWidth="4" fill="none" opacity=".5"/>
    </g>)}
    <path d="M664 433V324L712 312L728 292H872L888 312L936 324V433Z" fill={ink("metal")} stroke={edge} strokeWidth="7"/>
    <rect x="701" y="326" width="198" height="68" rx="6" fill={wood} stroke={gilt} strokeWidth="5"/>
    <rect x="641" y="393" width="318" height="37" rx="9" fill={ink("red")} stroke={gilt} strokeWidth="8"/>
    <path d="M652 429V449H684V429M916 429V449H948V429" fill={gilt}/>
    {stairs(467,222,139,10)}
  </g>;

  const gaol = <g>
    <rect width="1600" height="900" fill={ink("cell")}/>
    <rect width="1600" height="540" fill={ink("brick")}/>
    {pavement(535)}
    <path d="M0 0H1600V900H0Z" fill="#091521" opacity=".43"/>
    {[-1,1].map(s=><g key={s} transform={`translate(800 0) scale(${s} 1)`}>
      <path d="M334 139H538V323H334Z" fill={tint("#f0e3b9","#8baabe")} stroke="#131a21" strokeWidth="25"/>
      <path d="M334 313L538 313L254 757L-192 734Z" fill={night?"#9bc1df":"#fff2cc"} opacity=".11"/>
      {seq(5).map(i=><path key={i} d={`M${367+i*35} 136V326`} stroke="#141a1c" strokeWidth="12"/>)}
      <path d="M335 216H534" stroke="#181f25" strokeWidth="15"/>
      <path d="M0 86H160V553H0Z" fill="#101923"/>
      <path d="M160 132L223 174V552H160Z" fill="#0b1119"/>
      <path d="M610 0H837V792L610 547Z" fill={ink("cell")}/>
      <path d="M610 0H837V792L610 547Z" fill={ink("brick")}/>
      <path d="M0 43H810M0 91H810" stroke="#291e1b" strokeWidth="36"/>
      {seq(10).map(i=><rect key={i} x={i*64-10} y="93" width="22" height="490" fill={ink("iron")} />)}
      <rect x="0" y="355" width="624" height="29" fill={ink("iron")} stroke="#0d131b" strokeWidth="6"/>
      {seq(10).map(i=><circle key={i} cx={i*64} cy="370" r="6" fill="#60615b" stroke="#10161c" strokeWidth="4"/>)}
      <rect x="0" y="542" width="623" height="42" fill="#161e25"/>
      <rect x="579" y="10" width="83" height="640" fill={ink("iron")} stroke="#11161b" strokeWidth="13"/>
      {seq(19).map(i=><ellipse key={i} cx={188+21*i} cy={99+74*Math.sin(i*Math.PI/18)} rx="17" ry={i%2?6:11} fill="none" stroke="#0a1017" strokeWidth="7"/>)}
      {stamp("lantern",613,214,.95)}
      <ellipse cx="598" cy="292" rx="265" ry="298" fill={ink("shine")} opacity=".25"/>
    </g>)}
    <path d="M754 362V339A46 46 0 1 1 846 339V362" fill="none" stroke="#98784a" strokeWidth="20"/>
    <rect x="727" y="352" width="146" height="93" rx="7" fill={ink("metal")} stroke="#45331f" strokeWidth="9"/>
    <path d="M791 394A13 13 0 1 1 809 394L816 420H784Z" fill="#151517"/>
    {seq(65).map(i=><circle key={i} cx={211+i*421%1147} cy={239+i*i*71%382} r={1+i%3} fill={marble} opacity=".42"/>)}
  </g>;
  const suite=royalRoom(room);
  const brocade=["#865336","#334b6e","#41604b","#894459","#883533","#ad616b","#347368","#475c82","#745575","#636e43"][suite?.index??0];
  const chamber=suite&&<g>
    {suite.wing==="west"?archive:garden}
    <path d="M0 0H1600V74H0ZM0 756H1600V900H0Z" fill="#311d20"/>
    <path d="M0 760H1600M0 70H1600" stroke={gilt} strokeWidth="6"/>
    {[-1,1].map(s=><g key={s} transform={s===1?"translate(1600,0) scale(-1,1)":""}>
      <path d="M0 0H640Q520 268 286 411Q406 589 373 829L0 850Z" fill={brocade}/>
      {seq(10).map(i=><path key={i} d={`M${100+i*53} 0 Q${120+i*35} 230 ${190+i*11} 412 Q${250+i*14} 630 ${140+i*25} 820`} fill="none" stroke={i%2?"#210e19":"#fff4ba"} strokeWidth={i%2?23:5} opacity=".14"/>)}
      <path d="M640 0Q520 268 286 411Q406 589 373 829M0 445L288 410" stroke={gilt} strokeWidth="9" fill="none"/>
      <path d="M290 411L326 554" stroke={gilt} strokeWidth="4"/><circle cx="326" cy="554" r="17" fill={gilt}/>
    </g>)}
    <rect x="679" y="34" width="242" height="77" fill="#302128" stroke={gilt} strokeWidth="4"/>
    <text x="800" y="88" fontFamily="KaiTi,serif" fontSize="41" letterSpacing="8" fill="#f7dea6" textAnchor="middle">{suite.name}</text>
    <path d="M490 900L607 739H993L1110 900Z" fill={brocade} stroke={gilt} strokeWidth="6"/>
  </g>;
  const scene = chamber || teaNook || (room==="harem"?garden:room==="west"?court:room==="gaol" ? gaol : room==="archive" ? archive :
    room==="court" ? court : room==="garden" ? garden : room==="throne" ? throne : gate);
  return <svg className="ts-bg-img" aria-hidden="true" focusable="false" viewBox="0 0 1600 900"
    preserveAspectRatio="xMidYMid slice" width="100%" height="100%"
    style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}
    xmlns="http://www.w3.org/2000/svg">
    {defs}{scene}
    {night&&<rect width="1600" height="900" fill="#101830" opacity=".14"/>}
    <rect width="1600" height="900" fill={ink("shade")}/>
    <rect width="1600" height="900" fill={ink("paper")} opacity=".095" style={{mixBlendMode:"soft-light"}}/>
  </svg>;
}
