"use client";

/**
 * BodyTouchPanel —— 身体触摸面板（用户 2026-12-19 参考《鬼谷八荒》之类小人的身体交互）
 *
 * 做什么：
 *   · 男女各一套剪影；点身上任何部位 → 弹出该部位能做什么；
 *   · 互动：触摸 / 击打 / 摧毁（砍断）/ 玩家自定义行为（如「揉捏」）；
 *   · 摧毁必须先「禁锢」——没禁锢点了会告诉你「得先禁锢」；
 *   · 每个部位的名字与语义（别名）都能改；互动列表也能增删；
 *   · 结算走 @/core/game/body-touch 的纯函数，结果写回角色卡（body/bodyInteractions/restrained）；
 *   · 砍下的部位记成战利品（显示在回执里，并写进伤势）。
 *
 * 这一版只管"看得见、点得动、算得清"——不调 LLM，不卡顿。
 */

import { useMemo, useState } from "react";
import {
  createBodyModel,
  applyBodyInteraction,
  renamePart,
  upsertInteraction,
  removeInteraction,
  DEFAULT_INTERACTIONS,
  type BodyModel,
  type BodyInteraction,
  type BodyPartId,
} from "@/core/game/body-touch";

export interface BodyTouchSheet {
  gender?: string;
  body?: unknown;
  bodyInteractions?: unknown;
  restrained?: boolean;
  status?: { injury?: string };
}

function genderOf(g?: string): "male" | "female" {
  const t = String(g || "").trim();
  if (/女|female|^f$/i.test(t)) return "female";
  return "male";
}

function isBodyModel(x: unknown): x is BodyModel {
  return !!x && typeof x === "object" && Array.isArray((x as BodyModel).parts) && (x as BodyModel).parts.length >= 10;
}

const INK = "#2a2622";
const VERMILION = "#b0412e";
const PAPER = "#faf6ee";
const LINE = "#cdbfa8";

function Ink(props: React.SVGProps<SVGEllipseElement> & { missing?: boolean }) {
  const { missing, ...rest } = props;
  return <ellipse {...rest} fill={missing ? "#b9afa2" : "#c9b594"} stroke={missing ? "#8f8578" : "#8a7355"} strokeWidth={1.2} strokeDasharray={missing ? "4 3" : undefined} opacity={missing ? 0.45 : rest.opacity} />;
}

/**
 * 剪影：正面立像。注意左右是「角色的左右」——角色左手在画面右侧（x 大的一边），
 * 否则玩家点「左手」亮的是右手，会以为系统在乱认。
 */
