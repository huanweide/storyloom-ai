// 使用浏览器顶层对话框，避免被人物卡、游历或擂台的浮层挡住。
export function confirmBattle(message: string, title = "交手在即") {
  return new Promise<boolean>((resolve) => {
    const panel = document.createElement("dialog");
    panel.className = "bf-confirm";
    panel.setAttribute("aria-label", title);
    const heading = document.createElement("strong");
    heading.textContent = title;
    const copy = document.createElement("p");
    copy.textContent = message;
    panel.append(heading,copy);
    for (const label of ["暂不进入","进入战斗"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.onclick = () => panel.close(label);
      panel.append(button);
    }
    panel.onclose = () => {
      panel.remove();
      resolve(panel.returnValue === "进入战斗");
    };
    document.body.append(panel);
    panel.showModal();
  });
}
