"use client";

/**
 * d20 新链路样板页（2026-12-16 用户令：判定与生成解耦）
 *
 * 视觉：照抄 MIT 开源 @3d-dice/dice-box-threejs —— 真实二十面体 + 高可视化材质 +
 *       cannon-es 物理抛掷 + 聚光投影；投掷音效与动画同步，力度/重力可调。
 *
 * 链路（用户原话落地）：
 *   我写提示词 / 某种行为 → 触发判定 → 投掷 → 结果(d20=4) → 作为「一定权重的附加提示词」
 *   （**原提示词不变**）→ 立刻流式输出下一楼；判定与生成解耦，不等判定先出结果。
 *
 * 判定双模式：
 *   1) 真随机：骰面即结果，零等待、零加成；
 *   2) LLM 加成：短暂分析上下文 + 固定角色卡背景 → 作为加成 → 再判定。
 *      演示页用 mockAssistBonus（本地可解释规则，标注「演示口径」）模拟这一步；
 *      真实链路由服务端 /api/game/roll 的快判产出 bonus。
 *
 * 本页不连存档、不推进回合，流式输出是本地逐字演示，专门给用户看新链路长什么样。
 */

import { useEffect, useRef, useState } from "react";
import { OpenSourceDiceBox } from "@/components/game/saga/OpenSourceDiceBox";
import { gameAudio } from "@/components/game/saga/game-audio";
import { judgeInMode, mockAssistBonus, type JudgeMode, type WeightedJudge } from "@/core/game/roll-modes";
import { rateToThreshold } from "@/core/game/d20";