function Silhouette({
  model,
  selected,
  onPick,
}: {
  model: BodyModel;
  selected: BodyPartId | null;
  onPick: (id: BodyPartId) => void;
}) {
  const sex = model.gender;
  const part = (id: BodyPartId) => model.parts.find((p) => p.id === id);
  const fill = (id: BodyPartId) => (selected === id ? "rgba(176,65,46,0.28)" : part(id)?.intact === false ? "#b9afa2" : "#c9b594");
  const common = (id: BodyPartId) => ({
    onClick: () => onPick(id),
    style: { cursor: "pointer" as const, transition: "fill .15s" },
    "aria-label": part(id)?.label || id,
    role: "button",
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onPick(id);
      }
    },
  });

  return (
    <svg viewBox="0 0 180 330" width={200} height={368} role="img" aria-label={`身体剪影（${sex === "female" ? "女" : "男"}）`} style={{ userSelect: "none", display: "block", margin: "0 auto" }}>
      {/* 左臂（角色左 = 画面右） */}
      <rect x={126} y={66} width={20} height={70} rx={10} {...common("leftArm")} fill={fill("leftArm")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 右臂（角色右 = 画面左） */}
      <rect x={34} y={66} width={20} height={70} rx={10} {...common("rightArm")} fill={fill("rightArm")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 左手 / 右手 */}
      <circle cx={136} cy={144} r={11} {...common("leftHand")} fill={fill("leftHand")} stroke="#8a7355" strokeWidth={1.2} />
      <circle cx={44} cy={144} r={11} {...common("rightHand")} fill={fill("rightHand")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 腿 */}
      <rect x={92} y={206} width={24} height={86} rx={9} {...common("leftLeg")} fill={fill("leftLeg")} stroke="#8a7355" strokeWidth={1.2} />
      <rect x={64} y={206} width={24} height={86} rx={9} {...common("rightLeg")} fill={fill("rightLeg")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 脚 */}
      <Ink cx={110} cy={298} rx={17} ry={9} {...common("leftFoot")} fill={fill("leftFoot")} />
      <Ink cx={70} cy={298} rx={17} ry={9} {...common("rightFoot")} fill={fill("rightFoot")} />
      {/* 躯干：男宽肩直腰，女窄肩收腰（各一套） */}
      {sex === "female" ? (
        <>
          <path d="M64 66 Q90 56 116 66 L108 118 Q90 126 72 118 Z" {...common("chest")} fill={fill("chest")} stroke="#8a7355" strokeWidth={1.2} />
          <path d="M74 118 L106 118 L110 152 Q90 160 70 152 Z" {...common("abdomen")} fill={fill("abdomen")} stroke="#8a7355" strokeWidth={1.2} />
          <path d="M70 152 Q90 160 110 152 L116 166 Q90 174 64 166 Z" {...common("waist")} fill={fill("waist")} stroke="#8a7355" strokeWidth={1.2} />
        </>
      ) : (
        <>
          <path d="M56 66 Q90 58 124 66 L118 116 Q90 124 62 116 Z" {...common("chest")} fill={fill("chest")} stroke="#8a7355" strokeWidth={1.2} />
          <rect x={64} y={116} width={52} height={36} rx={10} {...common("abdomen")} fill={fill("abdomen")} stroke="#8a7355" strokeWidth={1.2} />
          <rect x={68} y={150} width={44} height={18} rx={8} {...common("waist")} fill={fill("waist")} stroke="#8a7355" strokeWidth={1.2} />
        </>
      )}
      {/* 屁股（胯部后侧） */}
      <ellipse cx={90} cy={178} rx={34} ry={18} {...common("buttocks")} fill={fill("buttocks")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 私处 */}
      <ellipse cx={90} cy={198} rx={8} ry={10} {...common("genital")} fill={fill("genital")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 脖子 */}
      <rect x={80} y={50} width={20} height={16} rx={5} {...common("neck")} fill={fill("neck")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 头 */}
      <circle cx={90} cy={32} r={19} {...common("head")} fill={fill("head")} stroke="#8a7355" strokeWidth={1.2} />
      {/* 发髻/轮廓点缀 */}
      <path d="M84 10 Q90 2 96 10" fill="none" stroke="#8a7355" strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

export function BodyTouchPanel({
  name,
  sheet,
  disabled,
  onPatch,
  onAct,
}: {
  name: string;
  sheet: BodyTouchSheet;
  disabled?: boolean;
  onPatch?: (patch: Record<string, unknown>) => Promise<unknown>;
  onAct?: (text: string, type?: string) => void;
}) {
  const initialModel = useMemo<BodyModel>(
    () => (isBodyModel(sheet.body) ? sheet.body : createBodyModel(genderOf(sheet.gender))),
    // 只在首帧取初值；之后由本地状态持有并写回
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialInteractions = useMemo<BodyInteraction[]>(
    () => (Array.isArray(sheet.bodyInteractions) && (sheet.bodyInteractions as BodyInteraction[]).length > 0 ? (sheet.bodyInteractions as BodyInteraction[]) : DEFAULT_INTERACTIONS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [model, setModel] = useState<BodyModel>(initialModel);
  const [interactions, setInteractions] = useState<BodyInteraction[]>(initialInteractions);
  const [restrained, setRestrained] = useState<boolean>(!!sheet.restrained);
  const [selected, setSelected] = useState<BodyPartId | null>(null);
  const [result, setResult] = useState<{ ok: boolean; reaction: string; event?: string; reason?: string; loot?: { name: string } } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [aliasDraft, setAliasDraft] = useState("");
  const [newAction, setNewAction] = useState("");
  const [saving, setSaving] = useState(false);

  const part = selected ? model.parts.find((p) => p.id === selected) : undefined;

  const persist = async (patch: Record<string, unknown>) => {
    if (!onPatch || disabled) return;
    setSaving(true);
    try {
      await onPatch(patch);
    } catch {
      /* 保存失败不打断操作 —— 下一次操作会重试写回 */
    } finally {
      setSaving(false);
    }
  };

  const switchGender = (g: "male" | "female") => {
    if (g === model.gender) return;
    const next = createBodyModel(g);
    setModel(next);
    setSelected(null);
    setResult(null);
    void persist({ body: next });
  };

  const toggleRestrain = () => {
    const next = !restrained;
    setRestrained(next);
    void persist({ restrained: next });
  };

  const runInteraction = (it: BodyInteraction) => {
    if (!selected || !part) return;
    const r = applyBodyInteraction(model, selected, it, { restrained, npcName: name });
    setResult({ ok: r.ok, reaction: r.reaction, event: r.event, reason: r.reason, loot: r.loot });
    if (!r.ok) return;
    if (r.model !== model) {
      setModel(r.model);
      const patch: Record<string, unknown> = { body: r.model };
      if (r.loot) {
        const prevInjury = sheet.status?.injury || "";
        patch.status = { injury: prevInjury ? `${prevInjury}；失去${part.label}` : `失去${part.label}` };
      }
      void persist(patch);
    }
  };

  const applyRename = () => {
    if (!selected || !part) return;
    const label = renameDraft.trim();
    if (!label) return;
    const next = renamePart(model, selected, { label });
    setModel(next);
    setRenameDraft("");
    void persist({ body: next });
  };

  const applyAlias = () => {
    if (!selected || !part) return;
    const a = aliasDraft.trim();
    if (!a) return;
    const aliases = Array.from(new Set([...part.aliases, a]));
    const next = renamePart(model, selected, { aliases });
    setModel(next);
    setAliasDraft("");
    void persist({ body: next });
  };

  const addCustom = () => {
    const label = newAction.trim();
    if (!label) return;
    const next = upsertInteraction(interactions, { label, kind: "custom" });
    setInteractions(next);
    setNewAction("");
    void persist({ bodyInteractions: next });
  };

  const delCustom = (id: string) => {
    const next = removeInteraction(interactions, id);
    setInteractions(next);
    void persist({ bodyInteractions: next });
  };

  const box: React.CSSProperties = { background: PAPER, border: `1px solid ${LINE}`, borderRadius: 8, padding: "10px 12px" };

  return (
    <div style={{ display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap", color: INK }}>
      <div style={{ ...box, minWidth: 188 }}>
        <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 8 }}>
          {(["male", "female"] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => switchGender(g)}
              disabled={disabled}
              style={{
                padding: "3px 12px",
                borderRadius: 999,
                border: `1px solid ${g === model.gender ? VERMILION : LINE}`,
                background: g === model.gender ? "rgba(176,65,46,0.12)" : "transparent",
                color: g === model.gender ? VERMILION : INK,
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {g === "male" ? "男" : "女"}
            </button>
          ))}
        </div>
        <Silhouette model={model} selected={selected} onPick={(id) => { setSelected(id); setResult(null); }} />
        <div style={{ textAlign: "center", fontSize: 11, color: "#7a6f60", marginTop: 6 }}>
          点身上任意部位
        </div>
        <div style={{ marginTop: 8, textAlign: "center" }}>
          <button
            type="button"
            onClick={toggleRestrain}
            disabled={disabled}
            style={{
              padding: "5px 14px",
              borderRadius: 6,
              border: `1px solid ${restrained ? VERMILION : LINE}`,
              background: restrained ? VERMILION : "transparent",
              color: restrained ? "#fff" : INK,
              cursor: "pointer",
               fontSize: 12,
            }}
          >
            {restrained ? "已禁锢（点此松开）" : "禁锢住他"}
          </button>
          <div style={{ fontSize: 11, color: "#7a6f60", marginTop: 4 }}>
            {restrained ? "现在下得去手了" : "未禁锢：只能摸、打，不能砍"}
          </div>
        </div>
      </div>

      <div style={{ ...box, flex: 1, minWidth: 230 }}>
        {!part ? (
          <p style={{ margin: 0, fontSize: 13, color: "#7a6f60" }}>
            在左边小人身上点一个部位，看看{name}会有什么反应。
          </p>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              <strong style={{ fontSize: 14 }}>{part.label}</strong>
              <span style={{ fontSize: 11, color: "#8a7f70" }}>
                {part.intact ? "完好" : "已缺失"}
              </span>
              {part.aliases.map((a) => (
                <span key={a} style={{ fontSize: 11, padding: "1px 8px", borderRadius: 999, border: `1px solid ${LINE}`, color: "#6f6558" }}>
                  {a}
                </span>
              ))}
            </div>

            {part.intact && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {interactions.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => runInteraction(it)}
                    disabled={disabled}
                    title={it.requiresRestrain && !restrained ? "得先禁锢" : it.label}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 6,
                      border: `1px solid ${it.kind === "destroy" ? VERMILION : LINE}`,
                      background: it.kind === "destroy" ? "rgba(176,65,46,0.08)" : "#fff",
                      color: it.kind === "destroy" ? VERMILION : INK,
                      cursor: "pointer",
                      fontSize: 12,
                      opacity: it.requiresRestrain && !restrained ? 0.6 : 1,
                    }}
                  >
                    {it.requiresRestrain && !restrained ? "🔒 " : ""}
                    {it.label}
                    {it.kind === "custom" && (
                      <span
                        role="button"
                        tabIndex={0}
                        title="删除这条自定义互动"
                        onClick={(e) => { e.stopPropagation(); delCustom(it.id); }}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); delCustom(it.id); } }}
                        style={{ marginLeft: 6, color: "#a09280" }}
                      >
                        ×
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {result && (
              <div style={{ borderLeft: `3px solid ${result.ok ? VERMILION : "#8a7f70"}`, paddingLeft: 10, marginBottom: 10, fontSize: 13, lineHeight: 1.6 }}>
                <div>{result.reaction}</div>
                {result.reason && <div style={{ color: VERMILION, fontSize: 12 }}>（{result.reason}）</div>}
                {result.loot && <div style={{ color: "#8a5a2b", fontSize: 12 }}>获得：{result.loot.name}</div>}
                {result.ok && result.event && (
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                    <span style={{ fontSize: 12, color: "#7a6f60" }}>{result.event}</span>
                    {onAct && (
                      <button
                        type="button"
                        onClick={() => onAct(result.event || "")}
                        style={{ fontSize: 11, padding: "2px 8px", borderRadius: 999, border: `1px solid ${LINE}`, background: "#fff", cursor: "pointer" }}
                      >
                        写进正文
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div style={{ borderTop: `1px dashed ${LINE}`, paddingTop: 8, marginTop: 8 }}>
              <div style={{ fontSize: 12, color: "#7a6f60", marginBottom: 4 }}>自定义这个部位</div>
              <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                <input
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  placeholder={`改名为…（现：${part.label}）`}
                  style={{ flex: 1, padding: "4px 8px", border: `1px solid ${LINE}`, borderRadius: 5, fontSize: 12, background: "#fff" }}
                />
                <button type="button" onClick={applyRename} style={{ fontSize: 12, padding: "4px 10px", border: `1px solid ${LINE}`, borderRadius: 5, background: "#fff", cursor: "pointer" }}>
                  改名
                </button>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  value={aliasDraft}
                  onChange={(e) => setAliasDraft(e.target.value)}
                  placeholder="加一个叫法（语义），如：臀部"
                  style={{ flex: 1, padding: "4px 8px", border: `1px solid ${LINE}`, borderRadius: 5, fontSize: 12, background: "#fff" }}
                />
                <button type="button" onClick={applyAlias} style={{ fontSize: 12, padding: "4px 10px", border: `1px solid ${LINE}`, borderRadius: 5, background: "#fff", cursor: "pointer" }}>
                  加上
                </button>
              </div>
            </div>
          </>
        )}

        <div style={{ borderTop: `1px dashed ${LINE}`, paddingTop: 8, marginTop: 10 }}>
          <div style={{ fontSize: 12, color: "#7a6f60", marginBottom: 4 }}>自定义互动（比如「揉捏」「抚摸」）</div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              value={newAction}
              onChange={(e) => setNewAction(e.target.value)}
              placeholder="新增一条互动…"
              style={{ flex: 1, padding: "4px 8px", border: `1px solid ${LINE}`, borderRadius: 5, fontSize: 12, background: "#fff" }}
            />
            <button type="button" onClick={addCustom} style={{ fontSize: 12, padding: "4px 10px", border: `1px solid ${LINE}`, borderRadius: 5, background: "#fff", cursor: "pointer" }}>
              添加
            </button>
          </div>
        </div>
        {saving && <div style={{ fontSize: 11, color: "#a09280", marginTop: 6 }}>正在保存…</div>}
      </div>
    </div>
  );
}
