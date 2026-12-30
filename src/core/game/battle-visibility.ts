import type { WorldAutoEvent } from "./world-auto-events";

// 目击者、传播队列与知情势力只供服务器判定截杀，不能下发给游历和事件面板。
export function observedEvent(event: WorldAutoEvent): WorldAutoEvent {
  return { ...event, witnesses: [], propagationQueue: [], alertedFactions: [] };
}