const S = {
  page: {
    minHeight: "100vh",
    background: "radial-gradient(1200px 700px at 50% -10%, #2b3340 0%, #151a22 55%, #0e1218 100%)",
    color: "#e8dfc9",
    fontFamily: "ui-monospace, 'SFMono-Regular', Consolas, monospace",
    padding: "28px 20px 80px",
    boxSizing: "border-box" as const,
  },
  wrap: { maxWidth: 1120, margin: "0 auto" },
  top: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 22 },
  back: { color: "#b9c2cf", textDecoration: "none", fontSize: 13, border: "1px solid #3a4553", borderRadius: 8, padding: "7px 12px" },
  tag: { fontSize: 11, letterSpacing: 2, color: "#7f8b9a" },
  h1: { margin: "0 0 6px", fontSize: 28, fontWeight: 700, letterSpacing: 1, color: "#f2e9d2" },
  sub: { margin: "0 0 22px", fontSize: 13, color: "#9aa6b5", lineHeight: 1.7, maxWidth: 860 },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, alignItems: "start" },
  card: { background: "rgba(24,30,39,0.85)", border: "1px solid #333f4d", borderRadius: 16, padding: 18, marginBottom: 18 },
  cardTitle: { margin: "0 0 4px", fontSize: 14, color: "#e6c98a", letterSpacing: 1, fontWeight: 700 },
  hint: { fontSize: 11, color: "#7f8b9a", lineHeight: 1.6, margin: "0 0 12px" },
  stage: {
    background: "radial-gradient(closest-side, rgba(120,170,230,0.10), transparent 72%)",
    borderRadius: 14, border: "1px dashed #3d4d63", height: 340,
    position: "relative" as const, overflow: "hidden",
  },
  credit: { position: "absolute" as const, bottom: 8, right: 12, fontSize: 10, color: "#5f6a78", zIndex: 2 },
  field: { display: "block", fontSize: 11, color: "#9aa6b5", margin: "12px 0 5px", letterSpacing: 1 },
  input: {
    width: "100%", boxSizing: "border-box" as const, background: "#11161d", color: "#e8dfc8",
    border: "1px solid #3a4553", borderRadius: 9, padding: "9px 11px", fontSize: 13,
    fontFamily: "inherit", resize: "vertical" as const, minHeight: 58,
  },
  btns: { display: "flex", flexWrap: "wrap" as const, gap: 8, marginTop: 14, alignItems: "center" },
  btn: (primary?: boolean) => ({
    cursor: "pointer", border: primary ? "1px solid #d9a441" : "1px solid #46515f",
    background: primary ? "linear-gradient(180deg,#e6b354,#c8912f)" : "rgba(255,255,255,0.04)",
    color: primary ? "#241a08" : "#cbd4df", fontWeight: 700, fontSize: 13,
    borderRadius: 9, padding: "9px 16px", letterSpacing: 1,
  }),
  mode: (active: boolean) => ({
    cursor: "pointer", fontSize: 12, borderRadius: 8, padding: "7px 12px",
    border: active ? "1px solid #6ea8e0" : "1px solid #3a4553",
    background: active ? "rgba(110,168,224,0.16)" : "transparent",
    color: active ? "#bcd8f5" : "#8d99a8", fontWeight: 700,
  }),
  row: { display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "7px 0", borderBottom: "1px solid #2c3642", fontSize: 12 },
  k: { color: "#8d99a8", letterSpacing: 1 },
  v: { color: "#e8dfc8", fontWeight: 600 },
  eq: { textAlign: "center" as const, margin: "14px 0 2px", fontSize: 26, fontFamily: "ui-monospace, monospace", letterSpacing: 2 },
  verdict: (tone: string) => ({ textAlign: "center" as const, fontSize: 19, fontWeight: 700, color: tone, margin: "4px 0 10px" }),
  chain: { display: "flex", flexWrap: "wrap" as const, gap: 6, alignItems: "center", margin: "10px 0", fontSize: 11, color: "#9aa6b5" },
  chip: (on: boolean) => ({
    borderRadius: 6, padding: "4px 8px", border: `1px solid ${on ? "#6ea8e0" : "#333f4d"}`,
    background: on ? "rgba(110,168,224,0.14)" : "rgba(255,255,255,0.03)", color: on ? "#bcd8f5" : "#7f8b9a",
  }),
  arrow: { color: "#556174" },
  origPrompt: { background: "#11161d", border: "1px solid #2c3642", borderRadius: 8, padding: "8px 10px", fontSize: 12, color: "#b9c2cf", lineHeight: 1.6, marginTop: 6 },
  hintBox: { background: "rgba(110,168,224,0.08)", border: "1px solid #3c5a78", borderRadius: 8, padding: "9px 11px", fontSize: 12, color: "#bcd8f5", lineHeight: 1.65, marginTop: 8 },
  stream: { background: "#0d1218", border: "1px solid #2c3642", borderRadius: 10, padding: 14, fontSize: 13.5, color: "#e8dfc8", lineHeight: 1.85, minHeight: 120, marginTop: 10, whiteSpace: "pre-wrap" as const },
  cursor: { display: "inline-block", width: 7, height: 15, background: "#e6b354", marginLeft: 2, animation: "blink 1s steps(1) infinite" },
  slider: { width: "100%", accentColor: "#e6b354" },
  note: { fontSize: 11.5, color: "#7f8b9a", lineHeight: 1.7, marginTop: 12 },
  swatches: { display: "flex", gap: 8, marginTop: 8 },
  swatch: (active: boolean, bg: string) => ({
    width: 26, height: 26, borderRadius: 7, cursor: "pointer", background: bg,
    border: active ? "2px solid #e6b354" : "1px solid #46515f", boxShadow: active ? "0 0 0 2px rgba(230,179,84,0.25)" : "none",
  }),
};

/** 比 bloodmoon 更「可视化」的材质：深蓝底 + 浅灰描边 + 亮数字，深色舞台里辨识度最高 */
const THEMES = [
  { key: "starynight", label: "星夜·高辨识", bg: "linear-gradient(135deg,#091636,#8597AD)" },
  { key: "bronze", label: "青铜", bg: "linear-gradient(135deg,#643100,#FFD059)" },
  { key: "dragons", label: "龙鳞", bg: "linear-gradient(135deg,#1b4332,#7fd1a5)" },
  { key: "bloodmoon", label: "血月", bg: "linear-gradient(135deg,#6F0000,#CDB800)" },
];

