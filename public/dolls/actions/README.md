# Storyloom 3D 动作包即插即用规范（22 槽位）

本目录用于接收同事导出的全套 3D 动作 GLB（覆盖 **地牢调教 / 听雨楼青楼 / 妆阁 / 夜间 9 套床榻**）。

## 1. 怎么接入一个新动作
1. 把 `.glb` 放到 `public/dolls/actions/<slot>.glb`（文件名与 `manifest.json` 键名一致）。
2. 在 `manifest.json` 中把对应槽位的 `"ready"` 从 `false` 改为 `true`。
3. 刷新 `http://127.0.0.1:3001/action-studio` 或游戏内 `BrothelPanel` / `RainChamber` 即可实时播放，**无需改任何前端或后端代码**。

## 2. 导出硬规矩（零穿模保障）
- **三段短循环**：每个 GLB 只需包含 3 段动画剪辑，推荐时长：
  - `slow`（慢速循环）：`2.0s` 无缝循环
  - `fast`（快速冲刺 / 进阶）：`1.5s` 无缝循环
  - `climax`（高潮抽搐 / 收势余韵）：`2.5s`（播放后定格末帧或回落）
- **坐标原点统一**：
  - `bed_y0`（卧姿 / 骑乘 / 睡梦惊醒）：角色最低点（背/膝/脚）贴紧 `y = 0`，前端自动抬高至床面标准高度 `y = 0.44`（9 套床型通用）。
  - `floor_y0`（跪姿 / 站姿 / 琴席 / 浴桶）：脚底或膝盖贴紧 `y = 0`。
  - `wall_y0`（镜前壁咚 / 靠墙）：背贴 `z = -0.35` 墙面、脚底贴 `y = 0`。
- **人物朝向**：默认正面朝向 `+Z`（glTF 标准）。
- **骨骼规范**：优先保留 VRoid（`J_Bip_*`）或 Quaternius 通用人形骨骼名，前端呼吸/微动兼容两套。

## 3. 22 槽位分组一览
- **P0 核心双人（6）**：`titjob`、`oral_deepthroat`、`cowgirl`、`doggy_rear`、`missionary_bed`、`hand_foot_edge`
- **P1 调教专项（6）**：`intercrural`、`self_masturbation`、`cunnilingus_rimming`、`beads_step`、`male_tease`、`punish_faint`
- **P2 青楼风雅（5）**：`brothel_qin`、`brothel_dance`、`brothel_tea`、`brothel_games`、`bath_care`
- **EXT 高爽感拓展（5）**：`wall_press`、`shy_undress`、`embrace_kiss`、`bound_struggle`、`sleep_tease_wake`
