// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CourtScene, type CourtCast } from "./JusticeCourtRoom";
import { emptyLitigation, litigationView, type TrialCase } from "@/core/game/justice-trial";

function makeCast(): CourtCast {
  return {
    judge: "裴肃",
    clerk: "谢玄度",
    advisor: "闻人策",
    me: "陆岑",
    people: {
      裴肃: { age: 42, avatar: "", title: "刑房推官" },
      谢玄度: { age: 30, avatar: "", title: "刑名书吏" },
      闻人策: { age: 38, avatar: "", title: "卫所幕友" },
      陆岑: { age: 24, avatar: "", title: "被告" },
      沈知微: { age: 26, avatar: "", title: "茶坊掌柜" },
      林长风: { age: 30, avatar: "", title: "布庄伙计" },
    },
  };
}

function makeTrial(id: string, gallery: string[]): TrialCase {
  return {
    id,
    title: `案卷-${id}`,
    origin: "player_criminal",
    crime: "palace_intrusion",
    plaintiff: { name: "巡守卫所控方", title: "控方", isPlayer: false, demand: "依律惩治", statement: "指控" },
    defendant: { name: "陆岑", title: "被告", isPlayer: true, demand: "申辩", statement: "申辩" },
    status: "hearing",
    phase: "cross_examination",
    createdRound: 1,
    courtDay: 2,
    summary: "测试庭审",
    evidence: [],
    defenseScore: 0,
    counterCount: 0,
    witnesses: [],
    playerRole: "defendant",
    playerTestified: false,
    cryCount: 0,
    lastCryRound: -99,
    gallery,
    transcript: [],
  };
}

describe("04 · JusticeCourtRoom 旁听席交互与失败恢复", () => {
  it("渲染真实旁听者姓名，点击后可发起 court_chat，发送失败保留草稿可重试", async () => {
    const t = makeTrial("tr_1", ["沈知微", "林长风"]);
    const lit = litigationView({ ...emptyLitigation(), trials: [t] }, 2, "tr_1");
    const onAction = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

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

    const g1 = screen.getByRole("button", { name: "旁听 · 沈知微" });
    expect(g1).toBeTruthy();
    expect(screen.getByRole("button", { name: "旁听 · 林长风" })).toBeTruthy();

    fireEvent.click(g1);
    const input = screen.getByLabelText("堂前自由输入") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "你方才可看清了？" } });
    fireEvent.click(screen.getByTestId("btn-court-say"));

    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
    expect(onAction).toHaveBeenLastCalledWith("court_chat", {
      trialId: "tr_1",
      target: "spectator",
      targetName: "沈知微",
      message: "你方才可看清了？",
    });
    // 第一次失败，草稿必须保留
    expect(input.value).toBe("你方才可看清了？");

    // 重试成功，草稿清空
    fireEvent.click(screen.getByTestId("btn-court-say"));
    await waitFor(() => expect(onAction).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(input.value).toBe(""));
  });

  it("无人可选时明确提示旁听席空席，切换案卷时重置已选旁听焦点", () => {
    const t1 = makeTrial("tr_1", ["沈知微"]);
    const t2 = makeTrial("tr_2", []);
    const lit1 = litigationView({ ...emptyLitigation(), trials: [t1, t2] }, 2, "tr_1");
    const lit2 = litigationView({ ...emptyLitigation(), trials: [t1, t2] }, 2, "tr_2");

    const { rerender } = render(
      <CourtScene
        cast={makeCast()}
        lit={lit1}
        locked={false}
        onAction={vi.fn()}
        onPick={() => {}}
        onOpenCry={() => {}}
        onIntake={() => {}}
        own={[]}
      />,
    );

    const g1 = screen.getByRole("button", { name: "旁听 · 沈知微" });
    fireEvent.click(g1);
    expect(g1.getAttribute("aria-pressed")).toBe("true");

    rerender(
      <CourtScene
        cast={makeCast()}
        lit={lit2}
        locked={false}
        onAction={vi.fn()}
        onPick={() => {}}
        onOpenCry={() => {}}
        onIntake={() => {}}
        own={[]}
      />,
    );

    expect(screen.queryByRole("button", { name: "旁听 · 沈知微" })).toBeNull();
    expect(screen.getByText("旁听席空席")).toBeTruthy();
  });
});
