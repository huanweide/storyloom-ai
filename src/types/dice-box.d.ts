/**
 * @3d-dice/dice-box 1.1.4（MIT）的最小类型声明。
 * 上游包只发 ESM JS，不带 .d.ts；这里只声明我们用到的部分：
 *   new DiceBox(config) → init() → roll(notation) → clear()/dispose?()
 *   onRollComplete 是实例上可赋值的回调。
 */
declare module "@3d-dice/dice-box" {
  export interface DiceBoxConfig {
    /** 画布挂载的容器选择器（默认 document.body） */
    container?: string | null;
    /** 画布 id */
    id?: string;
    /** 主题名（default 等）或色值 */
    theme?: string;
    /** 运行时资源根路径： themes/<theme>/… 、ammo/… */
    assetPath?: string;
    /** 资源 origin（默认当前页面 origin） */
    origin?: string;
    /** 是否用 OffscreenCanvas worker（无支持时库会自动退回 onscreen） */
    offscreen?: boolean;
    enableShadows?: boolean;
    shadowTransparency?: number;
    lightIntensity?: number;
    delay?: number;
    scale?: number;
    [key: string]: unknown;
  }

  export interface DiceBoxRollResult {
    [key: string]: unknown;
  }

  export default class DiceBox {
    constructor(config?: DiceBoxConfig);
    init(): Promise<void>;
    roll(notation: string): Promise<DiceBoxRollResult[]> | unknown;
    add(notation: string): unknown;
    clear(): unknown;
    dispose?(): unknown;
    getRollResults(): DiceBoxRollResult[];
    onBeforeRoll?(...args: unknown[]): void;
    onDieComplete?(...args: unknown[]): void;
    onRollComplete?(...args: unknown[]): void;
    onRemoveComplete?(...args: unknown[]): void;
    onThemeConfigLoaded?(...args: unknown[]): void;
    onThemeLoaded?(...args: unknown[]): void;
  }
}
