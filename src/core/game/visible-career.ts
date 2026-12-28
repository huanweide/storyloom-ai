import type { PactBook } from "./pact-ledger";
import type { ChatPromise } from "./world-promise";

export interface VisiblePromise {
  kind: "签约" | "履约" | "失约" | "约定" | "转述";
  line: string;
  round: number;
  day?: number;
}

/** 只读当前视角已知的记录，不能借合同终态或未公开的条款倒推出秘密。 */
export function visiblePromises(
  viewer: string,
  book?: PactBook,
  conversations?: ChatPromise[],
): Map<string, VisiblePromise[]> {
  const result = new Map<string, VisiblePromise[]>();
  if (!viewer) return result;
  const add = (names: string[], item: VisiblePromise) => {
    for (const name of new Set(names.filter(Boolean))) {
      const rows = result.get(name) ?? [];
      rows.push(item);
      result.set(name, rows);
    }
  };
  const linked = new Set<string>();
  for (const job of book?.jobs ?? []) {
    linked.add("promise-" + job.id);
    const parties = [job.terms.issuer, job.terms.holder];
    for (const log of job.log) {
      if (!log.knownBy.includes(viewer) || !log.line.trim()) continue;
      const entry = { day: log.day, round: log.round, line: log.line };
      if (log.action === "tell") {
        // 转述只能挂到说话人名下，不用当前合同双方的隐性关系去补全。
        add([log.actor], { ...entry, kind: "转述" });
        continue;
      }
      if (job.sealedRound == null || log.round < job.sealedRound) continue;
      if (!parties.includes(viewer) && !parties.every(n => log.knownBy.includes(n))) continue;
      const kind = log.action === "agree" || log.action === "take"
        ? (log.line.includes("签下") ? "签约" : null)
        : log.action === "breach" || log.action === "expire" ? "失约"
        : ["deliver", "pay", "perform", "pickup"].includes(log.action) ? "履约" : null;
      if (kind) add(parties, { ...entry, kind });
    }
  }
  for (const promise of conversations ?? []) {
    if (linked.has(promise.id) || !promise.knownBy.includes(viewer)) continue;
    const names = [promise.by, promise.to];
    if (!names.includes(viewer)) continue;
    const status = { open: "未到期", due: "已到期", kept: "已兑现", broken: "已失约" }[promise.status];
    add(names, {
      kind: "约定", round: promise.madeRound,
      line: `${promise.by}答应${promise.to}：${promise.what}（${status}）`,
    });
  }
  return result;
}
