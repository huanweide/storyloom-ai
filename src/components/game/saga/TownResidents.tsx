"use client";
import { ageMark } from "./role-age";
import type { Street } from "@/core/game/town-residents";
import { Figure } from "@/components/game/NameGlyph";
import styles from "./TownResidents.module.css";
type Props = {
  street: Street;
  ageOf?: (name:string)=>number|null|undefined;
  people?: { name: string; portrait: string; trust?: number; met?: boolean }[];
  busy: boolean;
  act: (op: string, data?: Record<string, unknown>) => void;
  open: (name: string, sheet?: Record<string, unknown>) => void;
  talk: (name: string, draft?: string) => void;
  enter: (venue: string, room: string) => void;
};

export function TownResidents({ street: s, ageOf, people, busy, act, open, talk, enter }: Props) {
  const goal = s.goal;
  if (s.spot < 0 && !goal) return null;
  // 过客尚未结识时只有当日候选档。查看不能消耗行动或提前把人写进名册。
  const person = (name: string, role: string, guest?: Street["guest"]) => {
    const src = people?.find((r) => r.name === name)?.portrait || guest?.portrait || "";
    const portrait = /^\/weaver\/ward\/(?:city\/(?:fe)?male-[0-5]|night\/portrait-[a-z]+)\.webp$/.test(
      src,
    )
      ? src
      : "";
    return (
      <button
        type="button"
        className={styles.name}
        aria-label={`查看${name}的角色卡`}
        style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
        onClick={() =>
          open(name, {
            name,
            role,
            origin: "town-resident",
            age: ageOf?.(name),
            portrait,
            ...(guest
              ? {
                  age: guest.age,
                  gender: guest.gender,
                  appearance: guest.appearance,
                  background: guest.background,
                }
              : {}),
          })
        }
      >
        <Figure
          name={name}
          src={portrait || null}
          size={40}
          shape="circle"
          imgClassName="h-11 w-11 rounded-full object-cover object-top"
        />
        <span>{name} · {ageMark(guest?.age??ageOf?.(name))} ›</span>
      </button>
    );
  };
  return (
    <fieldset disabled={busy} className={styles.list} data-testid="town-residents">
      <legend>街坊与同行</legend>
      <small className={styles.mood}>
        {s.charm >= 75 ? "引人注目" : "气质平和"}　{goal ? "同行中" : "可自由走动"}
      </small>
      {goal && (
        <article>
          <strong>
            {goal.tea ? "与" : "陪"}
            {goal.lead}
            {goal.tea ? "赴约" : "办事"}
          </strong>
          <p>{goal.label}</p>
          {!goal.tea && (
            <>
              <p>
                你负责{goal.duty} ·{" "}
                {goal.late
                  ? "已过期"
                  : goal.deadline
                    ? "余 " + (goal.deadline - s.now) + " 个时段"
                    : "旧约"}{" "}
                · 按期交货可得 {goal.fixed ? 6 : 12}
              </p>
              {goal.proof && (
                <p>
                  {goal.proof}
                  {goal.hurt ? " · " + goal.hurt + "受伤" : ""}
                  {goal.lost ? " · 遗失货物" : ""}
                </p>
              )}
            </>
          )}
          {goal.here && !goal.tea && !goal.proof ? (
            <>
              <button onClick={() => act("streetWork", { target: goal.lead })}>协助{goal.duty}</button>
              <button onClick={() => act("streetGuard", { target: goal.lead })}>先保人</button>
              <button onClick={() => act("streetCargo", { target: goal.lead })}>先保货</button>
              <button onClick={() => talk(goal.lead, "我来负责" + goal.duty + "，你配合我。")}>
                在正文行动
              </button>
            </>
          ) : goal.here ? (
            <button onClick={() => act("streetFinish", { target: goal.lead })}>
              {goal.tea ? "坐下喝茶" : goal.late || goal.lost ? "回报失手" : "交差分账"}
            </button>
          ) : (
            <button onClick={() => enter(goal.venue, goal.room)}>前往约定地点</button>
          )}
          <button onClick={() => act("streetQuit", { target: goal.lead })}>道别</button>
        </article>
      )}
      {s.locals.map((r) => {
        // 不认识的人不会凭空下达邀约/抢夺：一律先「交谈」，由本人开口后再解锁后续动作。
        const row = people?.find((p) => p.name === r.name);
        const known = !!(row?.met || (row?.trust ?? 0) >= 1 || s.state.done.includes(r.name));
        return (
          <article key={r.name}>
            <div className={styles.cardHead}>
              {person(r.name, r.role)} <span className={styles.role}>{r.role}</span>
            </div>
            <p className={styles.meta}>
              {r.realm} · {r.activity}
              {s.state.partners.includes(r.name) ? " · 正与同伴办事" : ""}
            </p>
            {r.cue && <strong className={styles.cue}>{r.cue}</strong>}
            <div className={styles.acts}>
              <button onClick={() => talk(r.name)}>交谈</button>
              {known && r.kind === "invite" && (
                <button onClick={() => act("streetJoin", { target: r.name })}>一起去</button>
              )}
              {known && r.kind === "date" && (
                <button onClick={() => act("streetDate", { target: r.name })}>应约</button>
              )}
              {known && r.kind === "rob" && (
                <button onClick={() => act("streetPay", { target: r.name })}>交钱脱身 · −2</button>
              )}
              {known && r.kind === "rob" && (
                <button onClick={() => talk(r.name, "我护住行囊，向" + r.name + "喝问来意。")}>
                  应对
                </button>
              )}
              {known && !!r.kind && (
                <button onClick={() => act("streetPass", { target: r.name })}>不参与</button>
              )}
              {known && r.weak ? (
                <button onClick={() => act("streetSnatch", { target: r.name })}>抢钱袋 · 有风险</button>
              ) : known ? (
                <button
                  onClick={() => talk(r.name, "我试着抢走" + r.name + "身上的财物，看对方如何反应。")}
                >
                  尝试抢夺
                </button>
              ) : null}
            </div>
          </article>
        );
      })}
      {s.guest && (
        <article>
          {person(s.guest.name, s.guest.role, s.guest)}　过客 · {s.guest.role}
          <p>{s.guest.appearance}</p>
          <button onClick={() => act("streetMeet", { target: s.guest!.name })}>上前结识</button>
        </article>
      )}
      {s.spot >= 0 && !goal && s.xp >= 2 && !s.state.done.includes("@solo") && (
        <button onClick={() => act("streetSolo")}>独立办事</button>
      )}
      {s.state.news && <p>{s.state.news}</p>}
    </fieldset>
  );
}
