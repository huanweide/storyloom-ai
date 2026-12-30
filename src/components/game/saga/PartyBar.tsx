"use client";
/**
 * PartyBar —— 一屏队伍总览（不用再翻「日常与同行」折叠）
 *
 * 复用 cityPanel 派生的 rows / partyMembers / partyBuffs：
 *   当前队友、身上增益、在场可邀之人、一键邀入队/离队，全部原地办。
 * 动作仍走既有 visitAction 的 recruit / depart（companionAct），不另起后端。
 */
import { Figure } from "@/components/game/NameGlyph";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import type { publicVisit } from "@/core/game/night-story-server";
import "./PartyBar.css";

type View = ReturnType<typeof publicVisit>;
type Props = {
  x: View;
  party: string[];
  buffs?: Array<{ id: string; label: string; uses: number }>;
  busy: boolean;
  act: (op: string, payload?: Record<string, unknown>) => void;
};

export function PartyBar({ x, party, buffs = [], busy, act }: Props) {
  if (!x.city || x.v.night.scene || x.entry.infiltrated || x.entry.outside) return null;
  const rows = x.city.rows as Array<Record<string, any>>;
  const home = x.v.venue === "courtyard";
  const canRecruitHere = !home && !["dungeon", "manor"].includes(x.v.venue);
  const members = rows.filter((r) => party.includes(r.name));
  const eligible = rows.filter(
    (r) =>
      r.eligible &&
      !r.joined &&
      !r.temporary &&
      !r.sleeping &&
      canRecruitHere &&
      (r.trust ?? 0) >= 2,
  );
  if (!members.length && !eligible.length && !buffs.length) return null;
  return (
    <fieldset className="pb-bar" disabled={busy} data-party-bar="1">
      <legend>
        同行队伍 <small>{party.length}/4 人</small>
      </legend>
      {members.length > 0 ? (
        <div className="pb-list">
          {members.map((m) => (
            <div className="pb-member" key={m.name}>
              <button
                type="button"
                className="pb-face"
                onClick={() => requestCharacterCard(m.name)}
                title={"查看" + m.name + "角色卡"}
              >
                <Figure name={m.name} src={m.portrait || null} size={34} shape="circle" imgClassName="object-cover object-top" />
              </button>
              <span className="pb-who">
                <b>{m.name}</b>
                <small>{m.temporary ? "临时同行" : "与你同行"}</small>
              </span>
              {!m.temporary && !home && (
                <button type="button" className="pb-act" data-party="depart" onClick={() => act("depart", { target: m.name })}>
                  离队
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="pb-empty">孤身一人。交情到 2 的人，可邀入队同行。</p>
      )}
      {buffs.length > 0 && (
        <div className="pb-buffs">
          {buffs.map((b) => (
            <span key={b.id} title={"余 " + b.uses + " 次"}>{b.label}</span>
          ))}
        </div>
      )}
      {eligible.length > 0 && party.length < 4 && (
        <>
          <div className="pb-sub">可邀入队</div>
          <div className="pb-list">
            {eligible.slice(0, 4).map((r) => (
              <div className="pb-member" key={r.name}>
                <button type="button" className="pb-face" onClick={() => requestCharacterCard(r.name)}>
                  <Figure name={r.name} src={r.portrait || null} size={34} shape="circle" imgClassName="object-cover object-top" />
                </button>
                <span className="pb-who">
                  <b>{r.name}</b>
                  <small>交情 {r.trust}</small>
                </span>
                <button type="button" className="pb-act pb-key" data-party="recruit" onClick={() => act("recruit", { target: r.name })}>
                  邀入队
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </fieldset>
  );
}
