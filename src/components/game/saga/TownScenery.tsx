import {useId} from "react";

// 近景与衬景分开，装饰不抢交互物件的命中区域。
const themes:Record<string,[string,string,string]> = {
  tea:["茶","#386359","#c2d9b2"],shop:["药","#414f38","#d0ca83"],
  sword:["剑","#2f414c","#f4ad59"],cloth:["绫","#723e42","#f5c8aa"],
  merchant:["货","#855631","#ffdda0"],"erotic-shop":["幽","#65374c","#f2b5a7"],
  black:["藏","#263742","#8cc7c0"],blackmarket:["夜","#243943","#d5aa69"],
  slave:["契","#684636","#ceac76"],workshop:["工","#755034","#f7cd8b"],
  dungeon:["狱","#2e3d44","#a2bbbd"],courtyard:["庭","#3c574c","#d7daac"],
  market:["市","#893e2d","#ffcd80"],"merchant-street":["商","#2e554f","#ffc87b"],
  arena:["武","#7d3227","#ffc779"],manor:["裴","#482d27","#efa957"],homes:["巷","#314648","#fed098"]
};
const seq=(n:number)=>Array.from({length:n},(_,i)=>i);
export function TownScenery({code,dark,painted}:{code:string;dark:boolean;painted:boolean}){
  const key=useId().replace(/[^a-z0-9]/gi,"");
  const [group,room]=code.split("/");
  const [mark,shade,light]=themes[group]||themes.market;
  const heat=["forge","stove","still"].includes(room);
  const outside=["market","merchant-street","courtyard","manor","homes","blackmarket"].includes(group)||["yard","wagon","stall"].includes(room);
  const glow=heat?"#ff9846":dark?"#f4b960":light;
  const ink=(id:string)=>"url(#"+key+id+")";
  return <div className="town-scenery" aria-hidden="true" data-night={dark} data-painted={painted}>
    <svg className="stage-lights" viewBox="0 0 1440 760" preserveAspectRatio="none">
      <defs>
        <linearGradient id={key+"shade"} x1="0" x2="1" y1="0" y2=".4">
          <stop stopColor={shade} stopOpacity=".32"/><stop offset=".54" stopColor={shade} stopOpacity="0"/><stop offset="1" stopColor="#120f0a" stopOpacity=".28"/>
        </linearGradient>
        <radialGradient id={key+"glow"}><stop stopColor={glow} stopOpacity={heat?".54":".31"}/><stop offset="1" stopColor={glow} stopOpacity="0"/></radialGradient>
        <linearGradient id={key+"silk"}><stop stopColor="#170f0d"/><stop offset=".21" stopColor={shade}/><stop offset=".6" stopColor={shade}/><stop offset="1" stopColor="#130e0c"/></linearGradient>
      </defs>
      <path d="M0 0H1440V760H0Z" fill={ink("shade")}/>
      <ellipse cx={heat?1110:965} cy={heat?365:185} rx={heat?356:612} ry="344" fill={ink("glow")}/>
      {!painted&&outside&&<g fill={ink("silk")} stroke="#e7c17b" strokeWidth="2">
        {seq(10).map(i=><path key={i} transform={"translate("+i*146+" 0)"} d="M0 0H145V65Q72 110 0 65Z" opacity=".86"/>)}
      </g>}
      {!painted&&!outside&&<g opacity=".89">
        <path fill={ink("silk")} d="M0 0H1440V42H0ZM0 0H72L52 650H0ZM1440 0H1368L1388 650H1440Z"/>
        <path stroke="#c09b61" strokeWidth="4" fill="none" d="M12 392L24 29H1416L1428 392M36 39L39 280M1404 39L1401 280"/>
      </g>}
      {!painted&&group==="shop"&&room!=="yard"&&<g transform="translate(965 74) skewY(-4)" opacity=".82">
        {seq(32).map(i=><g key={i} transform={"translate("+i%8*56+" "+Math.floor(i/8)*45+")"}>
          <rect width="54" height="43" fill="#442b1c" stroke="#221a13" strokeWidth="2"/>
          <rect x="5" y="5" width="44" height="32" fill="#6a4228" stroke="#b08853"/>
          <rect x="18" y="10" width="18" height="7" fill="#d5bd91"/><circle cx="27" cy="27" r="4" fill="#c69958"/>
        </g>)}
      </g>}
      {!painted&&["cloth","erotic-shop"].includes(group)&&<g opacity=".86">
        {["#663047","#b78056","#3c686c","#8c4041","#d2be8c"].map((c,i)=><g key={c} transform={"translate("+(1100+i*57)+" 0)"}>
          <path d={"M0 0H54V"+(210+i*17)+"q-27 15 -54 0Z"} fill={c}/><path stroke="#f2d390" fill="none" d="M6 0V191M45 0V191M10 144l17 21 14-21-14-21Z"/>
        </g>)}
      </g>}
      {!painted&&["sword","workshop"].includes(group)&&<g transform="translate(1125 12)" opacity=".89">
        {seq(4).map(i=><g key={i} transform={"translate("+i*66+" 0) rotate("+(i-2)*4+")"}>
          <path stroke="#302317" strokeWidth="9" d="M0 0V95"/><path stroke="#ceaa71" strokeWidth="8" d="M-21 90H21"/>
          <path fill={group==="sword"?"#a3b4b1":"#885f3c"} stroke="#29211b" d={group==="sword"?"M-9 94H9V268L0 300 -9 268Z":"M-28 93H28V152H-28Z"}/>
          <path stroke="#fff5d4" d="M0 94V226"/>
        </g>)}
      </g>}
      {!painted&&["merchant","black","slave","dungeon"].includes(group)&&<g transform="translate(996 55)">
        {seq(6).map(i=><g key={i} transform={"translate("+i*74+" 0)"}>
          <path d="M0 0V285" stroke="#201711" strokeWidth="11"/><path d="M3 0V280" stroke="#9b794f" strokeWidth="3"/>
          {i%2===0&&<path fill={shade} stroke={light} d="M-15 80H15V172L0 191 -15 172Z"/>}
        </g>)}
      </g>}
      {!painted&&group==="tea"&&<g stroke="#aa9264" strokeWidth="4" opacity=".75">
        {seq(18).map(i=><path key={i} d={"M925 "+(50+i*7)+"h485"}/>)}
        <path stroke="#45382a" d="M960 40V181M1250 40V181M1380 40V181"/>
      </g>}
    </svg>
    {!painted&&<svg className="stage-emblem" viewBox="0 0 78 218">
      <path d="M38 0V34M16 52L39 26 62 52" stroke="#4a2d19" strokeWidth="4" fill="none"/>
      <path d="M7 48H71V158L39 178 7 158Z" fill={shade} stroke="#342319" strokeWidth="4"/>
      <path d="M12 54H66V153L39 171 12 153Z" stroke={light} strokeWidth="1.5" fill="none"/>
      <path stroke="#e6b670" strokeWidth="3" d="M39 177V196M34 212L39 190 44 212M39 191V214"/>
      <text x="39" y="123" textAnchor="middle" fill="#ffe5ab" fontFamily="KaiTi,serif" fontWeight="bold" fontSize="41">{mark}</text>
    </svg>}
    {heat&&<div className="stage-steam">{seq(3).map(i=><i key={i} style={{animationDelay:-i*1.45+"s"}}/>)}</div>}
  </div>
}

