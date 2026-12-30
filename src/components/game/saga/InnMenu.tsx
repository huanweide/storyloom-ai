import { formatCalendarDay } from "@/core/game/world-clock";
import type { publicVisit } from "@/core/game/night-story-server";
import { roomName } from "@/core/game/inn-cast";
import { requestCharacterCard } from "@/core/game/character-card-bus";
type Visit = ReturnType<typeof publicVisit>;
type Props = {
  x: Visit;
  selected: string;
  select: (s: string) => void;
  busy: boolean;
};
export function activeGuest({ x, selected }: Pick<Props, "x" | "selected">) {
  const p = x.tavern;
  return (
    p?.cards.find((c) => c.name === selected) ||
    p?.cards.find(
      (c) => c.name === x.v.inn.focus && p.guests.includes(c.name),
    ) ||
    p?.cards.find((c) => c.offer) ||
    p?.cards.find((c) => c.room) ||
    p?.cards.find((c) => p.guests.includes(c.name)) ||
    p?.cards[0]
  );
}
function openGuestCard(a: NonNullable<ReturnType<typeof activeGuest>>) {
  requestCharacterCard(a.name, {
    name: a.name, origin: "town-night", role: a.role, age: a.age, portrait: a.portrait,
    profile: a.bio, background: a.bio, innMemory: a.memory, innRelationship: a.relation,
  });
}

export function InnTables({ x, selected, select, busy }: Props) {
  const p = x.tavern,
    c = activeGuest({ x, selected });
  if (!p || x.entry.outside || !c || x.entry.paid) return null;
  return (
    <section className="inn-tables" aria-label="在场人物">
      {p.cards.map((a) => (
        <div key={a.name} style={{ display: "flex" }}>
          <button type="button" title={`查看${a.name}的角色卡`} aria-label={`查看${a.name}的角色卡`}
            style={{ padding: 5, borderRadius: "7px 0 0 7px" }} onClick={() => openGuestCard(a)}>
            {a.portrait ? <img src={a.portrait} alt="" /> : <b>{a.name.slice(0, 1)}</b>}
          </button>
          <button type="button" data-patron={a.name} aria-pressed={a === c} disabled={busy}
            style={{ borderRadius: "0 7px 7px 0", borderLeft: 0, paddingLeft: 10 }}
            onClick={() => select(a.name)}>
            <span>
              <b>{a.name}</b>
              <small>{a.sleeping ? "已睡" : a.offer ? "向你招手" : a.role}</small>
            </span>
          </button>
        </div>
      ))}
    </section>
  );
}
export function InnMenu({
  x,
  selected,
  act,
  talk,
}: Pick<Props, "x" | "selected"> & {
  act: (op: string, data?: Record<string, unknown>) => void;
  talk: (name: string) => void;
}) {
  const p = x.tavern,
    a = activeGuest({ x, selected });
  if (!p || x.v.night.scene) return null;
  const btn = (op: string, label: string, target = a?.name) => (
    <button type="button" data-inn={op} onClick={() => act(op, { target })}>
      {label}
    </button>
  );
  if (x.entry.outside)
    return p.canVisit ? (
      <>
        {btn(
          "returnVisit",
          "应约入内 · " + x.entry.guest.name,
          x.entry.guest.name,
        )}
      </>
    ) : null;
  const canAct = a && p.guests.includes(a.name);
  return (
    <>
      {p.hall && (
        <section className="inn-bar">
          <div className="fv-sub">
            栖云酒单　·　
            {
              ["清醒", "微醺", "酒意渐浓", "脚步虚浮", "醉意深", "已停酒"][
                p.wine
              ]
            }
          </div>
          <div className="inn-grid">
            {p.wine < 5 && btn("drink", "桂花酿 · 4", "")}
            {!!p.wine && btn("sober", "醒酒汤 · 2", "")}
          </div>
          {!!p.wine && (
            <small>微醺 · 脚步略沉 · 睡到天亮可醒酒</small>
          )}
        </section>
      )}
      {p.hall &&
        p.invitations.map(({ room, name }) => (
          <button
            key={room}
            data-inn="goRoom"
            onClick={() =>
              p.night ? act("enter", { venue: "inn", room }) : act("night")
            }
          >
            {p.night ? "赴约 · " : "等到夜里 · "}
            {name} · {roomName(room)} ›
          </button>
        ))}
      {a && !x.entry.paid && (
        <section className="inn-dossier" aria-label="来客小传">
          <button
            type="button"
            className="inn-profile"
            data-inn="card"
            onClick={() => openGuestCard(a)}
          >
            {a.portrait && <img src={a.portrait} alt="" />}
            <span>
              <b>
                {a.name}　{a.role}
              </b>
              <small>
                {a.relation}　{a.age ? a.age + " 岁" : ""}　
                {a.room && roomName(a.room)}
              </small>
              <small>打开角色卡 ›</small>
            </span>
          </button>
          <p>{a.offer ? "“这边还有个位子，要不要坐一会儿？”" : a.activity}</p>
          {!!a.memory.length && (
            <details>
              <summary>与你的往来 · {a.visits} 天</summary>
              {[...a.memory].reverse().map((m, i) => (
                <p key={i}>{m}</p>
              ))}
            </details>
          )}
          <div className="inn-grid">
            {!a.sleeping && (
              <button
                type="button"
                data-inn="talk"
                onClick={() => talk(a.name)}
              >
                与{a.name}交谈
              </button>
            )}
            {canAct && (
              <>
                {a.sleeping && btn("rouse", "轻声唤醒")}
                {!p.hall &&
                  !a.sleeping &&
                  x.entry.infiltrated &&
                  btn("reveal", "主动现身")}
                {!p.hall && btn("studyRoom", "察看随身物")}
                {!a.sleeping &&
                  (a.trust < 0 ? (
                    btn("apologize", "解释与赔礼")
                  ) : (
                    <>
                      {p.hall && (
                        <>
                          {a.served !== x.clock.day && (
                            <>
                              {btn("toast", "敬酒 · 8")}
                              {btn("hostTea", "请茶 · 6")}
                              {btn("feast", "请一桌菜 · 18")}
                            </>
                          )}
                          {a.date === x.clock.day
                            ? btn("keepDate", "赴昨日之约")
                            : a.date < x.clock.day && btn("meet", "约明日再见")}
                          {(a.offer || a.date >= x.clock.day) &&
                            btn("decline", "婉拒邀约")}
                          {a.favor === 1 && btn("repay", "接受回请")}
                        </>
                      )}
                      {!!a.goal && !a.work && btn("assist", "陪办 · " + a.goal)}
                      {a.work === "help" && (
                        <>
                          {btn("inspectSeal", "亲手查验")}
                          {btn("delegateInn", "请对方代办")}
                        </>
                      )}
                      {a.work === "sample" && btn("inspectSeal", "核对样本")}
                      {["help", "sample"].includes(a.work) &&
                        btn("quitHelp", "退出约定")}
                    </>
                  ))}
              </>
            )}
          </div>
        </section>
      )}
      {p.appointments.length > 0 && (
        <details>
          <summary>留约与同行 · {p.appointments.length}</summary>
          {p.appointments.map((c) => (
            <p key={c.name}>
              {c.name}　
              {c.day >= x.clock.day ? formatCalendarDay(c.day) + " · 大堂相见 " : ""}
              {c.work === "help"
                ? "待查验"
                : c.work === "sample"
                  ? "待核对样本"
                  : ""}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
