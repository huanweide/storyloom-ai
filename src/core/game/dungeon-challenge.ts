import type { TrainingState } from "./training-buttons";

type Vitals = Pick<TrainingState,"fear"|"taming"|"stamina"|"numb"|"fainted">;
export type Challenge = { stage:0|1|2|3; note:string; last:string };
export const challengeSteps = ["有效惩罚", "换招回应", "恢复体力"];
export function startChallenge(): Challenge {
  return {stage:0,note:"对照阈值，选一次能提高畏惧或驯服的惩罚。",last:""};
}

// 只看动作实际产生的变化，失败、自动续段和重复提交不计进度。
export function advanceChallenge(run:Challenge, tab:string, id:string, before:Vitals, after:Vitals):Challenge {
  if (run.stage === 3) return run;
  if (after.fainted || after.numb) return {...startChallenge(),note:"本次中断，先恢复状态再试。"};
  if (run.stage === 0) {
    if (tab !== "punish") return run;
    if (after.fear <= before.fear && after.taming <= before.taming)
      return {...run,note:"这次没有提升。检查强度和阈值，换一招再试。"};
    return {stage:1,last:id,note:"换个动作。用对话、奖励或另一项有效惩罚接招。"};
  }
  if (run.stage === 1) {
    if (run.last === id || !["talk","punish","reward"].includes(tab) ||
       (tab === "punish" && after.fear <= before.fear && after.taming <= before.taming))
      return {...run,note:"换一招有效的动作。也可到奖励页洗浴或安抚。"};
    return {stage:2,last:id,note:"在奖励页休息、洗浴或安抚，把体力恢复到 80 以上。"};
  }
  if (tab === "reward" && ["rest","bath","soothe","aftercare"].includes(id) && after.stamina >= 80)
    return {stage:3,last:id,note:"完成三步收放 · 有效回应、换招、恢复。"};
  return {...run,note:"还差恢复。选择休息、洗浴或安抚，体力至少 80。"};
}
