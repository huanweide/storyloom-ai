/** 本地小像。输入只认版本、服饰与年龄分组、八位十六进制造型编号。
 * 新图风格若调整需同时升级 URL 中的版本，避免长期缓存覆盖旧档。
 */
const palettes = [
  // 天色、远山、衣身、暗褶、缘饰
  ["#e1c6a1", "#51434c", "#983f3b", "#3b2836", "#f4c879"],
  ["#c8dbc8", "#436165", "#356b69", "#1c3640", "#e8c788"],
  ["#efd7ac", "#85684f", "#865131", "#38242c", "#f4cc82"],
  ["#cbd5e7", "#475778", "#50689b", "#232d54", "#d2dbeb"],
  ["#e6c3c0", "#81566a", "#944e6c", "#472845", "#f2d09d"],
  ["#c6ccbf", "#526157", "#575e37", "#2a3136", "#ddb96b"],
  ["#ebd7bd", "#6d6c7a", "#564568", "#271e37", "#dcc0a3"],
  ["#a8c5cb", "#445866", "#394551", "#111c29", "#e2b86e"],
] as const;

const skinTones = [
  ["#ffebd3", "#da936d", "#985346"],
  ["#ffe4c5", "#d78c67", "#8d4f3c"],
  ["#edbb8d", "#bc744e", "#7d4130"],
  ["#ffe7d5", "#e6a083", "#9d5845"],
  ["#dca378", "#ad6945", "#6f3b32"],
] as const;

function gradient(id: string, start: string, end: string) {
  return `<linearGradient id="${id}" x1="0" x2=".4" y1="0" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient>`;
}

