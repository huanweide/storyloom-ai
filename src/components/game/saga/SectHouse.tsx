"use client";
import { useState, useEffect } from "react";
import { FormationStage } from "./FormationStage";
import type { FieldView } from "@/core/game/battle-formation";
import type { OrderView } from "./PlaybookPanel";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { SectStage } from "./SectStage";
import css from "./SectLand.module.css";

type Props = {
  sessionId: string;
  order: OrderView;
  send: (
    body: Record<string, unknown>,
  ) => Promise<{
    ok: boolean;
    field?: FieldView;
    sagaId?: string;
    message?: string;
    error?: string;
    decision?: { reason: string; task?: string };
    candidate?: { name: string };
    preview?: { accepted: boolean };
    facts?: { text: string }[];
    reason?: string;
  }>;
  refresh: () => Promise<void>;
  close: () => void;
};
export function SectHouse({ sessionId, order, send, refresh, close }: Props) {
  const [room, move] = useState("山门");
  const [battle, setBattle] = useState<{ field: FieldView; sagaId: string }>();
  const [opening, setOpening] = useState(!!order.society?.fighting);
  const [error, fail] = useState("");
  const s = order.society!;
  useEffect(() => {
    if (!opening) return;
    let live = true;
    void send({ action: "回战阵" })
      .then((r) => {
        if (live && r.field && r.sagaId) setBattle({ field: r.field, sagaId: r.sagaId });
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [opening, sessionId, order.name]);
  async function act(action: string, note: string | undefined, extra: Record<string, unknown>) {
    const j = await send({ ...extra, action, note });
    if (j.field && j.sagaId) setBattle({ field: j.field, sagaId: j.sagaId });
    if (action === "return" || action === "pass") close();
    await refresh();
    notifyLedgerChanged(action === "return" || action === "pass" ? "place" : "sect");
    return (
      j.message ||
      j.decision?.task ||
      j.decision?.reason ||
      j.facts?.map((x) => x.text).join("。") ||
      j.reason ||
      (j.candidate
        ? j.candidate.name + " · " + (j.preview?.accepted ? "候审" : "初审未合")
        : (
            {
              dispatch: "已出发",
              recall: "已传令",
              craft: "已造领",
              revoke: "已挂失",
              deposit: "已入库",
              planSite: "已开工",
            } as Record<string, string>
          )[action]) ||
      "已办妥"
    );
  }
  if (battle)
    return (
      <FormationStage
        initial={battle.field}
        sagaId={battle.sagaId}
        onClose={() => {
          close();
          void refresh();
          notifyLedgerChanged("world");
        }}
      />
    );
  if (opening)
    return (
      <button
        className={css.entry}
        onClick={() => {
          setOpening(false);
          close();
          void refresh();
        }}
      >
        {error || "重回战阵"}
      </button>
    );
  return (
    <SectStage
      name={order.name}
      emblem={s.emblem}
      sessionId={sessionId}
      order={order}
      rooms={[{ name: "山门" }, ...s.buildings, ...(s.entry ? [{ name: "仓廪门外" }] : [])]}
      room={room}
      move={(next) => (next ? move(next) : close())}
      busy={false}
      act={act}
      refresh={refresh}
    />
  );
}
