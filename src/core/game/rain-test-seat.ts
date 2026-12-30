import { rainStep, type RainState } from "./rain-house";

// 通过真实的席上动作建立前置状态，不伪造同意或内房标记。
export function speakInside(s: RainState) {
  const { name, host, tableDone } = s.sheets[s.me].rainCareer.seat;
  if (!host && !tableDone?.includes("show")) rainStep(s, { op: "parlor", name, id: "show" });
  rainStep(s, { op: "confide", name }, { consent: true, reply: "请进。" });
  rainStep(s, { op: "talk", name, text: "我想起故乡的雨声。" }, { reply: "我也记得那场雨。" });
  return name as string;
}

export function mutualInvitation(s: RainState) {
  rainStep(s, { op: "invite", name: speakInside(s) }, { consent: true, reply: "我愿意。" });
}