export function drawResidentPortrait(key: string): string | null {
  const m = /^v1-([012])([0-4])([0-5])-([0-9a-f]{8})$/.exec(key);
  if (!m) return null;
  const style = Number(m[1]), age = Number(m[2]), job = Number(m[3]);
  const young = age < 2, elder = age === 4, woman = style === 1;
  // 每项单独取样，以免相邻编号只改变一处颜色。
  let state = parseInt(m[4], 16);
  function pick(n: number) {
    state = (state + 0x6d2b79f5) | 0;
    let z = Math.imul(state ^ state >>> 15, state | 1);
    z ^= z + Math.imul(z ^ z >>> 7, z | 61);
    return ((z ^ z >>> 14) >>> 0) % n;
  }
  const [sky, hill, robe, fold, trim] = palettes[pick(palettes.length)];
  const [light, tan, shade] = skinTones[pick(skinTones.length)];
  const hair = elder ? ["#565250", "#77746d", "#403f44"][pick(3)] : ["#241d22", "#1e2230", "#302125", "#292629"][pick(4)];
  const shine = elder ? "#e6dfcf" : age === 3 ? "#b6a393" : ["#705552", "#536276", "#806252"][pick(3)];
  const bun = pick(4), fringe = pick(3), flip = pick(2);
  const jaw = young ? 23 : style === 2 ? 21 + pick(9) : 12 + pick(9);
  const chin = age === 0 ? 204 : age === 1 ? 212 : 215 + pick(8);
  const cheek = young ? 83 : (style === 2 ? 86 : 90) + pick(5);
  const eyeHeight = young ? 10 : woman ? 6 + pick(3) : 4 + pick(3);
  const lift = pick(8) - 3, tilt = pick(8) - 4, gaze = pick(5) - 2;
  const start = young ? 151 : 140 + pick(5), gap = 27 + pick(7);
  const brow = style === 2 && !young ? 6 + pick(3) : 3 + pick(3);
  const mouth = young ? 181 : 184 + pick(6), smile = pick(6) - 2;
  const iris = ["#683c27", "#443437", "#43352f", "#64362b"][pick(4)];
  const pin = woman || job === 2 || job === 4;
  const beard = style === 2 && age >= 3 && (elder || pick(3) !== 0);
  const sunX = pick(2) ? 238 : 82;
  const skyLine = Array.from({ length: 5 }, (_, i) => `L${60 * i + 30} ${105 + pick(76)}`).join(" ");
  const petals = Array.from({length: 11}, () => `<ellipse rx="${1 + pick(3)}" ry="${1 + pick(2)}" transform="translate(${pick(320)} ${12 + pick(205)}) rotate(${pick(180)})"/>`).join("");

  function eye(side: number) {
    const lid = `M-18 ${-lift} Q-5 ${-eyeHeight - 5} 15 2 Q-4 ${eyeHeight + 2} -18 ${-lift}Z`;
    return `<g transform="translate(${160 + side * gap} ${start}) scale(${-side} 1)">
      <path fill="${shade}" opacity=".23" d="M-22 -9 Q-3 -17 17 -4 Q-4 -10 -22 -3Z"/>
      <path fill="${hair}" d="M-24 ${-13 - tilt} Q-15 ${-22 - tilt} 14 -15 L17 ${-16 + brow} Q-6 -19 -24 ${-13 - tilt}Z"/>
      <clipPath id="eye${side}"><path d="${lid}"/></clipPath>
      <path d="${lid}" fill="#fff6e6"/>
      <g clip-path="url(#eye${side})">
        <circle cx="${-side * gaze}" cy="-1" r="${eyeHeight + 1}" fill="${iris}"/>
        <circle cx="${-side * gaze}" cy="-1" r="${Math.max(3, eyeHeight - 2)}" fill="#20191e"/>
        <circle cx="${-side * gaze + side * 2}" cy="-3" r="1.7" fill="white"/>
      </g>
      <path fill="#301e21" d="M-22 ${-lift - 3} Q-4 ${-eyeHeight - 9} 16 2 Q-3 ${-eyeHeight - 4} -17 ${2 - lift}Z"/>
      <path fill="none" stroke="${shade}" stroke-width="1.1" d="M-17 ${2 - lift} Q-12 ${eyeHeight} -2 ${Math.ceil(eyeHeight / 2)}"/>
      ${age >= 3 ? `<path fill="none" stroke="${shade}" opacity=".5" d="M-17 3l-8 5 M-12 8q9 7 20 2 M-15 29q-10 8-9 18"/>` : ""}
    </g>`;
  }

  const topknots = [
    `<ellipse cx="158" cy="42" rx="35" ry="32"/><path d="M136 20q33-13 44 14q-18-20-44-14" fill="${shine}"/>
     <path d="M129 47q31-8 58 1" stroke="${trim}" stroke-width="5" fill="none"/>`,
    `<ellipse cx="113" cy="58" rx="35" ry="31"/><ellipse cx="207" cy="58" rx="35" ry="31"/>
     <path d="M83 53q15-29 44-17M192 37q30-11 43 17" fill="none" stroke="${shine}" stroke-width="3"/>`,
    `<path d="M135 57Q103 18 148 14Q184 3 212 31Q185 23 172 44Z"/>
     <path d="M138 38Q163 14 185 24" stroke="${shine}" fill="none" stroke-width="4"/>`,
    `<path d="M119 53Q126 20 154 24L186 25Q208 30 208 59Z"/><path fill="${fold}" stroke="${trim}" stroke-width="2" d="M128 49L123 28L162 18L197 27L194 53Z"/>
     <path fill="${trim}" d="M162 25l7 9-7 10-7-10Z"/>`,
  ];
  const locks = [
    "M77 148 Q72 40 152 41 Q220 29 241 104 L235 156 Q211 100 170 78 Q162 113 103 118 Q140 100 138 84 Q96 112 83 173Z",
    "M83 167 Q52 74 129 43 Q205 17 237 99 L235 161 Q213 114 190 102 Q143 94 123 73 Q122 117 93 132 Z",
    "M78 159 Q53 56 146 38 Q222 29 239 111 L235 175 Q213 113 184 95 L191 114 Q161 93 153 77 Q149 107 125 117 L129 98 Q114 126 92 126 Z",
  ];
  const uniforms = [
    "",
    `<path fill="#634138" stroke="#311f24" stroke-width="4" d="M56 258l21-8 32 47h102l32-47 21 8-24 62H80Z"/>
     <g fill="${trim}"><circle cx="96" cy="309" r="5"/><circle cx="224" cy="309" r="5"/></g>`,
    `<path stroke="${trim}" stroke-width="2" fill="none" d="M225 269q12 33 67 30M260 292q-8-17-19-15q3 15 19 15M277 297q3-19-10-22q-3 10 10 22"/>
     <g fill="#f7ceb9"><circle cx="232" cy="275" r="6"/><circle cx="241" cy="282" r="4"/></g>`,
    `<path fill="${fold}" stroke="${trim}" stroke-width="2" d="M15 313Q17 264 65 252L109 306L108 331ZM305 313Q303 264 255 252L211 306L212 331Z"/>
     <path stroke="${trim}" stroke-width="2" d="M42 282l50 15M278 282l-50 15M32 295l57 14M288 295l-57 14"/>`,
    `<path stroke="#58706a" stroke-width="14" fill="none" d="M58 255l43 68"/><circle cx="76" cy="282" r="9" stroke="#e6cc97" stroke-width="3" fill="#659984"/>`,
    `<path fill="${trim}" d="M229 278l16-16 16 16-16 16Z"/><path fill="${fold}" d="M240 273h10v10h-10z"/>`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384" viewBox="0 0 320 320">
  <defs>
    ${gradient("sky", sky, "#fff1d5")}
    ${gradient("silk", robe, fold)}
    ${gradient("hair", shine, hair)}
    <radialGradient id="skin" cx=".45" cy=".44" r=".62">
      <stop stop-color="${light}"/><stop offset=".66" stop-color="${light}"/>
      <stop offset="1" stop-color="${tan}"/>
    </radialGradient>
    <radialGradient id="rouge"><stop stop-color="#b24835" stop-opacity=".3"/><stop offset="1" stop-color="#b24835" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="320" height="320" fill="url(#sky)"/>
  <circle cx="${sunX}" cy="94" r="58" fill="#fff6da" opacity=".92"/>
  <path fill="${hill}" opacity=".29" d="M-10 156 ${skyLine} L330 135V340H-10Z"/>
  <path fill="${hill}" opacity=".42" d="M0 216L54 159L81 187L114 170L245 212L320 173V330H0Z"/>
  <path stroke="#fff8e3" opacity=".62" stroke-width="3" d="M-5 182h92M12 193h60M230 155h88M262 144h64"/>
  <g transform="${flip ? "translate(320) scale(-1 1)" : "translate(0)"}">
    <path fill="${hill}" d="M0 39Q45 66 101 36L55 60L71 75L46 63Q26 64 0 55ZM20 53L56 13L33 49Z"/>
    <g fill="#fff4d9"><circle cx="51" cy="28" r="6"/><circle cx="59" cy="26" r="5"/><circle cx="55" cy="35" r="5"/><circle cx="64" cy="70" r="6"/>${petals}</g>
    <path fill="${hair}" d="M80 109Q72 30 164 40Q250 41 242 139Q234 212 274 269L44 273Q75 216 80 109Z"/>
    <g fill="${hair}">${topknots[bun]}</g>
    ${pin ? `<path stroke="${trim}" stroke-width="4" d="M166 64l91-35"/><g stroke="${trim}" fill="#fff2da" stroke-width="2"><circle cx="235" cy="34" r="9"/><circle cx="245" cy="43" r="8"/><circle cx="232" cy="48" r="8"/></g><path d="M247 46v49" stroke="${trim}" stroke-width="2"/><path fill="${robe}" d="M247 88l5 9-5 9-5-9Z"/>` : ""}
    <path d="M129 185L126 228L85 249L158 307L233 247L194 223L191 186Z" fill="${tan}"/>
    <path fill="${shade}" opacity=".5" d="M127 186H194L193 223L156 243L127 223Z"/>
    <path fill="url(#silk)" d="M-6 331Q4 265 76 243L115 218L160 269L205 218L244 243Q316 265 326 331Z"/>
    <path fill="#fcf0d4" d="M113 218l12-9 35 48 35-48 12 9-47 62Z"/>
    <path fill="${fold}" stroke="${trim}" stroke-width="2.5" d="M114 213L83 236L171 330H218ZM206 213L236 236L149 330H102Z"/>
    <path fill="none" stroke="${robe}" stroke-width="8" d="M105 229l44 49M216 229l-84 92"/>
    ${uniforms[job]}
    <g transform="rotate(${tilt} 160 153)">
      <g fill="${tan}" stroke="${shade}" stroke-width="1.5"><ellipse cx="88" cy="150" rx="14" ry="21"/><ellipse cx="232" cy="150" rx="14" ry="21"/></g>
      <path fill="url(#skin)" stroke="${shade}" stroke-width="1.4"
       d="M${cheek} 140Q${cheek - 5} 55 160 58Q${325 - cheek} 55 ${320 - cheek} 140Q${321 - cheek} 182 ${160 + jaw} ${chin - 9}Q160 ${chin + 9} ${160 - jaw} ${chin - 9}Q${cheek - 1} 182 ${cheek} 140Z"/>
      <ellipse cx="116" cy="164" rx="22" ry="12" fill="url(#rouge)"/><ellipse cx="204" cy="164" rx="22" ry="12" fill="url(#rouge)"/>
      ${eye(1)}${eye(-1)}
      <path d="M161 ${start + 4}L154 ${mouth - 16}L162 ${mouth - 12}L169 ${mouth - 16}L160 ${mouth - 16}Z" fill="${shade}" opacity=".48"/>
      <path fill="${woman && !young ? "#b94e47" : shade}" d="M144 ${mouth - smile} Q155 ${mouth - 4} 160 ${mouth - 2} Q165 ${mouth - 4} 176 ${mouth - smile} Q160 ${mouth + 13} 144 ${mouth - smile}Z"/>
      <path fill="none" stroke="#753b36" stroke-width="1.45" d="M142 ${mouth - smile}Q159 ${mouth + 2} 178 ${mouth - smile}"/>
      ${beard ? `<path d="M129 193Q136 178 158 179Q151 185 129 193M191 193Q184 178 162 179Q169 185 191 193M139 206Q158 211 181 206Q170 ${elder ? 254 : 228} 156 ${elder ? 259 : 234}Z" fill="${hair}"/>` : ""}
      <path fill="${hair}" d="${locks[fringe]}"/>
      <g fill="none" stroke="${shine}" stroke-linecap="round" opacity=".67">
        <path stroke-width="4" d="M90 103Q107 53 156 47M178 50Q213 59 226 97"/>
        <path d="M99 97Q120 59 150 56M111 98Q132 78 136 68M175 56Q221 85 218 104M88 158Q82 176 77 193M234 166q-1 22 9 40"/>
      </g>
      ${woman && age >= 2 ? `<g fill="${trim}"><circle cx="85" cy="169" r="4"/><path d="M85 173l4 16-4 12-4-12Z"/><circle cx="235" cy="169" r="4"/><path d="M235 173l4 16-4 12-4-12Z"/></g>` : ""}
    </g>
  </g></svg>`;
}

export function portraitResponse(key: string, versioned: boolean): Response {
  const svg = drawResidentPortrait(key);
  if (!svg) return new Response(null, { status: 404 });
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": versioned ? "public, max-age=31536000, immutable" : "private, no-cache",
      "X-Avatar-Source": "resident-portrait",
    },
  });
}
