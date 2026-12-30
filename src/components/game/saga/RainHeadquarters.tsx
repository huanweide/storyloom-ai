"use client";
import { useState, useRef, useEffect, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { TowerView } from "@/core/game/rain-tower";
import "./RainHeadquarters.css";

type Upper = NonNullable<TowerView["upper"]>;
type HQ = NonNullable<Upper["hq"]>;
type Run = (op: string, id?: string, text?: string) => Promise<void>;
const rooms = ["悬赏壁", "情报阁", "落雨轩", "暗雨室", "楼主内室"];
const buildings = ["暗牢", "机关坊", "藏经阁", "暗拍阁", "暗桩堂", "药庐", "密室"];
const factions = ["对家楼", "地方帮派", "宗门分舵", "官府暗线", "青楼分楼"];
const routes = ["盟约", "联姻", "经济控制", "收编", "政变", "暗杀", "继承", "共同外敌"];
// 同一座楼共用侧栏，出内室时随组件卸载。
export function CourtRail({
  anchor,
  h,
  page,
  selected,
  choose,
  locked,
}: {
  anchor: RefObject<HTMLDivElement | null>;
  h: HQ;
  page: number;
  selected?: string;
  choose: (name: string) => void;
  locked: boolean;
}) {
  const [rail, mount] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const stage = anchor.current?.closest(".fv");
    mount(stage?.querySelector<HTMLElement>(".rv-cast:has(.rt-guard)") ?? null);
  }, [anchor, page]);
  if (!rail || (page === 4 ? !h.members.length : !h.captives.length)) return null;
  return createPortal(
    <section className="rh-rail" aria-label={page === 4 ? "席间" : "在押"}>
      {page === 4
        ? h.members.map((p) => (
            <button
              type="button"
              key={p.name}
              disabled={locked}
              aria-pressed={selected === p.name}
              onClick={() => {
                choose(p.name);
                anchor.current?.scrollTo({ top: 0 });
              }}
            >
              {p.image && <img src={p.image} alt="" />}
              <span>
                {p.label}
                <small>
                  {p.role}
                  {p.support ? " · 署名" : ""}
                  {p.lever ? " · 把柄" : ""}
                </small>
              </span>
            </button>
          ))
        : h.captives.map((p) => (
            <p key={p.name}>
              {p.name}
              <small>
                {p.mood} · {p.source}
              </small>
            </p>
          ))}
    </section>,
    rail,
  );
}
type Pick = (words: string, subject?: string) => void;
function Words({ rows, pick }: { rows: string[]; pick: Pick }) {
  return (
    <div className="rh-words">
      {rows.map((x) => (
        <button key={x} type="button" onClick={() => pick(x)}>
          {x}
        </button>
      ))}
    </div>
  );
}
function Prepare({ h, pick }: { h: HQ; pick: Pick }) {
  return (
    <>
      {h.tasks.map((task) => (
        <details key={task.id}>
          <summary>
            {task.title} · {task.missing.length ? "缺" + task.missing.join("、") : "条件已备"}
          </summary>
          <p>{task.condition}</p>
          {!!task.ready.length && <small>{task.ready.join(" · ")}</small>}
          <Words
            pick={(x) => pick(x, task.id)}
            rows={[
              "扮作客人",
              "扮作乐师",
              "扮作杂役",
              "扮作姑娘",
              "扮作货郎",
              "安排内应",
              "路线 西廊",
              "不在场证明",
              "请林照雪护送",
              "请裴砚验印",
            ]}
          />
          <Words
            pick={(x) => pick(x, task.id)}
            rows={h.training.equipment.map((i) => "备下" + i.name).filter((x, i, a) => a.indexOf(x) === i)}
          />
        </details>
      ))}
      <details>
        <summary>百工 · 领料</summary>
        <Words
          pick={pick}
          rows={[
            "购料 药草",
            "购料 沉香",
            "购料 布料",
            "购料 精铁",
            "购料 食材",
            "制清心丹",
            "制冰心丹",
            "制伤药",
            "制迷香",
            "制毒囊",
            "裁衣「青衣面具」",
            "裁制「薄纱外袍」",
            "裁制「束缚带」",
            "烹饪「荷叶饭」",
            "锻造「暗器」",
            "打造机关",
          ]}
        />
        {h.training.equipment.map((x, i) => (
          <p key={i}>
            {x.name} × {x.quantity}　<small>{x.detail}</small>
          </p>
        ))}
      </details>
      <details>
        <summary>闭关 · 教习</summary>
        <Words
          pick={pick}
          rows={[
            "我坐在雨里不躲",
            "闭眼回想她刚才那一步",
            "向林照雪请教断水刀",
            "向温芷请教医理",
            ...h.members.filter(m=>m.role==="楼主" && m.skill).map(m=>"请"+m.name+"喂招"+m.skill),
            "旁观林照雪偷学「断水刀」",
            "借阅九阳真经",
            ...h.training.books.map((x) => "逆练《" + x + "》"),
            "我倒着练",
            "跳入寒潭调息",
            "请温芷求医",
            "服药调息",
            ...(h.host?["请"+h.host+"压制焚身"]:[]),
            "狂笑不止",
          ]}
        />
        {h.training.arts.map((art) => (
          <p key={art}>{art}</p>
        ))}
      </details>
      <details>
        <summary>花牌 · 身段</summary>
        <Words
          pick={pick}
          rows={[
            "向林照雪请教步法",
            "向林照雪请教足技",
            ...(h.host?["腰劲","眼神","勾引"].map(k=>"向"+h.host+"请教"+k):[]),
            "向温芷请教侍奉",
            "色诱燕拾",
            "双修 温芷",
          ]}
        />
      </details>
      {h.training.madness && <p>{h.training.madness}</p>}
      {h.training.risk && (
        <Words
          pick={pick}
          rows={[
            "确认逆练" + h.training.risk,
            "确认逆练" + h.training.risk + " 在寒潭",
            ...h.training.equipment
              .filter((i) => /清心丹|冰心丹/.test(i.name))
              .map((i) => "确认逆练" + h.training.risk + " 在寒潭 服" + i.name),
          ]}
        />
      )}
    </>
  );
}
function Agents({ h, pick }: { h: HQ; pick: Pick }) {
  const [name, choose] = useState("");
  const target = h.targets.includes(name) ? name : h.targets[0];
  return (
    <>
      {h.spies.map((t) => (
        <p key={t.target}>
          {t.target} · {t.area} · {t.when} 回信
        </p>
      ))}
      {h.cells.map((p) => (
        <small key={p.agent + p.area}>
          {p.area} · {p.agent} · {p.state}　
        </small>
      ))}
      <details>
        <summary>燕拾 · 暗桩</summary>
        {target && (
          <select aria-label="探信对象" value={target} onChange={(e) => choose(e.target.value)}>
            {h.targets.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        {target && (
          <Words
            pick={pick}
            rows={["派燕拾探信 " + target, "探信 " + target + " 用人情", "监听 " + target, "递暗号 " + target]}
          />
        )}
        {h.buildings.includes("暗拍阁") && <Words pick={pick} rows={["查暗标"]} />}
        <Words pick={pick} rows={["布桩 青楼", "布桩 集市", "布桩 对家", "布桩 官府"]} />
      </details>
      {h.leverage.map((x) => (
        <small key={x.id}>把柄 · {x.title}　</small>
      ))}
    </>
  );
}
function Prison({ h, pick }: { h: HQ; pick: Pick }) {
  return (
    <>
      {h.captives.map((p) => (
        <details key={p.name}>
          <summary>
            {p.name} · {p.mood}
          </summary>
          <p>{[p.source, p.wound, p.clothing, p.temperament].filter(Boolean).join(" · ")}</p>
          {p.testimony && <p>{p.testimony}</p>}
          <Words
            pick={(x) => pick(x, p.name)}
            rows={[
              "审问 许诺",
              "审问 请温芷验伤",
              "说服",
              "审问 恐吓",
              "审问 挑衅",
              "给药",
              "用刑",
              "奖励",
              "调教 足技",
              "调教 露出",
              "调教 羞耻",
              "调教 束缚",
              "转为眼线",
              "转为刺客",
              "转为人质",
              "转为证人",
              "转为抄卷",
              "转为制药",
              "转为制毒",
              "招安 自己人",
              "释放",
            ]}
          />
        </details>
      ))}
      <details>
        <summary>副帖 · 善后</summary>
        <Words
          pick={pick}
          rows={["谈判", "买通衙役", "毁证", "假证", "嫁祸对家", "反杀", ...(h.host?["请"+h.host+"出面"]:[]), "平息风声", "赖账跑路"]}
        />
      </details>
    </>
  );
}
function Council({ h, pick, selected }: { h: HQ; pick: Pick; selected: string }) {
  const [building, setBuilding] = useState(buildings[0]);
  const [group, setGroup] = useState(factions[0]);
  const [via, method] = useState(routes[0]);
  const m = h.meeting;
  const member = h.members.find((p) => p.name === selected) || h.members[0];
  const active = !!m && ["待议", "半决", "搁置"].includes(m.status);
  if (!member) return <Words rows={["平息风声", "请授雨纹印"]} pick={pick} />;
  return (
    <>
      <details>
        <summary>
          职能 · {member.role}
          {member.support ? " · 已署名" : ""}
        </summary>
        <p>{member.wanted}</p>
        {member.role === "楼主" && (
          <Words pick={pick} rows={[...(member.skill?["请"+member.name+"喂招"+member.skill]:[]), "请"+member.name+"压制焚身", "私话 "+member.name]} />
        )}
        {member.label === "温芷" && (
          <Words pick={pick} rows={["请温芷求医", "向温芷请教医理", "向温芷请教毒理"]} />
        )}
        {member.label === "燕拾" && <Agents h={h} pick={pick} />}
        {member.label === "林照雪" && <Words pick={pick} rows={["向林照雪请教断水刀", "向林照雪请教拆招"]} />}
        {["林照雪", "裴砚"].includes(member.label) &&
          h.tasks.map((t) => (
            <button
              key={t.id}
              onClick={() => pick(member.label === "林照雪" ? "请林照雪护送" : "请裴砚验印", t.id)}
            >
              {t.title} · {member.label === "林照雪" ? "护送" : "验印"}
            </button>
          ))}
        <Words
          rows={[
            "私话 " + member.label,
            "私话 " + member.label + " 缔约",
            "双修 " + member.label,
            "挑衅 " + member.label,
            "恐吓 " + member.label,
            "施压 覆面守卫",
          ]}
          pick={pick}
        />
        {member.bond && <p>{member.bond}</p>}
      </details>
      <details open={active}>
        <summary>议事{m ? " · " + m.status : ""}</summary>
        {m && (
          <>
            <p className="rh-topic">{m.topic}</p>
            {m.voices.map((v) => (
              <p key={v.name}>
                <b>{v.name}</b>　{v.line}
              </p>
            ))}
          </>
        )}
        {active ? (
          <>
            <Words
              pick={pick}
              rows={["拉拢 " + member.label, "私下问 " + member.label, "拍板 依议执行", "查账", "搁置", "掀桌"]}
            />
            {h.leverage.map((e) => (
              <button key={e.id} onClick={() => pick("揭短 " + member.label, e.id)}>
                揭短 · {e.title}
              </button>
            ))}
          </>
        ) : (
          <Words pick={pick} rows={["议事 分账", ...Array.from(new Set(h.hints)).map((x) => "议事 " + x)]} />
        )}
      </details>
      <details>
        <summary>授印 · {h.seal}</summary>
        <Words pick={pick} rows={["请授黑骨印", "请授楼主印"]} />
        {h.terms.map((x) => (
          <p key={x}>{x}</p>
        ))}
      </details>
      <details>
        <summary>扩建 · 招揽</summary>
        {!!h.buildings.length && <p>已开　{h.buildings.join(" · ")}</p>}
        {h.mandate && (
          <p>
            {h.mandate} <button onClick={() => pick("议事 撤案")}>撤案</button>
          </p>
        )}
        {h.project && (
          <p>
            {h.project.site} · {h.project.stalled ? "停工" : "施工中"}
          </p>
        )}
        <select aria-label="拟建" value={building} onChange={(e) => setBuilding(e.target.value)}>
          {buildings.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <Words
          pick={pick}
          rows={[
            "议事 扩建" + building,
            "开工 " + building,
            ...(h.project?.stalled ? ["复工 " + h.project.site] : []),
          ]}
        />
        <div className="rh-pair">
          <select aria-label="对家" value={group} onChange={(e) => setGroup(e.target.value)}>
            {factions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select aria-label="接洽方式" value={via} onChange={(e) => method(e.target.value)}>
            {routes.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <Words pick={pick} rows={["议事 与" + group + " " + via, "接洽 " + group + " " + via]} />
        {h.pending && (
          <Words
            pick={pick}
            rows={[
              "安置 " + h.pending.name + " 分权",
              "安置 " + h.pending.name + " 留任",
              "安置 " + h.pending.name + " 清退",
            ]}
          />
        )}
        {h.holdings.map((x) => (
          <p key={x.name}>
            {x.name} · {x.via} · {x.settlement}
          </p>
        ))}
      </details>
    </>
  );
}
export function RainHeadquarters({ h, run, page, selected }: { h: HQ; run: Run; page: number; selected: string }) {
  const [line, write] = useState("");
  const [subject, select] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const pick: Pick = (words, id = "") => {
    write(words);
    select(id);
    input.current?.focus();
    input.current?.scrollIntoView({ block: "nearest" });
  };
  const target = h.tasks.find((t) => t.id === subject)?.title || h.captives.find((p) => p.name === subject)?.name;
  return (
    <section className="rh" aria-label={rooms[page] + "当值"}>
      <header>
        <strong>{h.seal}</strong>
        <button type="button" onClick={() => pick("歇一更")}>
          候更
        </button>
        {h.credit > 0 && <small>额度 {h.credit}</small>}
      </header>
      {h.notice && <p>{h.notice}</p>}
      {page === 0 &&
        h.tasks.map((t) => (
          <details key={t.id}>
            <summary>
              {t.title} · {t.missing.length ? "缺" + t.missing.join("、") : "条件已备"}
            </summary>
            <p>{t.condition}</p>
            <Words
              pick={(x) => pick(x, t.id)}
              rows={[
                "请裴砚验印",
                "折赏 额度",
                "折赏 人情",
                "折赏 把柄",
                "折赏 情报",
                ...(h.seal === "无印" ? ["折赏 印信"] : []),
              ]}
            />
          </details>
        ))}
      {page === 1 && <Agents h={h} pick={pick} />}
      {page === 2 && <Prepare h={h} pick={pick} />}
      {page === 3 && <Prison h={h} pick={pick} />}
      {page === 4 && <Council h={h} pick={pick} selected={selected} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (line.trim()) {
            void run("declare", subject, line);
            write("");
            select("");
          }
        }}
      >
        {target && <small>{target}</small>}
        <input
          ref={input}
          aria-label={rooms[page] + "声明"}
          placeholder="我打算……"
          maxLength={240}
          value={line}
          onChange={(e) => write(e.target.value)}
        />
        <button className="rt-main" disabled={!line.trim()}>
          行事
        </button>
      </form>
    </section>
  );
}
export function FloorPlan({ id, run }: { id: string; run: Run }) {
  const [words, set] = useState("");
  return (
    <details>
      <summary>设局</summary>
      <Words rows={["设局", "恐吓", "挑衅", "下药", "借刀", "色诱", "押送"]} pick={set} />
      <form
        className="rh-action"
        onSubmit={(e) => {
          e.preventDefault();
          if (words.trim()) void run("ambush", id, words);
        }}
      >
        <input aria-label="下层行动" maxLength={160} value={words} onChange={(e) => set(e.target.value)} />
        <button disabled={!words.trim()}>行动</button>
      </form>
    </details>
  );
}
