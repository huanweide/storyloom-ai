# 3D 睡眠与门口守卫模型接入说明

本目录用于即插即用接入夜间睡觉专用 3D 模型（GLB / glTF 二进制）。

## 插槽与文件名约定

| 插槽键名 | 放置路径 | 场景用途 | 回退模型 |
| --- | --- | --- | --- |
| `bed_female` | `public/dolls/sleep/sleep-female-bed.glb` | 客房 / 民居 / 宅邸 / 庭院 / 听雨楼女性床榻睡觉 | `/dolls/doll-female.glb` |
| `bed_male` | `public/dolls/sleep/sleep-male-bed.glb` | 客房 / 民居 / 宅邸 / 庭院 / 店铺男性床榻睡觉 | `/dolls/doll-male.glb` |
| `guard_chair` | `public/dolls/sleep/guard-chair-sleep.glb` | 外门门口守卫在木椅上打盹 | `/dolls/doll-male.glb` |

## 两步秒接方式

1. 将导出好的 `.glb` 文件按上表路径放进 `public/dolls/sleep/`。
2. 打开 `public/dolls/sleep/manifest.json`，把对应插槽的 `"ready"` 改为 `true`（如需微调高低/朝向/缩放，改同插槽的 `mount.position` / `mount.rotation` / `mount.scale`）。

## 推荐制作规格

- 坐标系：Y 轴朝上（glTF 默认），单位米，人物身高约 1.6–1.8m。
- 原点位置：
  - 床榻睡姿（`bed_female` / `bed_male`）：模型最低点贴合床面（舞台会自动挂载至床褥 `y = 0.44`）。
  - 椅子打盹（`guard_chair`）：模型脚底贴地面 `y = 0`，背靠椅背朝前（+Z）。
- 推荐动画剪辑名（`preferredClips` 会按顺序自动匹配循环播放）：
  - 床榻：`Sleep_Bed`、`Sleep_Loop`、`Lying_Sleep`、`Idle_Loop`
  - 椅睡：`Sleep_Chair`、`Sitting_Sleep`、`Sitting_Idle_Loop`、`Idle_Loop`
- 无内嵌动画也可以正常播放——舞台会自动叠加缓慢呼吸起伏 / 坐椅垂首打盹的轻动效。
