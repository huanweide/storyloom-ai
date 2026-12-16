"use client";

/**
 * 跑团骰盘（2026-12-16）
 *
 * 用途：玩家在推进剧情之外，随时掷一个骰式决定小事（2d6 定手气、2d20kh1 定高下）。
 * 与主 d100 判定**完全无关**：主判定走服务端快通道、写进战报；这里是本地玩具，零网络。
 *
 * 来源：@dice-roller/rpg-dice-roller v5.5.1（MIT，GreenImp Media Limited）。
 * 只抄它的表达式解析与逐骰明细结构；界面按本项目宣纸朱墨重做。
 * 许可原文见 node_modules/@dice-roller/rpg-dice-roller/licence.txt。
 */

import { useCallback, useState } from "react";
import { DiceRoll } from "@dice-roller/rpg-dice-roller";

const QUICK = ["1d100", "2d6", "2d20kh1+3", "1d20", "3d6"];

interface DiceFace {
  value: number;
  dropped: boolean;
}

export default function FreeDiceTray({ onClose }: { onClose: () => void }) {
  const [expr, setExpr] = useState("1d100");
  const [output, setOutput] = useState("");
  const [faces, setFaces] = useState<DiceFace[]>([]);
  const [error, setError] = useState("");
  const [rolling, setRolling] = useState(false);

  const roll = useCallback((text: string) => {
    const expression = (text || "").trim();
    if (!expression || rolling) return;
    setRolling(true);
    setError("");
    // 400ms 只给骰面翻滚的仪式感；这是本地玩具，绝不能像主判定那样让人等模型
    window.setTimeout(() => {
      try {
        const result = new DiceRoll(expression);
        const text = String(result.output || "");
        // 以库的 output 文本为准：`2d20kh1+3: [14, 3d]+3 = 17`。
        // 不追 rolls 的内部结构——它在 Node 与浏览器打包下不一致，追结构只会静默拿到空数组。
        // output 是库对外承诺的显示格式，跨环境稳定；`d` 后缀＝被弃掉的骰。
        const bracket = text.match(/\[([^\]]+)\]/);
        let next: DiceFace[] = bracket
          ? bracket[1]
              .split(",")
              .map((token) => {
                const raw = token.trim();
                const dropped = /[a-z]$/i.test(raw);
                const value = Number(raw.replace(/[a-z]$/i, ""));
                return Number.isFinite(value) ? { value, dropped } : null;
              })
              .filter((x): x is DiceFace => x !== null)
              .slice(0, 12)
          : [];
        // 兜底：老版本格式或解析失败时至少显示总点数，不能让面板空着
        if (next.length === 0 && Number.isFinite((result as any).total)) {
          next = [{ value: Number((result as any).total), dropped: false }];
        }
        setFaces(next);
        setOutput(String(result.output || ""));
      } catch {
        setFaces([]);
        setOutput("");
        setError("这个骰式看不懂。试试 1d100、2d6、2d20kh1+3");
      }
      setRolling(false);
    }, 400);
  }, [rolling]);

  return (
    <div className="zm-dice-tray" data-rolling={rolling ? "1" : "0"}>
      <div className="zm-dice-tray-head">
        <span>跑 团 骰 盘</span>
        <button type="button" onClick={onClose} aria-label="收起骰盘">收起</button>
      </div>
      <div className="zm-dice-quick">
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => { setExpr(q); roll(q); }}>{q}</button>
        ))}
      </div>
      <div className="zm-dice-input-row">
        <input
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") roll(expr); }}
          placeholder="骰式，例如 2d6+3"
          aria-label="骰式"
        />
        <button type="button" onClick={() => roll(expr)} disabled={rolling}>{rolling ? "掷中" : "掷"}</button>
      </div>
      {faces.length > 0 ? (
        <div className="zm-dice-out">
          <div className="zm-dice-faces">
            {faces.map((face, i) => (
              <span key={i} className={face.dropped ? "is-dropped" : ""}>{face.value}</span>
            ))}
          </div>
          <code>{output}</code>
        </div>
      ) : null}
      {error ? <p className="zm-dice-err">{error}</p> : null}
    </div>
  );
}
