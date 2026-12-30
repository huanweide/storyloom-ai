"use client";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { costs, services } from "@/core/game/rain-service";
import { RainMusic } from "./RainMusic";
import { tempos, type tempoOf } from "@/core/game/rain-beat";
import { resolveActionForButton } from "@/core/game/action-model-registry";
import { ActionStage3D,type StageRole } from "./ActionStage3D";
import { canParticipatePair } from "@/core/game/participant-policy";
import { stageAvailable } from "@/core/game/duet-stage";
import css from "./RainDesk.module.css";
const Chamber = lazy(() => import("./RainChamber"));

const PRIVATE_MOVE_GROUPS: ReadonlyArray<{ id: string; title: string; ids: string[] }> = [
  { id: "tease", title: "抚慰挑逗", ids: ["titjob", "handjob", "footjob", "nipple_play", "ball_massage"] },
  { id: "oral", title: "口唇缠绵", ids: ["oral", "deepthroat", "cunnilingus", "rimming"] },
  { id: "main", title: "交合正戏", ids: ["vaginal", "cowgirl", "voluntary_sex", "anal", "intercrural", "prostate_massage", "self_masturbation"] },
  { id: "edge", title: "寸止留春", ids: ["edge_start", "edge_stroke", "edge_hold", "edge_abort"] },
];
type Row = Record<string, any>;
type Props = {
  v: Row;
  busy: boolean;
  button: (op: string, title: string, args?: Row, disabled?: boolean, cls?: string) => ReactNode;
};
const skillNames = [
  ["qin", "抚琴"],
  ["qi", "对弈"],
  ["shu", "题扇"],
  ["hua", "写照"],
];
const acts = {
  brothel_qin:"抚琴", brothel_dance:"扇舞", brothel_tea:"奉茶", brothel_games:"投壶",
};
function TablePerformance({program,roles}:{program:string;roles:StageRole[]}) {
  const [slot, choose]=useState<keyof typeof acts>(program==="琴"?"brothel_qin":program==="舞"?"brothel_dance":"brothel_tea");
  return <div className={css.stageWrap}>
    <div className={css.salonRow} aria-label="席间节目">
      {(Object.keys(acts) as (keyof typeof acts)[]).map(key=>
        <button key={key} type="button" aria-pressed={slot===key} onClick={()=>choose(key)}>{acts[key]}</button>)}
    </div>
    <ActionStage3D actionSlot={slot} roles={roles} actorNames={roles[0].name} stageHeight={390} compact/>
  </div>;
}
function TeaTable(props: Props) {
  const { v, button } = props,
    { seat: s, actor: a } = v;
  const [panel, set] = useState("席间");
  const done = (id: string) => s.tableDone?.includes(id);
  const offer = (id: string, title: string, disabled = false) =>
    button("parlor", title, { id, name: s.name }, disabled || done(id));
  const program = s.work || "席上才艺";
  const mayAsk = s.canClose && !s.refused && !s.declinedInvite && !s.incident;
  return (
    <section aria-label="普通席面" data-testid="rain-public">
      {(s.only || s.art || !s.canClose) && (
        <div className={css.artOnlyBadge} data-testid="rain-art-only-badge">
          <b>清倌 · 只卖艺不卖身</b>
          <span>{s.name} · 《{program}》</span>
        </div>
      )}
      <div className={`${css.salonRow} ${css.tabs}`}>
        {["席间", s.host ? "献艺" : "行令", "看人物", "看演出"]
          .map((x) => (
            <button key={x} disabled={props.busy} aria-pressed={panel === x} onClick={() => set(x)}>
              {x}
            </button>
          ))}
      </div>
      <RainMusic choose={s.host ? s.seen.includes("craft/qin") : done("show")} />
      {panel === "席间" &&
        (s.host ? (
          <div className={css.group}>
            <h3 className={css.groupTitle}>
              今日待客 · {s.name}
            </h3>
            <p>{s.nextWant || s.request}</p>
            <div className={css.salonRow}>
              {services.map((x) => (
                <span key={x.id}>
                  {button(
                    "attend",
                    x.label + " −" + x.cost,
                    { id: x.id, name: s.name },
                    a.stamina < x.cost || (!s.turns && x.id === "answer"),
                  )}
                </span>
              ))}
            </div>
            <div className={css.salonRow}>
              {button("boundary", s.art ? "可议私邀" : "只接清席", { name: s.name })}
              {mayAsk && !!s.turns && button("confide", "邀入内房", { name: s.name })}
            </div>
            <p className={css.hint}>{s.progress.hint}</p>
          </div>
        ) : (
          <div className={css.group}>
            <h3 className={css.groupTitle}>
              {s.name} · 《{program}》
            </h3>
            <p>
              席钱已付 {s.price} {v.currency}
            </p>
            <div className={css.salonRow}>
              {offer("show", s.program === "琴" ? "听曲 · " + program : "请赏 · " + program)}
              {mayAsk && !s.only && !s.art && button("invite","私邀",{name:s.name,choice:"direct"},false,css.primary)}
              {mayAsk && done("show") && button("confide", "邀入内房", { name: s.name }, false, css.primary)}
              {offer("tea", "煮茶相叙")}
              {offer("story", "问一段往事")}
              {offer("tip", "打赏 10 " + v.currency, v.balance < 10)}
            </div>

            {s.tipPaid > 0 && (
              <p className={css.hint}>
                另赏 {s.tipPaid} {v.currency}
              </p>
            )}
          </div>
        ))}
      {panel === "行令" && (
        <div className={css.gameGrid}>
          <div className={css.group}>
            <h3 className={css.groupTitle}>投壶 · 三矢</h3>
            <p>第 {Math.min(3, (s.pot?.length || 0) + 1)} 矢　近投易中得一筹，远投得三筹。</p>
            <div className={css.potSlots} aria-label="三矢筹数">
              {[0, 1, 2].map((i) => {
                const n = s.pot?.[i];
                return (
                  <span
                    key={i}
                    className={css.potSlot}
                    data-hit={n === undefined ? undefined : String(n > 0)}
                  >
                    {n === undefined ? "待投" : n ? n + "筹" : "未中"}
                  </span>
                );
              })}
            </div>
            <div className={css.salonRow}>
              {(s.pot?.length || 0) < 3 ? (
                <>
                  {offer("potNear", "近投")}
                  {offer("potFar", "远投")}
                </>
              ) : (
                <b className={css.spent}>三矢已尽</b>
              )}
            </div>
            {s.potReply && <p className={css.hint}>{s.potReply}</p>}
          </div>
          <div className={css.group}>
            <h3 className={css.groupTitle}>藏钩</h3>
            {s.hook ? (
              <p>{s.hook}</p>
            ) : (
              <>
                <p>对方把一枚小钩拢在掌心，猜在哪只手。</p>
                <div className={css.salonRow}>
                  {offer("hookLeft", "猜左手")}
                  {offer("hookRight", "猜右手")}
                </div>
              </>
            )}
          </div>
          <div className={css.group}>
            <h3 className={css.groupTitle}>掌中猜枚</h3>
            <p>{s.name}把棋子拢进掌心。你猜对方手里有单数还是双数？</p>
            {done("guess") ? (
              <p className={css.hint}>
                {s.lines.find((x: Row) => x.text.startsWith("猜枚"))?.reply || "这一局已经结束。"}
              </p>
            ) : (
              <div className={css.salonRow}>
                {offer("odd", "猜单")}
                {offer("even", "猜双")}
              </div>
            )}
          </div>
        </div>
      )}
      {panel === "献艺" && (
        <div className={css.group}>
          <h3 className={css.groupTitle}>献艺 · 每项 3 体力，每席一次</h3>
          <div className={css.salonRow}>
            {skillNames.map(([id, title]) => (
              <span key={id}>
                {button(
                  "perform",
                  title + " · " + (v.qinglou?.skills?.[id]?.lv || 1) + "级",
                  { id, name: s.name },
                  s.seen.includes("craft/" + id) || a.stamina < 3,
                )}
              </span>
            ))}
          </div>
        </div>
      )}
      {panel === "看演出" && <TablePerformance program={s.program} roles={s.host?[a,s]:[s,a]}/> }
      {panel === "看人物" && (
        <div className={css.stageWrap}>
          <Suspense fallback={<p>正在引座…</p>}>
            <Chamber seat={s} self={a.name} busy={props.busy} />
          </Suspense>
        </div>
      )}
      {(s.refused || s.declinedInvite) && <p className={css.hint}>茶还热，坐下说说话吧。</p>}
      {s.lines.length > 0 && (
        <p className={css.echo}>
          {s.name}　{s.lines.at(-1).reply}
        </p>
      )}
    </section>
  );
}
function PrivateTable({ v, busy, button }: Props) {
  const { seat: s, actor: a } = v;
  const stageReady=!busy && canParticipatePair(a,s,{strictAgeFormat:true}) && stageAvailable(a) && stageAvailable(s) && s.gesture!=="decline";
  const [lead, choose] = useState(s.lead === "partner" ? "partner" : "me"),
    [tab, select] = useState("相依"),
    [model, toggle] = useState(false),
    [stageView, setStageView] = useState(true),
    [tempo, pace] = useState<ReturnType<typeof tempoOf>>(s.beat?.tempo || "even"),
    [note, setNote] = useState("");
  const high = s.beat?.level === 100;
  useEffect(() => {
    if (!high) setNote("");
  }, [high]);
  const moves = v.moves as { id: string; label: string; cost: number }[];
  const wish = moves.find((m) => m.id === s.requested);
  const beatState = high ? "high" : s.beat?.ended ? "ended" : s.beat?.result === "hold" ? "hold" : "calm";
  const beatLabel = high
    ? "临界 · 等你回应"
    : s.beat?.ended
      ? "已收势"
      : s.beat?.result === "hold"
        ? "留春 · 已放缓"
        : "情动";
  return (
    <section aria-label="私席" data-testid="rain-private">
      <div className={`${css.salonRow} ${css.seatHead}`}>
        <b>
          厢房 · {s.name}　亲密 {s.closeness}
        </b>
        <span className={css.seatTools}>
          {button("stop", "停下 · 回到交谈", { name: s.name })}
          <button
            type="button"
            aria-pressed={stageView}
            disabled={busy}
            onClick={() =>
              setStageView((v) => {
                const next = !v;
                if (next) toggle(false);
                return next;
              })
            }
          >
            {stageView ? "收起视窗" : "演出视窗"}
          </button>
          <button
            type="button"
            aria-pressed={model}
            disabled={busy}
            onClick={() =>
              toggle((v) => {
                const next = !v;
                if (next) setStageView(false);
                return next;
              })
            }
          >
            {model ? "收起 3D" : "看 3D"}
          </button>
        </span>
      </div>
      <div className={css.beatBar} data-state={beatState}>
        <div className={css.beatHead}>
          <b>{beatLabel}</b>
          <span>{s.beat?.level || 0} / 100</span>
        </div>
        <progress aria-label="情动" value={s.beat?.level || 0} max={100} />
      </div>
      {/* 仅可私邀且已入帘内者才可视化双人高潮值 / 射精值 */}
      {!s.only && !s.art && (() => {
        const otherVal = Math.max(0, Math.min(100, Math.round(Number(s.beat?.level) || 0)));
        const selfVal = Math.max(0, Math.min(100, Math.round(Number(s.beat?.selfLevel ?? otherVal * 0.72) || 0)));
        const otherLabel = s.gender === "male" ? "射精值" : "高潮值";
        const selfLabel = s.mine === "male" ? "射精值" : "高潮值";
        const toneOf = (n: number) => (n >= 90 ? "peak" : n >= 70 ? "hot" : "calm");
        return (
          <div className={css.climaxDual} data-testid="rain-climax-meters">
            <div className={`${css.climaxRow} ${css[`climax_${toneOf(otherVal)}`]}`}>
              <div className={css.climaxHead}>
                <b>{s.name} · {otherLabel}</b>
                <span>
                  {otherVal} / 100
                  {s.gender === "male" && s.beat?.edge ? " · 寸止红线 70+" : ""}
                </span>
              </div>
              <div className={css.climaxTrack}>
                <i style={{ width: `${otherVal}%` }} />
                {s.gender === "male" && s.beat?.edge && <em className={css.edgeTick} style={{ left: "70%" }} title="寸止线 70" />}
              </div>
            </div>
            <div className={`${css.climaxRow} ${css[`climax_${toneOf(selfVal)}`]}`}>
              <div className={css.climaxHead}>
                <b>{a.name} · {selfLabel}</b>
                <span>{selfVal} / 100 · 余力 {a.stamina}</span>
              </div>
              <div className={css.climaxTrack}>
                <i style={{ width: `${selfVal}%` }} />
              </div>
            </div>
          </div>
        );
      })()}
      {high && (
        <div className={`${css.invite} ${css.critical}`}>
          <p>{s.name}停下来看着你。先说好这一回如何收势。</p>
          <input
            maxLength={120}
            aria-label="席间约定"
            placeholder="还想对对方说什么……"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className={css.salonRow}>
            {s.ends.map((x: Row) => (
              <span key={x.id}>
                {button("cadence", x.label, { id: x.id, name: s.name, text: note })}
              </span>
            ))}
          </div>
        </div>
      )}
      {stageView && (() => {
        const fallbackSlot = s.only || s.art || !s.agreed ? "brothel_tea" : "embrace_kiss";
        const slot = resolveActionForButton(s.last || s.gesture || "")?.slot || fallbackSlot;
        const phase = high || beatState === "ended" ? "climax" : tempo === "fast" ? "fast" : "slow";
        return (
          <div className={css.stageWrap}>
            <ActionStage3D
              actionSlot={slot}
              roles={[{...s,name:s.name},{...a,name:a.name,gender:a.gender??s.mine,attire:s.selfAttire??a.attire}]}
              soloGender={s.gender}
              move={s.last || s.gesture}
              playable={stageReady && s.agreed===true && !s.refused && !s.declinedInvite}
              phase={phase}
              actorNames={`${a.name} · ${s.name}`}
              stageHeight={460}
              duetPair={stageReady && s.canClose && !s.only && !s.art && !s.refused && !s.declinedInvite ? {
                agreed:s.agreed===true,
                first:{name:a.name,gender:a.gender ?? s.mine,age:a.age,attire:s.selfAttire ?? a.attire,minor:a.minor,isMinor:a.isMinor},
                second:{name:s.name,gender:s.gender,age:s.age,attire:s.attire,minor:s.minor,isMinor:s.isMinor},
                action:s.last || s.gesture,
              } : undefined}
              mirrorPair={stageReady && s.agreed && s.canClose && !s.art && !s.only && !s.refused && !s.declinedInvite
                ? {
                  first:{name:a.name,gender:a.gender ?? s.mine},
                  second:{name:s.name,gender:s.gender,attire:s.attire},
                } : undefined}
              showSkinPicker
            />
          </div>
        );
      })()}
      {model && (
        <div className={css.stageWrap}>
          <Suspense fallback={<p>载入中…</p>}>
            <Chamber seat={s} self={a.name} busy={busy} />
          </Suspense>
        </div>
      )}
      {!high && (
        <div className={`${css.salonRow} ${css.tabs}`}>
          {["相依", "宽衣", "合欢"].map((t) => (
            <button key={t} disabled={busy} aria-pressed={tab === t} onClick={() => select(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {!high && wish && <p className={css.hint}>对方想选 · {wish.label}</p>}
      {!high && tab === "相依" && (
        <div className={css.group}>
          <div className={css.salonRow}>
            {[
              ["touch", "轻抚"],
              ["kiss", "亲吻"],
            ].map(([id, label]) => (
              <span key={id}>
                {button(
                  "tender",
                  label + " −2",
                  { name: s.name, id },
                  a.stamina < 2 || s.declined?.includes(id),
                )}
              </span>
            ))}
          </div>
        </div>
      )}
      {!high && tab === "宽衣" && (
        <div className={css.group}>
          <div className={css.salonRow}>
            {s.coatOff ? (
              button("tender", "递回外衣", { id: "dress", name: s.name })
            ) : s.coatDeclined ? (
              <p>对方想披着外衣。</p>
            ) : !s.hasOuter ? (
              <p>当前没有可收起的外衣。</p>
            ) : (
              <>
                {button("tender", "由对方自己决定宽衣", { id: "ask", name: s.name })}
                {button("tender", "问能否帮忙解衣", { id: "help", name: s.name })}
              </>
            )}
          </div>
        </div>
      )}
      {!high && tab === "合欢" && (
        <div className={css.group}>
          <div className={`${css.salonRow} ${css.pillRow}`}>
            {[
              ["me", "我主动"],
              ["partner", "请" + s.name + "主动"],
            ].map(([id, label]) => (
              <button key={id} aria-pressed={lead === id} disabled={busy} onClick={() => choose(id)}>
                {label}
              </button>
            ))}
          </div>
          <p className={css.hint}>
            {lead === "partner" ? s.name + "主动，你接应" : "你主动，" + s.name + "接应"} · 余 {a.stamina} 体力
          </p>
          <div className={`${css.salonRow} ${css.tempoRow}`}>
            {(Object.keys(tempos) as Array<keyof typeof tempos>).map((k) => (
              <button key={k} aria-pressed={tempo === k} disabled={busy} onClick={() => pace(k)}>
                {tempos[k]}
              </button>
            ))}
          </div>
          {s.beat?.edge && <p className={css.hint}>留春令 · 七成以上可留春，收弦退出。</p>}
          <div className={css.moveGroups}>
            {PRIVATE_MOVE_GROUPS.map((grp) => {
              const items = grp.ids
                .map((id) => moves.find((m) => m.id === id))
                .filter((x): x is { id: string; label: string; cost: number } => Boolean(x));
              if (!items.length) return null;
              return (
                <div key={grp.id} className={css.moveGroup}>
                  <h4 className={css.moveGroupTitle}>{grp.title}</h4>
                  <div className={css.moveGrid}>
                    {items.map((x) => {
                      const slotDef = resolveActionForButton(x.id);
                      const isWish = s.requested === x.id;
                      return (
                        <span
                          key={x.id}
                          className={isWish ? css.wishMove : undefined}
                          title={slotDef ? `动作：${slotDef.label}` : undefined}
                        >
                          {button(
                            "move",
                            (isWish ? "★ " : "") + x.label + " −" + x.cost,
                            { id: x.id, name: s.name, lead, tempo },
                            a.stamina < x.cost || (x.id === "edge_hold" && (s.beat?.level || 0) < 70),
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {(() => {
              const groupedIds = new Set(PRIVATE_MOVE_GROUPS.flatMap((g) => g.ids));
              const rest = moves.filter((m) => !groupedIds.has(m.id));
              if (!rest.length) return null;
              return (
                <div className={css.moveGroup}>
                  <h4 className={css.moveGroupTitle}>其他招式</h4>
                  <div className={css.moveGrid}>
                    {rest.map((x) => (
                      <span key={x.id}>
                        {button(
                          "move",
                          (s.requested === x.id ? "★ " : "") + x.label + " −" + x.cost,
                          { id: x.id, name: s.name, lead, tempo },
                          a.stamina < x.cost,
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      <RainMusic />
      <p className={css.echo}>
        {s.lines.at(-1)?.text}　{s.lines.at(-1)?.reply}
      </p>
    </section>
  );
}
export function RainTableActions(props: Props) {
  const s = props.v.seat;
  if (s.inner && !s.agreed) {
    return (
      <section aria-label="内房谈心" className={css.group}>
        <h3 className={css.groupTitle}>{s.name} · 帘下私语</h3>
        <p>{s.declinedInvite ? "先说说话吧。" : "帘外还有几声雨，茶盏挪到了你手边。"}</p>
        <div className={css.salonRow}>
          {s.confided && !s.declinedInvite && (!s.host || !s.art) &&
            props.button("invite", "表明心意", { name: s.name }, s.host && props.v.actor.stamina < costs.invite)}
          {!s.host && s.confided && !s.declinedInvite && !s.listingAsked && props.button("listing", "问花牌", { name: s.name })}
          {props.button("stop", "回席", { name: s.name })}
        </div>
      </section>
    );
  }
  return s.agreed && !s.only && !s.art ? <PrivateTable {...props} /> : <TeaTable {...props} />;
}
