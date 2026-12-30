"use client";

/**
 * 任务栏中的公开悬赏与线索（H）
 *
 * 只接受服务端已授权的公开列表；按「已知传闻 / 委托与悬赏 / 私人约定 / 已归档」
 * 切分，完成与过期进归档。传闻只有「查看线索」、悬赏只打开现有详情；
 * 所有可执行项只回调 onOpen(token)，不接单、不追踪真实目标、不模拟结账、
 * 不认识真实势力键，未解锁内容一律不展示（无锁、灰栏、数量、空组或暗示）。
 */
import styles from "./TownLeads.module.css";

export type KnownLead = {
  token: string;
  kind: "rumour" | "request" | "bounty" | "promise";
  title: string;
  detail: string;
  sourceLabel?: string;
  status: "new" | "active" | "done" | "expired";
  when: string;
  canOpen: boolean;
};

export type TownLeadsProps = {
  rows: readonly KnownLead[];
  onOpen: (token: string) => void;
};

type SectionKey = "rumour" | "commission" | "promise" | "archive";

const SECTIONS: readonly { key: SectionKey; label: string }[] = [
  { key: "rumour", label: "已知传闻" },
  { key: "commission", label: "委托与悬赏" },
  { key: "promise", label: "私人约定" },
  { key: "archive", label: "已归档" },
];

const STATUS_LABEL: Readonly<Record<KnownLead["status"], string>> = {
  new: "新", active: "进行中", done: "已完成", expired: "已过期",
};

function sectionOf(row: KnownLead): SectionKey {
  if (row.status === "done" || row.status === "expired") return "archive";
  if (row.kind === "rumour") return "rumour";
  if (row.kind === "promise") return "promise";
  return "commission";
}

function actionLabel(row: KnownLead): string {
  return row.kind === "rumour" ? "查看线索" : "查看详情";
}

/**
 * 去重并按四段稳定分组。重复 token 只保留首次出现；
 * 空组不产出，避免泄露隐藏势力/未解锁事项的存在。
 */
export function groupLeads(rows: readonly KnownLead[]): { key: SectionKey; label: string; rows: KnownLead[] }[] {
  const seen = new Set<string>();
  const buckets = new Map<SectionKey, KnownLead[]>();
  for (const r of rows || []) {
    if (!r || typeof r !== "object") continue;
    const token = typeof r.token === "string" ? r.token.trim() : "";
    if (!token || seen.has(token)) continue;
    seen.add(token);
    const key = sectionOf(r);
    const list = buckets.get(key) || [];
    list.push(r);
    buckets.set(key, list);
  }
  return SECTIONS
    .filter((s) => (buckets.get(s.key) || []).length > 0)
    .map((s) => ({ ...s, rows: buckets.get(s.key)! }));
}

export function TownLeads({ rows, onOpen }: TownLeadsProps) {
  const groups = groupLeads(rows);
  if (!groups.length) return <div className={styles.panel}><p className={styles.empty}>暂无公开线索</p></div>;

  return (
    <div className={styles.panel}>
      {groups.map((g) => (
        <fieldset key={g.key} className={styles.group}>
          <legend>{g.label}（{g.rows.length}）</legend>
          {g.rows.map((r) => (
            <article key={r.token} className={styles.item}>
              <strong>{r.title}</strong>
              <p>{r.detail}</p>
              <div className={styles.meta}>
                {r.sourceLabel ? `来源：${r.sourceLabel}` : "来源：匿名"} · {STATUS_LABEL[r.status]} · {r.when}
              </div>
              {r.canOpen ? (
                <button type="button" className={styles.open} onClick={() => onOpen(r.token)}>
                  {actionLabel(r)}
                </button>
              ) : null}
            </article>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
