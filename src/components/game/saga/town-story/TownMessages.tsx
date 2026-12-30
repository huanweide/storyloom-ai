"use client";

/**
 * 城镇中可见的传音入口（G）
 *
 * 页面内一个小型通知入口，不新建第二套聊天、不请求接口、不标已读、不推进时间。
 * 常态只显示传音图标、文字与未读数；有紧急来信且未静音时展开一行公开称呼、
 * 时辰与 <=26 字预览。点击入口或展开消息调用 onOpen；收起只调用 onDismiss。
 * 组件只接受服务端已过滤的 Notice；正文一律按纯文本渲染。
 */
import styles from "./TownMessages.module.css";

export type Notice = {
  token: string;
  senderLabel: string;
  tone: "normal" | "urgent";
  preview?: string;
  timeLabel: string;
};

export type TownMessagesProps = {
  unread: number;
  notice?: Notice;
  quiet: boolean;
  blocked: boolean;
  onOpen: (token?: string) => void;
  onDismiss: (token: string) => void;
};

const PREVIEW_MAX = 26;

function clipPreview(raw?: string): string {
  const t = typeof raw === "string" ? raw.trim() : "";
  if (!t) return "传来一段短讯";
  return t.length > PREVIEW_MAX ? `${t.slice(0, PREVIEW_MAX - 1)}…` : t;
}

function badgeText(unread: number): string {
  const n = Number.isFinite(unread) ? Math.max(0, Math.trunc(unread)) : 0;
  return n > 99 ? "99+" : String(n);
}

export function TownMessages({
  unread,
  notice,
  quiet,
  blocked,
  onOpen,
  onDismiss,
}: TownMessagesProps) {
  const count = Number.isFinite(unread) ? Math.max(0, Math.trunc(unread)) : 0;
  const showUrgent = Boolean(notice && notice.tone === "urgent" && !quiet);

  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={styles.entry}
        disabled={blocked}
        aria-label={`传音，未读 ${badgeText(count)}`}
        onClick={() => onOpen()}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="1.5" y="3" width="13" height="10" rx="1.5" />
          <path d="M2 4l6 4.5L14 4" />
        </svg>
        <span>传音</span>
        {count > 0 ? <span className={styles.badge}>{badgeText(count)}</span> : null}
      </button>

      {showUrgent && notice ? (
        <div className={styles.urgent} role="status">
          <div className={styles.urgentText}>
            <span className={styles.meta}>{notice.senderLabel} · {notice.timeLabel}</span>
            <span>{clipPreview(notice.preview)}</span>
            {" "}
            <button
              type="button"
              className={styles.dismiss}
              disabled={blocked}
              onClick={() => onOpen(notice.token)}
            >
              查看
            </button>
          </div>
          <button
            type="button"
            className={styles.dismiss}
            onClick={() => onDismiss(notice.token)}
          >
            收起
          </button>
        </div>
      ) : null}

      {blocked ? <span className={styles.hint}>此刻无法打开传音</span> : null}
    </div>
  );
}
