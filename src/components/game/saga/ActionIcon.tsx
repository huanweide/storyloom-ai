export type ActionIconName = "attack" | "defense" | "flee" | "clash" | "protect" | "watch"
  | "inspect" | "talk" | "wake" | "leave";

export function ActionIcon({ name }: { name: ActionIconName }) {
  // 按钮文字保留原有可访问名称，图像不参与命中或拖动。
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img data-action-icon={name} src={`/game/actions/action-${name}.png`}
      width={16} height={16} alt="" aria-hidden="true" draggable={false}
      style={{ pointerEvents: "none", flexShrink: 0 }} />
  );
}
