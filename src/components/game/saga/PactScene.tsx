"use client";

import { useId, useState } from "react";
import { ArrowRight, Backpack, ChevronDown, Eye, Map, MessagesSquare, ScrollText } from "lucide-react";
import type { PactView } from "@/core/game/pact-service";
import { resolveScene } from "@/core/game/scene-catalog";
import "./pact-scene.css";

type SceneProps = {
  view: PactView | null | undefined;
  onMap: () => void;
  onTalk: () => void;
  onItems: () => void;
  onAct: (text: string) => void;
  onDesk: () => void;
};

// 继续赶路需要同时给出处理眼前困境的方式。这里只填行动，不替玩家提交或宣布成功。
function nextMove(problem?: string) {
  if (!problem) return ["继续赶路", "我沿原路继续赶路，留意前面的动静。"];
  if (/通报|凭信|守门/.test(problem)) return ["请人通报", "我说明来意，请人通报，获准后再继续赶路。"];
  if (/落石|碎石/.test(problem)) return ["绕开落石", "我先探看路况，找一条能绕开落石的小路继续赶路。"];
  if (/求助/.test(problem)) return ["上前问询", "我停步问清对方所求，尽力相助后再继续赶路。"];
  if (/浓雾|路标/.test(problem)) return ["等雾散", "我找个安全的地方等雾散，辨清路标再继续赶路。"];
  if (/争执/.test(problem)) return ["上前交涉", "我与挡路的人交涉，请他们留出一条路，再继续赶路。"];
  return ["探路前行", "我先探路，确认前方能安全通行再继续赶路。"];
}

function localHint(job: PactView["jobs"][number] | undefined, title: string) {
  if (!job) return title;
  const { issuer, subject, kind, recipient, name } = job.terms;
  if (job.proof) return `带上「${job.proof}」，与${issuer}当面交差。`;
  if (kind === "delivery") return job.picked
    ? `找到${recipient || "收件人"}，交出「${subject}」。`
    : `先找${issuer}领取「${subject}」。`;
  if (kind === "collect") return `在此寻找「${subject}」，收进自己的行囊。`;
  if (kind === "visit") return subject === name ? "此处就是约定的去处，打开约定核验行程。" : `在此寻找${subject}，见面后再核验。`;
  return title;
}

export function PactScene({ view, onMap, onTalk, onItems, onAct, onDesk }: SceneProps) {
  const [folded, setFolded] = useState("");
  const detailId = useId();
  if (!view) return null;

  // pins 来自服务端，已按取件、履约、返程切换，且只含本人正在承接的事。
  const route = view.journey?.remainingLegs ? view.journey : null;
  const here = view.place;
  const nearby = here ? view.pins.filter(pin => pin.name === here || pin.parent === here ||
    (view.parent && (pin.name === view.parent || pin.parent === view.parent))) : [];
  const pin = nearby.find(p => p.name === here) ?? nearby[0];
  if (!route && !pin) return null;

  const job = !route && pin ? view.jobs.find(j => j.id === pin.id && j.terms.holder === view.me) : undefined;
  const atPin = !route && pin?.name === here;
  const waypoint = route?.waypoint && route.waypoint !== route.to ? route.waypoint : "";
  const location = route ? waypoint || "行路途中" : here;
  // 没有真实中途站就用古道，不能提前展示终点的图或沿用出发地。
  const art = route
    ? resolveScene(waypoint || "野外", waypoint && waypoint === here ? view.parent : "")
    : resolveScene(here, view.parent || pin?.parent);
  const problem = route?.interruption;
  const [move, draft] = nextMove(problem);
  const seal = route ? problem ? "停步" : "在途" : atPin ? "抵达" : "附近";
  const title = route ? `往${route.to} · 还剩 ${route.remainingLegs} 程` : pin?.title;
  const hint = route ? problem || `自${route.from || "原处"}出发，沿途可停步探看。`
    : atPin ? localHint(job, pin.title) : `还要去「${pin.name}」，打开地图查看去路。`;
  const observation = route
    ? "我先停在原地，观察路边的动静和前方路况。"
    : `我留在「${here}」，仔细观察四周的人、出入口和能用得上的线索。`;
  const stateKey = JSON.stringify([location, route?.to, problem, pin?.id, pin?.name]);
  const open = folded !== stateKey;
  const mapAction = !route && (!atPin || !job);
  const primary = route ? move : mapAction ? "查看地图" : job?.proof ? "回执交差" : "查看约定";

  return (
    <section className="pact-scene" aria-label="行旅现场" data-open={open}>
      <div className="pact-scene__art" style={{ backgroundImage: `url("${art.url}")` }}>
        <div className="pact-scene__head">
          <button type="button" className="pact-scene__toggle" aria-controls={detailId} aria-expanded={open}
            title={open ? "收起实景" : "展开实景"} onClick={() => setFolded(open ? stateKey : "")}>
            <span className="pact-scene__seal">{seal}</span>
            <span className="pact-scene__name" title={location}>{location}</span>
            <ChevronDown size={19} aria-hidden />
          </button>
          {!mapAction && <button type="button" className="pact-scene__map" onClick={onMap}>
            <Map size={17} aria-hidden />地图
          </button>}
        </div>
        {open && <div className="pact-scene__caption" aria-live="polite">
          <div className="pact-scene__title">
            {route && <span className="pact-scene__stops" aria-label={`全程 ${route.totalLegs} 段`}>
              {Array.from({ length: route.totalLegs }, (_, i) =>
                <i key={i} data-done={i < route.totalLegs - route.remainingLegs} />)}
            </span>}
            <span>{title}</span>
            {!route && nearby.length > 1 && <small>附近另有 {nearby.length - 1} 约</small>}
          </div>
          <p>{hint}</p>
        </div>}
      </div>
      <div id={detailId} hidden={!open} className="pact-scene__tools">
        <button type="button" onClick={() => onAct(observation)} title="将观察写入主对话，发送前可修改"><Eye aria-hidden />观察</button>
        <button type="button" onClick={onTalk}><MessagesSquare aria-hidden />交谈</button>
        <button type="button" onClick={onItems} title="打开行囊，使用或出示物品"><Backpack aria-hidden />行囊</button>
        {(route || (mapAction && job)) && <button type="button" onClick={onDesk}><ScrollText aria-hidden />约定</button>}
        <button type="button" className="pact-scene__main" title={route ? "填入主对话，发送前可修改" : undefined}
          onClick={route ? () => onAct(draft) : mapAction ? onMap : onDesk}>
          {primary}<ArrowRight aria-hidden />
        </button>
      </div>
    </section>
  );
}

