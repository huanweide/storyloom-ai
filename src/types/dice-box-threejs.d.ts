/**
 * @3d-dice/dice-box-threejs v0.0.12 的最小类型声明（MIT, 3D Dice, 2022）。
 * 正本：https://github.com/3d-dice/dice-box-threejs
 * 只声明本项目用到的接口；不覆盖整库。
 */

declare module "@3d-dice/dice-box-threejs" {
  export interface DiceRollResults {
    notation: string;
    sets: Array<{
      num: number;
      type: string;
      sides: number;
      total: number;
      rolls: Array<{ type: string; sides: number; id: number; value: number; reason?: string }>;
    }>;
    modifier: number;
    total: number;
  }

  export interface DiceBoxConfig {
    assetPath?: string;
    framerate?: number;
    sounds?: boolean;
    volume?: number;
    color_spotlight?: number;
    shadows?: boolean;
    theme_surface?: string;
    sound_dieMaterial?: string;
    theme_customColorset?: unknown;
    theme_colorset?: string;
    theme_texture?: string;
    theme_material?: string;
    gravity_multiplier?: number;
    light_intensity?: number;
    baseScale?: number;
    strength?: number;
    iterationLimit?: number;
    onRollComplete?: (results: DiceRollResults) => void;
  }

  export class DiceBox {
    constructor(elementContainer: string, options?: DiceBoxConfig);
    initialize(): Promise<void>;
    /** 掷骰。notation 支持预定结果，如 "1d20@6" 表示物理翻滚后停在 6 点。 */
    roll(notation: string): Promise<DiceRollResults>;
    clearDice(): void;
    updateConfig(options?: Partial<DiceBoxConfig>): Promise<void>;
  }

  const DiceBoxDefault: typeof DiceBox;
  export default DiceBoxDefault;
}
