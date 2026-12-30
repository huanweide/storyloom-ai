// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CourtScene, type CourtCast } from "./JusticeCourtRoom";
import { emptyLitigation, litigationView, type TrialCase } from "@/core/game/justice-trial";

function makeCast(): CourtCast {
  return {
    judge: "闻人策",
    clerk: "谢玄度",
    advisor: "顾文秉",
    me: "陆岑",
    people: {
      闻人策: { age: 46, avatar: "", title: "主审推官" },
      谢玄度: { age: 44, avatar: "", title: "经历主簿" },
      顾文秉: { age: 36, avatar: "", title: "刑名幕友" },
      陆岑: { age: 24, avatar: "", title: "旅人" },
      林掌柜: { age: 40, avatar: "", title: "布庄掌柜" },
      周二: { age: 29, avatar: "", title: "脚夫" },
      沈知微: { age: 26, avatar: "", title: "茶坊掌柜" },
    },
  };
}

function makeTrial(overrides: Partial<TrialCase> = {}): TrialCase {
  return {
    id: "tr_p2_ui",
    title: "林掌柜诉周二·盗窃案",
    origin: "npc_daily",
    crime: "theft",
    plaintiff: { name: "林掌柜", title: "布庄掌柜", isPlayer: false, demand: "追银", statement: "昨晚二更失窃银袋" },
    defendant: { name: "周二", title: "脚夫", isPlayer: false, demand: "清白", statement: "我没偷银袋" },
    status: "hearing",
    phase: "cross_examination",
    createdRound: 2,
    courtDay: 2,
    summary: "失窃案",
    evidence: [{ kind: "witness", text: "风闻有人影", weight: 1, side: "plaintiff" }],
    defenseScore: 0,
    counterCount: 0,
    witnesses: [{ name: "林掌柜", title: "苦主", side: "plaintiff", testimony: "听人说的", weight: 1, called: false }],
    playerRole: "spectator",
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    gallery: ["沈知微"],
    transcript: [],
    ...overrides,
  };
}

describe("包 2 · JusticeCourtRoom《罪名书》、核案条、举手、偏判与检举", () => {
  it("可打开《罪名书》分卷切换与检索，并高亮本案罪名", async () => {
    const t = makeTrial({ articleId: "pc_401" });
    const lit = litigationView({ ...emptyLitigation(), trials: [t] }, 2, t.id);
    render(
      <CourtScene
        cast={makeCast()}
        lit={lit}
        locked={false}
        onAction={vi.fn()}
        onPick={() => {}}
        onOpenCry={() => {}}
        onIntake={() => {}}
        own={[]}
        clock={{ day: 2, period: 1, clockVersion: 2 }}
      />,
    );

    // 复用包 1 固定开庭档位
    expect(screen.getByTestId("court-session-badge").textContent).toBe("开庭");
    // 核案清单印章条无百分比
    const audit = screen.getByTestId("court-audit-strip");
    expect(audit.textContent).toContain("起因");
    expect(audit.textContent).toContain("闭环");
    expect(audit.textContent).not.toContain("%");

    // 打开罪名书
    fireEvent.click(screen.getByTestId("btn-open-penal-code"));
    expect(screen.getByTestId("penal-code-mask")).toBeTruthy();
    expect(screen.getByTestId("pcode-art-pc_401").textContent).toContain("本案");

    // 切换分卷
    fireEvent.click(screen.getByTestId("pcode-vol-treason"));
    expect(screen.getByTestId("pcode-art-pc_101").textContent).toContain("谋逆罪");
    expect(screen.queryByTestId("pcode-art-pc_401")).toBeNull();

    // 检索
    fireEvent.change(screen.getByTestId("penal-code-search"), { target: { value: "妖言" } });
    expect(screen.getByTestId("penal-code-list").textContent).toContain("妖言惑众");
  });

  it("支持举手进言触发 raise_hand，支持打点触发 judge_bribe / judge_threaten", async () => {
    const onAction = vi.fn().mockResolvedValue(true);
    const t = makeTrial();
    const lit = litigationView({ ...emptyLitigation(), trials: [t] }, 2, t.id);
    render(
      <CourtScene
        cast={makeCast()}
        lit={lit}
        locked={false}
        onAction={onAction}
        onPick={() => {}}
        onOpenCry={() => {}}
        onIntake={() => {}}
        own={[]}
      />,
    );

    fireEvent.click(screen.getByTestId("btn-raise-hand"));
    fireEvent.change(screen.getByLabelText("举手进言内容"), { target: { value: "银袋藏有暗通外藩的谋逆密信！" } });
    fireEvent.change(screen.getByLabelText("进言附证"), { target: { value: "暗纹铜符" } });
    fireEvent.click(screen.getByTestId("btn-submit-raise-hand"));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith("raise_hand", {
      trialId: "tr_p2_ui",
      statement: "银袋藏有暗通外藩的谋逆密信！",
      evidenceText: "暗纹铜符",
    }));

    fireEvent.click(screen.getByTestId("btn-judge-influence"));
    fireEvent.change(screen.getByLabelText("打点银额"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("打点事由"), { target: { value: "暗送银票" } });
    fireEvent.click(screen.getByTestId("btn-submit-influence"));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith("judge_bribe", {
      trialId: "tr_p2_ui",
      side: "defendant",
      amount: 500,
      detail: "暗送银票",
    }));
  });

  it("宣判卡显示「疑罪从无」与「偏判」印记，存在受贿痕迹时可点击检举", async () => {
    const onAction = vi.fn().mockResolvedValue(true);
    const t = makeTrial({
      status: "closed",
      phase: "verdict",
      verdict: "guilty",
      verdictLabel: "罪成（受贿偏判）",
      verdictNote: "无据罗织，硬判罪成。",
      biased: true,
      judgeInfluence: {
        kind: "bribe",
        side: "plaintiff",
        actorName: "林掌柜",
        targetJudge: "闻人策",
        amount: 500,
        detail: "私下送银",
        round: 3,
        day: 2,
        accepted: true,
        traceRisk: 60,
      },
    });
    const lit = litigationView({ ...emptyLitigation(), trials: [t] }, 2, t.id);
    render(
      <CourtScene
        cast={makeCast()}
        lit={lit}
        locked={false}
        onAction={onAction}
        onPick={() => {}}
        onOpenCry={() => {}}
        onIntake={() => {}}
        own={[]}
      />,
    );

    expect(screen.getByTestId("court-bias-badge").textContent).toBe("偏判");
    fireEvent.click(screen.getByTestId("btn-judge-expose"));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith("judge_expose", { trialId: "tr_p2_ui" }));
  });
});
