// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { resolveSfxKind } from "./site-sfx";

const el = (html: string) => {
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  return wrap.firstElementChild as HTMLElement;
};

describe("resolveSfxKind 全站语义音效", () => {
  it("普通按钮与链接给出清脆按下音，阅读类给出叙事音", () => {
    expect(resolveSfxKind(el('<button>存档</button>'))).toBe("press");
    expect(resolveSfxKind(el('<a href="/read">书架</a>'))).toBe("press");
    expect(resolveSfxKind(el('<a href="/read">去阅读</a>'))).toBe("story");
    expect(resolveSfxKind(el('<span>纯文字</span>'))).toBeNull();
  });

  it("按文案落到确认/取消/报错/成功/交谈/推演/问号/叹号", () => {
    expect(resolveSfxKind(el('<button>确定出发</button>'))).toBe("confirm");
    expect(resolveSfxKind(el('<button>取消</button>'))).toBe("cancel");
    expect(resolveSfxKind(el('<button aria-label="关闭弹层">×</button>'))).toBe("cancel");
    expect(resolveSfxKind(el('<button>删除此条</button>'))).toBe("error");
    expect(resolveSfxKind(el('<button>领取奖励</button>'))).toBe("success");
    expect(resolveSfxKind(el('<button>与贺如霜交谈</button>'))).toBe("chat");
    expect(resolveSfxKind(el('<button>继续推演</button>'))).toBe("story");
    expect(resolveSfxKind(el('<button>查看问号事件</button>'))).toBe("question");
    expect(resolveSfxKind(el('<button>遭遇叹号事件</button>'))).toBe("alert");
  });

  it("控件语义：开关/页签/折叠/滑块", () => {
    expect(resolveSfxKind(el('<input type="checkbox">'))).toBe("toggle");
    expect(resolveSfxKind(el('<div role="switch"></div>'))).toBe("toggle");
    expect(resolveSfxKind(el('<button role="tab">往来</button>'))).toBe("tab");
    expect(resolveSfxKind(el("<summary>展开</summary>"))).toBe("toggle");
    expect(resolveSfxKind(el('<input type="range">'))).toBe("press");
  });

  it("data-sfx 显式标注覆盖文案，off 静音", () => {
    expect(resolveSfxKind(el('<button data-sfx="seal">确定</button>'))).toBe("seal");
    expect(resolveSfxKind(el('<button data-sfx="off">确定</button>'))).toBeNull();
    expect(resolveSfxKind(el('<button data-sfx="modal">×</button>'))).toBe("modal");
  });

  it("禁用元素与 inert 区域内不发声", () => {
    expect(resolveSfxKind(el('<button disabled>确定</button>'))).toBeNull();
    expect(resolveSfxKind(el('<button aria-disabled="true">确定</button>'))).toBeNull();
    expect(resolveSfxKind(el('<div inert><button>确定</button></div>').querySelector("button"))).toBeNull();
  });
});
