// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { UnifiedInventoryItem } from "@/core/game/unified-inventory";
import { observerLoadout } from "@/core/game/card-loadout";
import { EquipmentSlots, EQUIPMENT_ZONES } from "./EquipmentSlots";

const swordCraft: UnifiedInventoryItem = {
  id: "wf:2",
  name: "寒泉剑",
  owner: "江绣",
  quantity: 1,
  category: "goods",
  rawCategory: "weapon",
  rarity: "fine",
  rarityLabel: "良",
  tags: [],
  description: "西市铁匠铺",
  price: 120,
  worn: true,
  slot: "held",
  slotLabel: "手持",
  equipped: true,
  damaged: false,
  hidden: false,
  source: "西市",
  effect: { atk: 4 },
  craft: {
    id: "wf:2",
    slot: "held",
    maker: "章铁匠",
    city: "溪镇",
    recipe: "spring",
    day: 3,
    durability: 85,
    work: 2,
    history: ["收货"],
  },
};

const spareSword: UnifiedInventoryItem = {
  ...swordCraft,
  id: "wf:1",
  name: "青霜刃",
  worn: false,
  equipped: false,
  slot: "weapon",
  slotLabel: "兵器",
  craft: { ...swordCraft.craft!, id: "wf:1", slot: "held", maker: "王铁匠", durability: 92 },
};

const brokenArmor: UnifiedInventoryItem = {
  id: "wf:5",
  name: "玄铁甲",
  owner: "江绣",
  quantity: 1,
  category: "clothing",
  rawCategory: "armor",
  rarity: "rare",
  rarityLabel: "珍",
  tags: [],
  description: "胸甲有裂",
  price: 260,
  worn: true,
  slot: "armor",
  slotLabel: "甲胄",
  equipped: false,
  damaged: true,
  hidden: false,
  source: "北关",
  craft: {
    id: "wf:5",
    slot: "armor",
    maker: "周铁匠",
    city: "北关",
    recipe: "iron",
    day: 1,
    durability: 0,
    work: 3,
    history: ["配发"],
  },
};

const looseOuter: UnifiedInventoryItem = {
  id: "wf:8",
  name: "烟雨披风",
  owner: "江绣",
  quantity: 1,
  category: "clothing",
  rawCategory: "clothing",
  rarity: "common",
  rarityLabel: "凡",
  tags: [],
  description: "系带松了",
  price: 45,
  worn: true,
  slot: "outer",
  slotLabel: "外袍",
  equipped: false,
  damaged: false,
  hidden: false,
  source: "制衣坊",
  craft: {
    id: "wf:8",
    slot: "outer",
    maker: "柳裁缝",
    city: "溪镇",
    recipe: "rain",
    day: 2,
    durability: 70,
    work: 1,
    history: ["交付"],
  },
};

const normalOuter: UnifiedInventoryItem = {
  id: "江绣::clothing::素色大氅",
  name: "素色大氅",
  owner: "江绣",
  quantity: 1,
  category: "clothing",
  rawCategory: "clothing",
  rarity: "common",
  rarityLabel: "凡",
  tags: [],
  description: "寻常外袍",
  price: 12,
  worn: false,
  slot: "outer",
  slotLabel: "外袍",
  equipped: false,
  damaged: false,
  hidden: false,
  source: "随身",
};

const normalTopWorn: UnifiedInventoryItem = {
  id: "江绣::clothing::月白短衫",
  name: "月白短衫",
  owner: "江绣",
  quantity: 1,
  category: "clothing",
  rawCategory: "clothing",
  rarity: "common",
  rarityLabel: "凡",
  tags: [],
  description: "日常短衫",
  price: 8,
  worn: true,
  slot: "top",
  slotLabel: "上衫",
  equipped: true,
  damaged: false,
  hidden: false,
  source: "随身",
};

const secretUnder: UnifiedInventoryItem = {
  id: "江绣::clothing::私衣",
  name: "贴身私衣",
  owner: "江绣",
  quantity: 1,
  category: "clothing",
  rawCategory: "clothing",
  rarity: "common",
  rarityLabel: "凡",
  tags: [],
  description: "不外露",
  price: 0,
  worn: true,
  slot: "underwear",
  slotLabel: "内裤",
  equipped: true,
  damaged: false,
  hidden: false,
  source: "随身",
};

const hiddenDagger: UnifiedInventoryItem = {
  id: "江绣::goods::暗匕",
  name: "暗匕",
  owner: "江绣",
  quantity: 1,
  category: "goods",
  rawCategory: "weapon",
  rarity: "rare",
  rarityLabel: "珍",
  tags: [],
  description: "藏于袖底",
  price: 300,
  worn: false,
  equipped: false,
  damaged: false,
  hidden: true,
  source: "暗市",
};

afterEach(() => vi.unstubAllGlobals());

