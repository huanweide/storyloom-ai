"use client";

/**
 * 「队伍 / 阵营」面板（2027-01-02 用户令：「组队就应该有一个显示——队伍——阵营就是跟随的人」）。
 *
 * 不造假的组队存档，不烧一次 LLM：把案头原有的「此地人物」（在场 ∩ 人名闸门 − 玩家）
 * 与「人事」（好感账 relations）合成一视图，按亲疏把在场者分进三阵营——
 *   同行者：level >= 10，愿意与你一道的人（跟随的人）
 *   立场未明：|level| < 10，还没打过足够交道
 *   对立：level <= -10，与你过不去的人
 *
 * 2027-01-02 二轮（坊市＝城镇）：点「搭话」不再直接表态或弹「确定组队」，
 * 而是就地揭一张 ? / ! 由头卡（PartyEncounter），给一个客观开头与起手问句，
 * 玩家「就此搭话」才带这句进入往来——先聊起来，再谈发展。按钮四态齐全，按下有落点。
 */

import { useMemo, useState } from "react";
import { Figure } from "@/components/game/NameGlyph";
import { deriveHerePeople } from "@/core/cards/here-people";
import { deriveParty, type Camp, type PartyMember } from "@/core/game/party";
import { rollPartyOpeningBurst } from "@/core/game/party-encounter";
import { PartyEncounter } from "./PartyEncounter";

interface Props {
  sagaId: string;
  /** 此刻在场的人（loadScene().present） */
  presentNames?: string[];
  /** 好感账 { name: { level, reason } } */
  relations?: Record<string, { level?: number; reason?: string }>;
  /** 玩家扮演者，从队伍里排除 */
  playAsName?: string;
  /** 本章已收束或尚在准备时，交互暂不可用 */
  disabled?: boolean;
  onOpenSheet: (name: string) => void;
  /** 就此搭话：带起手问句进入往来，不直接表态组队 */
  onChat: (name: string, opener?: string) => void;
}

const GROUPS: { camp: Camp; title: string; hint: string }[] = [
  { camp: "ally", title: "同行者", hint: "与你亲近，愿同路的人" },
  { camp: "neutral", title: "立场未明", hint: "打过照面，还看不出向背" },
  { camp: "hostile", title: "对立", hint: "与你有过节，须得留神" },
];

function readout(m: PartyMember): string {
  if (m.level > 0) return `亲 ${m.level}`;
  if (m.level < 0) return `疏 ${Math.abs(m.level)}`;
  return "未定";
}

interface EncounterState {
  name: string;
  camp: Camp;
  salt: number;
}

export function PartyPanel({
  sagaId,
  presentNames,
  relations,
  playAsName,
  disabled,
  onOpenSheet,
  onChat,
}: Props) {
  // 阵营与排序都是纯派生，只随在场名单与好感账重算，不随输入/生成态抖动
  const party = useMemo(() => {
    const here = deriveHerePeople({ presentNames: presentNames || [], playAsName });
    return deriveParty({ hereNames: here, relations: relations as any });
  }, [presentNames, relations, playAsName]);

  // 当前揭开由头卡的人；salt 换由头，零 IO 零 LLM
  const [encounter, setEncounter] = useState<EncounterState | null>(null);
  // 井喷式一簇由头（2027-01-02 二轮）：每次涌 3 张、按序错峰淡入，点选哪张就聊哪张
  const openings = useMemo(
    () =>
      encounter
        ? rollPartyOpeningBurst({ name: encounter.name, camp: encounter.camp, salt: encounter.salt })
        : [],
    [encounter]
  );

  return (
    <>
      <p className="zm-side-h">
        队伍 <span>{party.total}</span>
      </p>
      {disabled && <p className="zm-party-disabled">本章已收束或尚在准备，此刻暂不可交互。</p>}
      {party.total === 0 ? (
        <p className="zm-side-empty" title="最近正文还没写到身边的人。开局写几句，这里就会亮起来。">
          此刻身边没人 · 写一段正文就有了
        </p>
      ) : (
        <div className="zm-party">
          {GROUPS.map((g) => {
            const list =
              g.camp === "ally" ? party.allies : g.camp === "neutral" ? party.neutrals : party.hostiles;
            if (list.length === 0) return null;
            return (
              <div className={`zm-party-group zm-party-${g.camp}`} key={g.camp}>
                <div className="zm-party-cat" title={g.hint}>
                  <span>{g.title}</span>
                  <em>{list.length}</em>
                </div>
                <ul className="zm-side-list zm-side-cast zm-party-list">
                  {list.slice(0, 6).map((m) => (
                    <li key={m.name} className={encounter?.name === m.name ? "is-talking" : undefined}>
                      <div className="zm-party-row">
                        <button
                          type="button"
                          className="zm-party-name"
                          disabled={disabled}
                          onClick={() => onOpenSheet(m.name)}
                          title={`打开 ${m.name} 的角色卡${m.reason ? ` · ${m.reason}` : ""}`}
                          aria-label={`打开 ${m.name} 的角色卡`}
                        >
                          <span className="zm-side-cast-ava">
                            <Figure
                              src={`/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(m.name)}`}
                              name={m.name}
                              shape="circle"
                              size={10}
                              imgClassName="h-full w-full object-cover object-top"
                            />
                          </span>
                          <span className="truncate">{m.name}</span>
                          <em className="zm-party-readout" title={m.reason || undefined}>
                            {readout(m)}
                          </em>
                        </button>
                        <button
                          type="button"
                          className="zm-side-act"
                          disabled={disabled}
                          onClick={() =>
                            setEncounter((cur) =>
                              cur?.name === m.name && cur.camp === m.camp
                                ? { ...cur, salt: cur.salt + 1 }
                                : { name: m.name, camp: m.camp, salt: 0 }
                            )
                          }
                          title={`与 ${m.name} 搭话：先看此刻遇上什么，再聊起来`}
                          aria-label={`找 ${m.name} 搭话`}
                        >
                          搭话
                        </button>
                      </div>
                      {m.reason && <p className="zm-party-why" title={m.reason}>{m.reason}</p>}
                      {encounter?.name === m.name && openings.length > 0 && (
                        <PartyEncounter
                          key={`${encounter.name}-${encounter.salt}`}
                          openings={openings}
                          disabled={disabled}
                          onBeginChat={(name, opener) => {
                            setEncounter(null);
                            onChat(name, opener);
                          }}
                          onReroll={() =>
                            setEncounter((cur) => (cur ? { ...cur, salt: cur.salt + 1 } : null))
                          }
                          onDismiss={() => setEncounter(null)}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