// 每处入口一枚独立线刻。文字仍由导航按钮提供，徽记不重复朗读。
const badges:Record<string,string>={
  market:"M3 10 6 4h12l3 6M3 10h18v2q-2 4-6 0-3 4-6 0-4 4-6 0ZM5 15v5h14v-5M9 20v-4h6v4M9 5v5M15 5v5",
  "merchant-street":"M3 9h18L15 4H9ZM6 9v12M18 9v12M9 12h6v5H9ZM12 4V2M3 21h18M8 6h8",
  blackmarket:"M18 12a7 7 0 0 1-7-9A9 9 0 1 0 21 13ZM16 3v5M13.5 5.5h5M7 15h6M10 12v6",
  "erotic-shop":"M12 21C6 18 4 14 3 10q5 0 9 5 4-5 9-5c-1 4-3 8-9 11ZM8 11q0-5 4-9 4 4 4 9M12 14v6",
  arena:"M4 3l4 1 12 13-3 3L4 7ZM3 20l5-5m7-7 5-5-1 5-3 3M6 14l4 4m4 0 4-4m0 4 3 3M3 21l3-3",
  courtyard:"M3 20h18M5 20V9m14 11V9M2 9q6-1 10-6 4 5 10 6ZM9 20v-7a3 3 0 0 1 6 0v7",
  brothel:"M12 2v3M7 5h10M7 18h10M12 18v4M9 18l-1 3m7-3 1 3M8 5C1 6 1 17 8 18M16 5c7 1 7 12 0 13M10 5q-4 6 0 13m4-13q4 6 0 13",
  dungeon:"M6 11V8a6 6 0 1 1 12 0v3M4 11h16v10H4ZM12 15v3M7 14v4m10-4v4",
  workshop:"M5 20 15 9m-4-4 3-3 8 8-3 3ZM3 18l3 3M3 4l6 6m6 5 6 6M3 4l5 1M3 4l1 5",
  inn:"M7 3h10M9 3v4q-7 5-4 11l2 3h10l2-3q3-6-4-11V3M7 10h10M5 14h14M8 17h8",
  manor:"M2 8h20L12 3ZM5 8v13h14V8M8 21V11h8v10m-4-10v10M3 21h18M9 15h1m4 0h1",
  homes:"M2 11l6-5 6 5M4 10v10h8V10m-5 10v-5h2v5M13 7l3-3 6 5m-7 2h5v9h-5",
  palace:"M2 10Q8 9 12 3Q16 9 22 10L21 12H3ZM5 12V19M9 12V19M15 12V19M19 12V19M2 20H22M12 3V1",
  justice:"M12 3v17M6 21h12M4 7l8-2 8 2M5 7l-3 8h6Zm14 0-3 8h6ZM2 15q3 4 6 0m8 0q3 4 6 0",
};
export function WardBadge({venue}:{venue:string}){
  return <svg className="ward-badge" aria-hidden="true" viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round"><path d={badges[venue]||badges.market}/></svg>
}