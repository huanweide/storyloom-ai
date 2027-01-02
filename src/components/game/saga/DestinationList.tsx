"use client";

import { useState } from "react";
import type { KnownDestination } from "@/core/game/travel-knowledge";
import { groupDestinations, searchDestinations } from "@/core/game/destination-groups";
import type { GuardianApproach, WorldAutoEvent } from "@/core/game/world-auto-events";
import c from "./LivingScene.module.css";

type Props = {
  places: ReturnType<typeof groupDestinations>;
  events: WorldAutoEvent[];
  frozen: boolean;
  compact?: boolean;
  onGo: (name: string) => void;
  onGuard: (id: string, approach: GuardianApproach) => void;
};

const approaches = [
  ["persuade", "说服"], ["dismiss", "劝离"], ["recruit", "收编"], ["fight", "迎战"],
] as const;

function RouteRow({ row, event, frozen, onGo, onGuard }: Pick<Props,"frozen" | "onGo" | "onGuard"> & {
  row: KnownDestination; event?: WorldAutoEvent;
}) {
  const guard = event?.status === "active" && event.guardian?.state === "guarding" ? event.guardian : null;
  const note = event?.aftermath?.summary || event?.standoffNote;
  return (
    <li className={c.routeItem}>
      <button className={c.routeLink} type="button" disabled={frozen} aria-label={"前往" + row.name}
        onClick={() => onGo(row.name)}>
        <span>{row.name}</span>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M4 12h15m-6-6 6 6-6 6"/>
        </svg>
      </button>
      {note && <p className={c.routeNote}>{note}</p>}
      {event && guard && (
        <div className={c.guard} data-testid={`guardian-card-${event.id}`}>
          <div>
            {guard.portrait && <img src={guard.portrait} alt="" width={36} height={36}/>}
            <span>{guard.name}{guard.role && <small> · {guard.role}</small>}</span>
          </div>
          <div>
            {approaches.map(([action,label]) =>
              <button key={action} type="button" disabled={frozen} onClick={()=>onGuard(event.id, action)}>{label}</button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function DestinationList({ places, events, frozen, compact, onGo, onGuard }: Props) {
  const [selection, setSelection] = useState("");
  const [query, setQuery] = useState("");
  const { here, groups, count } = places;
  const searchable = count > 8;
  const filter = searchable ? query.trim() : "";
  const current = groups.find(g => g.label === selection) ?? groups[0];
  const rows = filter ? searchDestinations(groups, filter) : current?.rows ?? [];
  const showHere = !compact && here && !filter;
  return (
    <div className={c.placePicker} data-compact={compact || undefined} data-testid="destination-list">
      {!compact && (
        <header className={c.routeHeading}>
          <div>
            {showHere && <small>此地</small>}
            <h2>{showHere ? here.name : "已闻去处"}</h2>
          </div>
          {showHere && <button type="button" disabled={frozen} onClick={()=>onGo(here.name)}>进入</button>}
        </header>
      )}
      {(groups.length > 1 || searchable) && (
        <div className={c.routeTools}>
          {searchable && (
            <div className={c.routeSearch}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="10" cy="10" r="6.7"/><path d="m15 15 6 6"/>
              </svg>
              <input type="text" autoComplete="off" placeholder="搜地名" aria-label="搜地名" value={query}
                onChange={e=>setQuery(e.target.value)}
                onKeyDown={e=>{ if(e.key==="Escape" && query) {e.stopPropagation();setQuery("");} }} />
              {query && <button type="button" aria-label="清空搜索" onClick={()=>setQuery("")}>×</button>}
            </div>
          )}
          {!filter && groups.length > 1 && (
            <nav className={c.routeTabs} aria-label="去处分类">
              {groups.map(g=><button type="button" key={g.label} aria-pressed={g===current}
                onClick={()=>setSelection(g.label)}>{g.label}</button>)}
            </nav>
          )}
        </div>
      )}
      {rows.length ? (
        <ul className={c.routes} key={filter || current.label} aria-label={filter ? "搜索结果" : current.label}>
          {rows.map(row=><RouteRow key={row.name} row={row} frozen={frozen} onGo={onGo} onGuard={onGuard}
            event={row.eventId ? events.find(ev=>ev.id===row.eventId) : undefined}/>)}
        </ul>
      ) : (filter || !here) ? <p role="status" className={c.noRoutes}>{filter ? "未找到去处" : "尚无去路"}</p> : null}
    </div>
  );
}