describe("EquipmentSlots · 游戏式固定槽位装备栏", () => {
  it("空装态依然显示三区 9 个固定槽位与「空」占位", () => {
    render(<EquipmentSlots inventory={[]} ownerName="江绣" />);
    expect(EQUIPMENT_ZONES).toHaveLength(3);
    const root = screen.getByLabelText("此刻穿戴");
    expect(within(root).getByText("武器")).toBeInTheDocument();
    expect(within(root).getAllByText("装备").length).toBeGreaterThanOrEqual(2);
    expect(within(root).getByText("衣服")).toBeInTheDocument();
    for (const label of ["手持", "兵器", "护甲", "配饰", "装备", "外袍", "上衣", "下装", "鞋履"]) {
      expect(within(root).getByTestId(`equip-slot-${label}`)).toBeInTheDocument();
    }
    expect(within(root).getAllByText("空")).toHaveLength(9);
  });

  it("主角有装槽位显示物品名、生效/待修整/衣装未整微标与耐久", () => {
    render(
      <EquipmentSlots
        inventory={[swordCraft, brokenArmor, looseOuter, normalTopWorn]}
        ownerName="江绣"
        sessionId="sess-1"
      />,
    );
    const held = screen.getByTestId("equip-slot-手持");
    expect(held).toHaveTextContent("寒泉剑");
    expect(held).toHaveTextContent("生效");
    expect(held).toHaveTextContent("85");

    const armor = screen.getByTestId("equip-slot-护甲");
    expect(armor).toHaveTextContent("玄铁甲");
    expect(armor).toHaveTextContent("待修整");
    expect(armor).toHaveTextContent("0");

    const outer = screen.getByTestId("equip-slot-外袍");
    expect(outer).toHaveTextContent("烟雨披风");
    expect(outer).toHaveTextContent("衣装未整");
    expect(outer).toHaveTextContent("70");
  });

  it("主角点击工坊有装槽位直连 useWorkshopWardrobe 卸下，点击空槽快速装备工坊件", async () => {
    const workshopPosts: unknown[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/game/world/workshop")) {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          workshopPosts.push(body);
          return {
            ok: true,
            json: async () => ({
              gear: [swordCraft, spareSword],
              revision: 4,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            gear: [swordCraft, spareSword],
            revision: 3,
          }),
        };
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    render(
      <EquipmentSlots
        inventory={[swordCraft, spareSword]}
        ownerName="江绣"
        sessionId="sess-1"
      />,
    );

    fireEvent.click(screen.getByTestId("equip-slot-手持"));
    expect(screen.getByText("章铁匠 制")).toBeInTheDocument();
    const removeBtn = screen.getByRole("button", { name: "卸下" });
    await waitFor(() => expect(removeBtn).toBeEnabled());
    fireEvent.click(removeBtn);
    await waitFor(() => {
      expect(workshopPosts).toContainEqual({
        sessionId: "sess-1",
        revision: 3,
        id: "wf:2",
        op: "unequip",
      });
    });

    fireEvent.click(screen.getByTestId("equip-slot-兵器"));
    const equipBtn = screen.getByRole("button", { name: "装备" });
    await waitFor(() => expect(equipBtn).toBeEnabled());
    fireEvent.click(equipBtn);
    await waitFor(() => {
      expect(workshopPosts).toContainEqual({
        sessionId: "sess-1",
        revision: 4,
        id: "wf:1",
        op: "equip",
      });
    });
  });

  it("主角点击普通件槽位走 attire 路由完成卸下与穿戴", async () => {
    const attirePosts: unknown[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/game/world/workshop")) {
        return { ok: true, json: async () => ({ gear: [], revision: 1 }) };
      }
      if (String(url).startsWith("/api/game/world/attire") && init?.method === "POST") {
        attirePosts.push(JSON.parse(String(init.body)));
        return { ok: true, json: async () => ({ ok: true }) };
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    render(
      <EquipmentSlots
        inventory={[normalTopWorn, normalOuter]}
        ownerName="江绣"
        sessionId="sess-2"
      />,
    );

    fireEvent.click(screen.getByTestId("equip-slot-上衣"));
    fireEvent.click(screen.getByRole("button", { name: "卸下" }));
    await waitFor(() => {
      expect(attirePosts).toContainEqual({
        sessionId: "sess-2",
        with: "江绣",
        action: "remove",
        expectedName: normalTopWorn.name,
        slot: "top",
      });
    });

    fireEvent.click(screen.getByTestId("equip-slot-外袍"));
    expect(screen.getByText("素色大氅")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "装备" }));
    await waitFor(() => {
      expect(attirePosts).toContainEqual({
        sessionId: "sess-2",
        with: "江绣",
        action: "wear",
        slot: "outer",
        name: "素色大氅",
      });
    });
  });

  it("他人角色卡严格遵守 observerLoadout 信息差，不透视暗层与履历且无穿卸按钮", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const pack = observerLoadout([swordCraft, looseOuter, normalTopWorn, secretUnder, hiddenDagger]);
    const { container } = render(
      <EquipmentSlots
        observer={pack}
        inventory={[swordCraft, looseOuter, normalTopWorn, secretUnder, hiddenDagger]}
      />,
    );

    expect(screen.getByTestId("equip-slot-兵器")).toHaveTextContent("寒泉剑");
    expect(screen.getByTestId("equip-slot-上衣")).toHaveTextContent("空");
    expect(screen.getByTestId("equip-slot-下装")).toHaveTextContent("空");
    expect(container.innerHTML).not.toMatch(/贴身私衣|月白短衫|暗匕|章铁匠|wf:2|85|攻击|耐久|生效/);

    fireEvent.click(screen.getByTestId("equip-slot-兵器"));
    expect(screen.queryByRole("button", { name: "卸下" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "装备" })).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("compact 模式仍渲染全部三区 9 槽位且带紧凑标记，不出现开发说明或百分比", () => {
    const { container } = render(
      <EquipmentSlots
        inventory={[swordCraft]}
        ownerName="江绣"
        compact
        theme="dark"
      />,
    );
    const root = screen.getByLabelText("此刻穿戴");
    expect(root).toHaveAttribute("data-compact", "true");
    expect(root).toHaveAttribute("data-theme", "dark");
    expect(within(root).getAllByText("空")).toHaveLength(8);
    expect(container.textContent).not.toMatch(/%|点击槽位即可|说明|教程|规则/);
  });
});