/** 示例角色卡背景（LLM 加成模式会拿它做加成依据） */
const PERSONA =
  "你是王府世子，剑术大成，随身带着父皇赐的令牌；昨夜饮酒、肩上有旧伤。";

/** 下一楼正文模板：按判定档位给不同的叙述骨架（逐字流式演示） */
function nextFloorText(r: WeightedJudge, action: string): string {
  const act = action.trim() || "你向前迈出一步";
  const head = `你${act}。骰子落定，${r.label}——`;
  const body: Record<string, string> = {
    critical_success: "事情比预想的还顺：对方不仅答应，还主动递来一份意料之外的助力，局面一下打开。",
    success: "对方沉吟片刻，终究点了头。阻力没有真正挡住，事情往前推了一步。",
    partial: "对方松了口，却留了个尾巴——话答应得含糊，你心里清楚这事还没完。",
    fail: "对方没接。话说到一半就被岔开，条件谈不拢，这一轮只能先退回来另想办法。",
    critical_fail: "非但没成，还当场露了怯。一句失言让气氛陡然变了，你得为这个代价买单。",
  };
  const tail = r.mode === "assisted"
    ? `\n\n（附加层权重 ${r.weight}% 已生效：${r.reasons[0] || "上下文分析"}，这一楼的走向据此改写。）`
    : "\n\n（真随机：骰面即结论，未做上下文加成。）";
  return head + (body[r.key] || body.success) + tail;
}

