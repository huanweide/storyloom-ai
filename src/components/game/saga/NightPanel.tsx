import type { publicVisit } from "@/core/game/night-story-server";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { CityPactButton } from "./CityPactButton";
type Visit = ReturnType<typeof publicVisit>;
type Props = {
  x: Visit;
  sessionId?: string;
  act: (op: string, args?: Record<string, unknown>) => void;
  busy: boolean;
};
export function nightPicture(x?: Visit) {
  if (!x) return "";
  const { v, entry: e } = x;
  const id =
    v.venue === "manor"
      ? e.outside
        ? "manor"
        : "hall"
      : v.venue === "inn" && e.outside && !e.type
        ? "street"
        : v.venue === "inn"
          ? e.type === "inn" && !e.outside
            ? "guest"
            : "inn"
          : v.venue === "homes" && v.room && !e.outside
            ? (v.room === "bridge") !== !!v.night.skin
              ? "house1"
              : "house2"
            : e.outside || v.venue === "homes"
              ? "street"
              : "";
  return id ? "/weaver/ward/night/" + id + ".webp" : "";
}
export function NightSequence({ x, act, busy, sessionId }: Props) {
  const s = x.v.night.scene;
  if (!s) return null;
  const meeting = s.seed === "cityTalk";
  const ended = meeting && !s.choices.length;
  return (
    <section className="fv-night" aria-live="polite">
      <div className="fv-path">
        {x.place}　/　{meeting ? s.guest + " · 交谈" : "见闻"} {s.step}　·　
        {x.time}
      </div>
      <h2>{s.title}</h2>
      {s.history.length > 1 && (
        <details>
          <summary>回顾前情</summary>
          {s.history.slice(0, -1).map((text, i) => (
            <p key={i}>{text}</p>
          ))}
        </details>
      )}
      <p>{s.text}</p>
      {meeting && s.proposal && <p>待双方确认 · {s.proposal}</p>}
      {s.clue && <strong>记下了 · {s.clue}</strong>}
      <fieldset disabled={busy}>
        {s.choices.map((c, i) => (
          <button
            key={i}
            data-branch={i}
            onClick={() =>
              act(meeting ? "cityNext" : "followScene", { index: i })
            }
          >
            {i + 1}　{c}
          </button>
        ))}
        {!meeting && (
          <button data-night="listen" onClick={() => act("listen")}>
            继续偷听
          </button>
        )}
        {ended && <span>时辰已变，谈话暂歇。</span>}
        {meeting && !ended && sessionId && (
          <CityPactButton
            sessionId={sessionId}
            revision={x.v.revision}
            name={s.guest}
            text={s.proposal || ""}
          />
        )}
        {meeting && (
          <button type="button" onClick={() => requestCharacterCard(s.guest)}>
            查看{s.guest}的角色卡
          </button>
        )}
        <button onClick={() => act("endScene")}>
          {meeting ? "暂别 · 留在此处" : "结束观察 · 留在此处"}
        </button>
      </fieldset>
      {!ended && (
        <form
          className="inn-improvise"
          key={s.step}
          onSubmit={(event) => {
            event.preventDefault();
            const custom = String(
              new FormData(event.currentTarget).get("intent") || "",
            ).trim();
            if (custom && !busy)
              act(meeting ? "cityImprovise" : "improvise", { custom });
          }}
        >
          <input
            name="intent"
            aria-label="自定行动"
            maxLength={280}
            required
            disabled={busy}
            placeholder="换个做法，写下你想说的话或动作…"
          />
          <button type="submit" disabled={busy}>
            自行行动
          </button>
        </form>
      )}
    </section>
  );
}
export function NightActions({ x, act, busy }: Props) {
  const { v, entry: e } = x,
    n = v.night,
    m = e.estate;
  const button = (op: string, title: string, hint?: string) => (
    <button type="button" data-night={op} onClick={() => act(op)}>
      {title}
      {hint && <small>{hint}</small>}
    </button>
  );
  return (
    <>
      {busy && <p role="status">正在留意周围的动静…</p>}
      {n.scene ? (
        button(
          "endScene",
          n.scene.seed === "cityTalk" ? "结束交谈" : "结束观察",
          "保留已经记下的见闻",
        )
      ) : (
        <>
          {button("observe", "观察", "留意动静 · 可继续偷听或退出")}
          {e.outside && e.gate && (
            <>
              {button(
                "sneak",
                "潜入",
                "掷 20 面骰 ＋ 身法 " +
                  e.skill +
                  " ＋ 气运 " +
                  e.luck +
                  "　难度 " +
                  e.dc,
              )}
              {n.kit > 0
                ? button(
                    "sneakKit",
                    "用夜行囊潜入",
                    "加 4 点 · 余 " + n.kit + " 份",
                  )
                : null}
              {e.privateDoor &&
                button("knock", "敲门拜访", "主人可能开门，也可能拒绝")}
            </>
          )}
          {e.outside && !e.gate && button("cross", "进门")}
          {v.venue === "inn" &&
            !e.outside &&
            (!v.room || v.room === "lobby") &&
            button("buyKit", "购买夜行囊", "12 灵石 · 可带五份")}
          {e.type === "inn" &&
            e.outside &&
            button("rent", "租下客房", "30 灵石 · 至次日清晨，原住客换房")}
          {e.paid && button("sleepInn", "一觉到天亮")}
          {v.venue === "homes" &&
            button("findHome", "寻访民居", "沿巷转到另一家门前")}
          {v.venue === "manor" &&
            !e.outside &&
            m.present.length > 0 &&
            button("talkHouse", "问起往事", "向宅中人打听已知的线索")}
          {!e.outside &&
            (e.infiltrated || (e.privateDoor && !e.mine && !e.paid)) &&
            button("withdraw", "退回门外")}
          {n.lastRoll && <p>{n.lastRoll}</p>}
        </>
      )}
      {v.venue === "manor" && (
        <>
          <div className="fv-sub">
            宅中名册 · {m.present.length + x.entry.lodgers.length} 人在住
          </div>
          {x.residents.map((c) => (
            <details key={c.name} className="fv-resident">
              <summary>
                <button
                  type="button"
                  title={`查看${c.name}的角色卡`}
                  aria-label={`查看${c.name}的角色卡`}
                  style={{ padding: 0, minWidth: 42, minHeight: 44 }}
                  onClick={(event) => {
                    event.preventDefault();
                    requestCharacterCard(c.name, {
                      ...c,
                      origin: "town-night",
                      profile: c.bio,
                    });
                  }}
                >
                  {c.portrait ? (
                    <img src={c.portrait} alt="" />
                  ) : (
                    c.name.slice(0, 1)
                  )}
                </button>
                {c.name}　{c.role} · {c.status}
              </summary>
              {c.portrait && (
                <button
                  type="button"
                  aria-label={`打开${c.name}的角色卡`}
                  style={{ width: "100%", marginTop: 10, padding: 0 }}
                  onClick={() =>
                    requestCharacterCard(c.name, {
                      ...c,
                      origin: "town-night",
                      profile: c.bio,
                    })
                  }
                >
                  <img
                    style={{
                      display: "block",
                      width: "100%",
                      height: "min(40vh, 400px)",
                      objectFit: "contain",
                    }}
                    src={c.portrait}
                    alt={c.name + "立绘"}
                  />
                </button>
              )}
              <p>
                {c.age && c.age + " 岁 · "}
                {c.bio}
              </p>
              <p>{c.voice}</p>
            </details>
          ))}
          <details>
            <summary>宅契 · {m.owner || "空置"}</summary>
            <p>
              {m.couples
                .map((pair) => pair.join(" 与 ") + " 结为夫妻")
                .join("。")}
            </p>
            <p>
              {m.deed
                ? "地契归 " + m.deed.owner
                : m.canBuy
                  ? "截至第 " + m.buyUntil + " 日可购入"
                  : "原住户全数身故后方可购买 · " + e.price + " 灵石"}
            </p>
            {!n.scene &&
              m.canBuy &&
              button("deedBuy", "购入宅邸 · " + e.price + " 灵石")}
            {!n.scene && e.mine && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const target = String(
                    new FormData(event.currentTarget).get("recipient") || "",
                  );
                  if (
                    target &&
                    window.confirm(
                      "将宅邸所有权转交给" + target + "？交割后你将失去地契。",
                    )
                  )
                    act("deedGift", { target });
                }}
              >
                <select name="recipient" required aria-label="受赠人">
                  <option value="">选一位受赠人</option>
                  {e.giftCandidates.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <button type="submit">赠送地契</button>
              </form>
            )}
          </details>
        </>
      )}
      {n.clues.length > 0 && (
        <details>
          <summary>见闻簿 · {n.clues.length} 条</summary>
          {[...n.clues].reverse().map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </details>
      )}
    </>
  );
}
