"use client";
import { useState } from "react";
import type { OrderView } from "./PlaybookPanel";
import type { RoomModel } from "@/core/game/sect-scene";
import css from "./SectLand.module.css";

type Props = {
  order: OrderView;
  scene: RoomModel;
  busy: boolean;
  message: string;
  close: () => void;
  act: (id: string, note?: string, extra?: Record<string, unknown>) => Promise<boolean>;
};
const crafts = { forge: ["兵器", "宝物", "器物"], tailor: ["衣甲"], library: ["功法"] };
export function businessLabel(scene: RoomModel, o: OrderView) {
  const s = o.society!;
  if (scene.kind === "gate") return s.inside ? "收帖" : "叩门";
  if (!s.inside) {
    if (scene.kind === "vault") return "潜入";
    if (scene.kind === "hall" && s.accused) return "申辩";
    return scene.actors.some((a) => s.targets.includes(a.name)) ? "擒人" : "";
  }
  if (scene.state !== "营业") return "";
  return (
    (
      {
        hall: "堂议",
        store: "开库",
        forge: "开炉",
        tailor: "裁衣",
        library: "研习",
        training: "习练",
        dock: "货单",
      } as Record<string, string>
    )[scene.kind] || ""
  );
}
export function SectBusiness({ scene, order: o, act, busy, close, message }: Props) {
  const s = o.society!;
  const [note, setNote] = useState("");
  const [where, setWhere] = useState("");
  const [team, setTeam] = useState<string[]>([]);
  const [target, setTarget] = useState("");
  const [intent, plan] = useState("");
  const [material, setMaterial] = useState("库银");
  const [qty, amount] = useState("1");
  const [brief, setBrief] = useState("");
  const [artisan, selectArtisan] = useState("");
  const [choice, pick] = useState("");
  const kind = scene.kind;
  const wishes = kind === "forge" || kind === "tailor" || kind === "library" ? crafts[kind] : [];
  const targets = scene.actors.filter((a) => s.targets.includes(a.name)).map((a) => a.name);
  const chosen = choice || wishes[0];
  const maker = scene.actors.find((a) => a.name === artisan) || scene.actors[0];
  const requests = s.petitions.filter((p) => wishes.includes(p.kind));
  const people = o.members || [];
  const gear = people.flatMap((m) => m.gear.map((g) => ({ ...g, owner: m.name })));
  const send = async (id: string, extra?: Record<string, unknown>) => {
    if (await act(id, note.trim(), extra)) {
      setNote("");
      setWhere("");
      setTeam([]);
      plan("");
    }
  };
  const input = (label: string) => (
    <input
      aria-label={label}
      placeholder={label}
      maxLength={120}
      value={note}
      onChange={(e) => setNote(e.target.value)}
    />
  );
  return (
    <section className={css.counter} aria-label={scene.room + "办事"}>
      <header>
        <strong>
          {scene.room} · {businessLabel(scene, o)}
        </strong>
        <button type="button" onClick={close}>
          收起
        </button>
      </header>
      {message && <p role="status">{message}</p>}
      <fieldset disabled={busy}>
        {kind === "gate" && (
          <>
            <div>{s.rules.join("。") || "门规未详"}</div>
            {s.inside ? (
              <button onClick={() => void send("recruit")}>招人</button>
            ) : (
              <>
                {!s.fallen && (
                  <div>
                    {input("拜帖")}
                    <button onClick={() => void send("apply")}>申请拜入</button>
                    <button onClick={() => void send("scout")}>打听</button>
                  </div>
                )}
                {s.entry && !s.fallen && (
                  <details>
                    <summary>闯山</summary>
                    <button onClick={() => plan("屠宗")}>屠宗</button>
                  </details>
                )}
              </>
            )}
          </>
        )}
        {kind === "vault" && (
          <div>
            {["窃银", "窃料", "盗宝"].map((x) => (
              <button key={x} aria-pressed={intent === x} onClick={() => plan(x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        {s.entry && targets.length > 0 && (
          <div>
            <span>擒人</span>
            <select
              aria-label="擒拿对象"
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                plan(e.target.value ? "擒人" : "");
              }}
            >
              <option value="">在场门人</option>
              {targets.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
        )}
        {intent && (
          <button
            className={css.danger}
            disabled={intent === "擒人" && !targets.includes(target)}
            onClick={() => void act(intent, intent === "擒人" ? target : "")}
          >
            确认{intent}
          </button>
        )}
        {kind === "hall" && (
          <>
            {s.accused && !s.accused.answered && (
              <div>
                {s.accused.rule}
                {input("堂前申辩")}
                <button disabled={!note.trim()} onClick={() => void send("answer")}>
                  申辩
                </button>
              </div>
            )}
            {s.inside && (
              <>
                {s.motion && (
                  <p>
                    {s.motion.subject} · {s.motion.proposal}
                  </p>
                )}
                {!!s.minutes?.length && (
                  <details>
                    <summary>议事录</summary>
                    {s.minutes.map((m) => (
                      <p key={m.round}>
                        {m.proposal} · {m.decision}
                      </p>
                    ))}
                  </details>
                )}
                {s.news.slice(-2).map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
                {s.evidence.map((e) => (
                  <div key={e.id}>
                    {e.line}
                    <button onClick={() => void act("report", e.id)}>举报</button>
                  </div>
                ))}
                {o.canRecall ? (
                  <div>
                    {o.expedition?.mission} · {o.expedition?.destination}
                    <button onClick={() => void act("recall", "撤回")}>撤回</button>
                  </div>
                ) : (
                  <details>
                    <summary>点将</summary>
                    {people.map((m) => (
                      <label key={m.name}>
                        <input
                          type="checkbox"
                          disabled={m.dead || m.injured || m.onGuard || m.location !== scene.base}
                          checked={team.includes(m.name)}
                          onChange={(e) =>
                            setTeam(e.target.checked ? [...team, m.name] : team.filter((n) => n !== m.name))
                          }
                        />
                        {m.name} · {m.rank}
                      </label>
                    ))}
                    <input
                      placeholder="目的地"
                      aria-label="出队目的地"
                      value={where}
                      onChange={(e) => setWhere(e.target.value)}
                    />
                    {input("组队目的")}
                    <button
                      disabled={!note.trim()}
                      onClick={() =>
                        void send("dispatch", {
                          destination: where.trim(),
                          members: team.length ? team : undefined,
                        })
                      }
                    >
                      出队
                    </button>
                  </details>
                )}
              </>
            )}
          </>
        )}
        {wishes.length > 0 && (
          <>
            {requests.map((p, i) => (
              <div key={i}>
                {p.mine ? "我 · " : ""}
                {p.name} · {p.result || p.stage}
                {p.maker && <small>{p.maker}承制</small>}
                {p.brief && <small>{p.brief}</small>}
                {p.price && <small>{p.price}</small>}
                {p.mine && p.stage === "待料" && <button onClick={() => void act("撤愿")}>撤愿</button>}
              </div>
            ))}
            <div>
              {wishes.map((k) => (
                <button key={k} aria-pressed={k === chosen} onClick={() => pick(k)}>
                  {k}
                </button>
              ))}
            </div>
            {!s.myPetition && <p>{s.costs.find((c) => c.kind === chosen)?.label}起</p>}
            {!s.myPetition ? (
              maker ? (
                <div>
                  <select
                    aria-label="承制人"
                    value={maker.name}
                    onChange={(e) => selectArtisan(e.target.value)}
                  >
                    {scene.actors.map((a) => (
                      <option key={a.name} value={a.name}>
                        {a.name} · {a.title}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="题名"
                    maxLength={18}
                    placeholder="题名（选填）"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <textarea
                    aria-label="委托要求"
                    placeholder={chosen === "功法" ? "想练出怎样的功法？" : "想做什么？说说样式和用途。"}
                    maxLength={320}
                    value={brief}
                    onChange={(e) => setBrief(e.target.value)}
                  />
                  <button
                    disabled={!brief.trim() || (!!note.trim() && note.trim().length < 2)}
                    onClick={async () => {
                      if (
                        await act("许愿", chosen + "：" + note.trim(), {
                          brief: brief.trim(),
                          maker: maker.name,
                        })
                      ) {
                        setNote("");
                        setBrief("");
                      }
                    }}
                  >
                    委托
                  </button>
                </div>
              ) : (
                <p>师傅尚未到场</p>
              )
            ) : (
              !requests.some((p) => p.mine && p.stage === s.myPetition) && <p>前愿 · {s.myPetition}</p>
            )}
            {kind === "forge" && gear.length > 0 && (
              <details>
                <summary>制式器物</summary>
                {gear.map((g) => (
                  <div key={g.owner + g.slot}>
                    {g.owner} · {g.itemName}
                    {!g.ready && (
                      <button
                        onClick={() =>
                          void act("craft", "", {
                            slot: g.slot,
                            member: g.owner,
                            requestId: crypto.randomUUID(),
                          })
                        }
                      >
                        造领
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
            {kind === "library" && s.manuals?.map((m) => <p key={m}>{m}</p>)}
          </>
        )}
        {kind === "store" && (
          <>
            <p>库银 {o.treasury?.silver} 两</p>
            <p>
              {Object.entries(o.treasury?.materials || {})
                .filter(([, v]) => v > 0)
                .map(([k, v]) => k + " × " + v)
                .join("　") || "暂无余料"}
            </p>
            <div>
              <select aria-label="交料" value={material} onChange={(e) => setMaterial(e.target.value)}>
                {["库银", "灵砂", "精铁", "炭", "木料", "净布", "稻米", "铜料", "玄铁"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={9999}
                aria-label="交存数量"
                value={qty}
                onChange={(e) => amount(e.target.value)}
              />
              <button
                disabled={!Number.isInteger(+qty) || +qty <= 0 || +qty > 9999}
                onClick={() =>
                  void act("deposit", "", {
                    requestId: crypto.randomUUID(),
                    ...(material === "库银" ? { silver: +qty } : { materials: { [material]: +qty } }),
                  })
                }
              >
                入库
              </button>
            </div>
            {s.manages && !!s.quote && (
              <div>
                缺料折银 {s.quote} 两<button onClick={() => void act("采买")}>采买</button>
              </div>
            )}
            {s.vault && <p>封存 · {s.vault}</p>}
            {gear
              .filter((g) => g.voucherId)
              .map((g) => (
                <div key={g.voucherId}>
                  {g.owner} · {g.itemName}
                  <button onClick={() => void act("revoke", "", { voucherId: g.voucherId, reason: "挂失" })}>
                    挂失
                  </button>
                </div>
              ))}
            <details>
              <summary>账册</summary>
              {o.ledger?.map((l) => (
                <p key={l.id}>
                  {l.note}　{l.silverDelta > 0 ? "+" : ""}
                  {l.silverDelta}
                </p>
              ))}
            </details>
          </>
        )}
        {kind === "training" && (
          <>
            {s.arts && <p>{s.arts}</p>}
            {s.manuals?.map((m) => (
              <div key={m}>
                {m}
                <button onClick={() => void act("study", m)}>习练</button>
              </div>
            ))}
            {!s.arts && !s.manuals?.length && <p>教习尚在试招。</p>}
          </>
        )}
        {kind === "dock" && <p>本航次 · {s.trade || "未详"}</p>}
      </fieldset>
    </section>
  );
}