export default function DiceDemoPage() {
  const [rollToken, setRollToken] = useState(0);
  const [value, setValue] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [colorset, setColorset] = useState("starynight");
  const [mode, setMode] = useState<JudgeMode>("assisted");
  const [weight, setWeight] = useState(60);
  const [strength, setStrength] = useState(2.2);
  const [gravity, setGravity] = useState(320);
  const [prompt, setPrompt] = useState("我提剑上前，请对方让开这条路");
  const [judge, setJudge] = useState<WeightedJudge | null>(null);
  const [streamText, setStreamText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const audioArmedRef = useRef(false);
  const streamTimerRef = useRef<number | null>(null);

  // 首次用户手势内解锁音频（浏览器自动播放策略）
  useEffect(() => {
    const unlock = () => {
      if (audioArmedRef.current) return;
      audioArmedRef.current = true;
      gameAudio.arm();
      gameAudio.setSfxMuted(false);
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  useEffect(() => () => {
    if (streamTimerRef.current) window.clearInterval(streamTimerRef.current);
  }, []);

  // 投掷：点数先定（真随机），动画停 → 立刻出结果 + 立刻流式输出下一楼；不等判定。
  const roll = () => {
    if (rolling) return;
    if (streamTimerRef.current) window.clearInterval(streamTimerRef.current);
    setStreamText("");
    setStreaming(false);
    setJudge(null);
    // 点数由骰盘落定时给出（onRollDone(v)），骰面与判定同源；这里只重置并触发一次抛掷。
    setValue(0);
    setRollToken((t) => t + 1);
  };

  // 动画停稳回调：此刻出结果并启动流式。判定加成用本地可解释规则即时算出（演示口径）。
  // 注意：落定不再补骰声（那是“吵”的来源）——翻滚中的 3 下由 onImpact 负责，
  // 这里只给一声结果音 rollReveal，干脆收尾。
  const onRollDone = (v: number) => {
    setValue(v);
    setRolling(false);
    let bonus = 0;
    let reasons: string[] = [];
    if (mode === "assisted") {
      const a = mockAssistBonus(prompt, PERSONA);
      bonus = a.bonus;
      reasons = a.reasons;
    }
    const result = judgeInMode({ mode, d20: v, bonus, reasons, weight });
    setJudge(result);
    gameAudio.rollReveal(result.label);
    // 判定与生成解耦：结果一到就立刻逐字流式，不等判定层二次确认。
    const full = nextFloorText(result, prompt);
    setStreaming(true);
    let i = 0;
    if (streamTimerRef.current) window.clearInterval(streamTimerRef.current);
    streamTimerRef.current = window.setInterval(() => {
      i += 2;
      setStreamText(full.slice(0, i));
      if (i >= full.length) {
        if (streamTimerRef.current) window.clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
        setStreaming(false);
        gameAudio.playSfx("story");
      }
    }, 24);
  };

  const threshold = judge ? rateToThreshold(judge.finalRate) : 0;
  const tone = !judge ? "#9aa6b5"
    : judge.key === "critical_fail" ? "#e06c5a"
    : judge.key === "critical_success" ? "#e8b84b"
    : judge.success ? "#8fce8a" : "#d98a7a";

  return (
    <main style={S.page}>
      <style>{`@keyframes blink { 50% { opacity: 0; } }`}</style>
      <div style={S.wrap}>
        <div style={S.top}>
          <a href="/" style={S.back}>← 回到工坊</a>
          <span style={S.tag}>D20 · 判定与生成解耦 · 新链路样板</span>
        </div>
        <h1 style={S.h1}>写提示词 → 投掷 → 加权附加提示词 → 输出下一楼</h1>
        <p style={S.sub}>
          投掷动画停稳，点数立刻落定并<strong>立刻流式输出下一楼</strong>，不等判定。判定结论作为
          「带权重的附加提示词」叠加——<strong>你的原提示词一个字都不改</strong>。视觉照抄 MIT 开源
          dice-box-threejs：真实二十面体 + cannon-es 物理抛掷 + 高可视化材质；音效与前 3 次真实撞击同步、只响 3 下不吵，力度/重力可调。
        </p>

        <div style={S.grid}>
          {/* 左：骰盘 + 视觉/动画控制 */}
          <div>
            <div style={S.card}>
              <h2 style={S.cardTitle}>① 投掷 · 开源真实骰盘</h2>
              <p style={S.hint}>
                物理翻滚 → 停稳；点数由骰面落定那一刻给出（骰面=判定同源）。<strong>声音只响 3 下</strong>：跟着前 3 次真实撞击逐下演算
                （越弹越轻），之后画面继续滚但不再出声，落定给一声结果音。不循环、不叠音、不吵。
              </p>
              <div style={S.stage}>
                <OpenSourceDiceBox
                  forcedValue={value || null}
                  rollToken={rollToken}
                  colorset={colorset}
                  strength={strength}
                  gravityMultiplier={gravity}
                  onRollStart={() => { setRolling(true); gameAudio.rollStart(); }}
                  onImpact={(ordinal, speed) => gameAudio.rollImpact(ordinal, speed)}
                  onRollDone={onRollDone}
                />
                <span style={S.credit}>dice-box-threejs · MIT</span>
              </div>
              <div style={S.btns}>
                <button style={S.btn(true)} onClick={roll} disabled={rolling}>
                  {rolling ? "翻滚中…" : "掷一次 d20"}
                </button>
                <button style={S.btn(false)} onClick={() => gameAudio.testSound()}>试听音效</button>
              </div>

              <label style={S.field}>抛掷力度 strength：{strength.toFixed(1)}（越大翻滚越猛）</label>
              <input style={S.slider} type="range" min="0.8" max="4" step="0.1" value={strength}
                onChange={(e) => setStrength(Number(e.target.value))} />
              <label style={S.field}>重力 gravity：{gravity}（越大落定越快）</label>
              <input style={S.slider} type="range" min="180" max="560" step="20" value={gravity}
                onChange={(e) => setGravity(Number(e.target.value))} />
              <div style={S.field}>材质（可视化高低）</div>
              <div style={S.swatches}>
                {THEMES.map((t) => (
                  <button key={t.key} title={t.label} style={S.swatch(colorset === t.key, t.bg)}
                    onClick={() => setColorset(t.key)} />
                ))}
              </div>
            </div>

            <div style={S.card}>
              <h2 style={S.cardTitle}>判定区 · 口径 / 来源 / 权重</h2>
              <div style={S.row}><span style={S.k}>判定口径</span><span style={S.v}>d20 ≤ 成功线（nat20/1 恒定大/大失败）</span></div>
              <div style={S.row}><span style={S.k}>判定模式</span><span style={S.v}>{mode === "assisted" ? "LLM 加成（上下文+角色卡）" : "真随机（骰面即结果）"}</span></div>
              <div style={S.row}><span style={S.k}>成功率</span><span style={S.v}>{judge ? `${judge.finalRate}%（基准50${judge.bonus >= 0 ? "+" : ""}${judge.bonus}）` : "—"}</span></div>
              <div style={S.row}><span style={S.k}>成功线</span><span style={S.v}>{judge ? `≤ ${threshold}` : "—"}</span></div>
              <div style={S.row}><span style={S.k}>附加权重</span><span style={S.v}>{weight}%</span></div>
              <div style={S.eq}>
                {judge ? `d20 ${judge.d20} ${judge.success ? "≤" : ">"} ${threshold}` : "— 等待掷骰 —"}
              </div>
              <div style={S.verdict(tone)}>{rolling ? "骰子翻滚中……" : judge ? judge.label : ""}</div>
              <label style={S.field}>附加层权重：{weight}%（只改叠加语气，不改写原提示词）</label>
              <input style={S.slider} type="range" min="10" max="100" step="10" value={weight}
                onChange={(e) => setWeight(Number(e.target.value))} />
              <p style={S.note}>
                真随机＝零等待、骰面即结论；LLM 加成＝先短暂分析上下文+固定角色卡背景，给出成功率加成再判。
                演示页的加成用本地可解释规则模拟（标注「演示口径」），真实链路由服务端快判产出。
              </p>
            </div>
          </div>

          {/* 右：新链路全流程 */}
          <div>
            <div style={S.card}>
              <h2 style={S.cardTitle}>② 你写提示词 / 行为触发判定</h2>
              <p style={S.hint}>这就是「之前不变」的提示词原文。判定只会另起一层附加，不动它。</p>
              <textarea style={S.input} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              <label style={S.field}>判定模式</label>
              <div style={S.btns}>
                <button style={S.mode(mode === "assisted")} onClick={() => setMode("assisted")}>② LLM 加成</button>
                <button style={S.mode(mode === "pure")} onClick={() => setMode("pure")}>① 真随机</button>
              </div>
              <div style={S.chain}>
                <span style={S.chip(true)}>你的提示词</span>
                <span style={S.arrow}>→</span>
                <span style={S.chip(rolling)}>投掷</span>
                <span style={S.arrow}>→</span>
                <span style={S.chip(!!judge)}>结果</span>
                <span style={S.arrow}>→</span>
                <span style={S.chip(!!judge)}>加权附加层</span>
                <span style={S.arrow}>→</span>
                <span style={S.chip(streaming)}>下一楼流式</span>
              </div>
            </div>

            <div style={S.card}>
              <h2 style={S.cardTitle}>③ 原提示词不变 + 加权附加提示词</h2>
              <p style={S.hint}>下面两块分开显示：原文原样保留，判定结论作为独立的一层叠加。</p>
              <div style={S.k}>原提示词（原样，一个字不改）</div>
              <div style={S.origPrompt}>{prompt || "（空）"}</div>
              <div style={{ ...S.k, marginTop: 10 }}>附加提示词层（权重 {weight}%）</div>
              <div style={S.hintBox}>
                {judge ? judge.additionalHint : "掷骰后，判定结论会作为带权重的附加提示词出现在这里。"}
              </div>
            </div>

            <div style={S.card}>
              <h2 style={S.cardTitle}>④ 输出下一楼（流式）</h2>
              <p style={S.hint}>结果一到就立刻逐字输出，不等判定层二次确认——这就是「不要卡住」。</p>
              <div style={S.stream}>
                {streamText}
                {streaming && <span style={S.cursor} />}
                {!streamText && !streaming && <span style={{ color: "#5f6a78" }}>点「掷一次 d20」，停稳后这里立刻开始输出……</span>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
