import { describe, it, expect } from "vitest";
import { createStreamBuffer } from "./stream-buffer";

describe("流式正文缓冲 stream-buffer", () => {
  it("set 写入后可读，clear 清空", () => {
    const b = createStreamBuffer();
    b.set("第一段");
    expect(b.get()).toBe("第一段");
    b.clear();
    expect(b.get()).toBe("");
  });

  it("内容变化才通知订阅者；相同内容不重复通知", () => {
    const b = createStreamBuffer();
    let calls = 0;
    const off = b.subscribe(() => { calls++; });
    b.set("甲");
    b.set("甲");
    b.set("甲乙");
    b.clear();
    b.clear();
    expect(calls).toBe(3); // 甲 / 甲乙 / 清空
    off();
  });

  it("取消订阅后不再收到通知，订阅者数量正确", () => {
    const b = createStreamBuffer();
    let calls = 0;
    const off = b.subscribe(() => { calls++; });
    expect(b.size()).toBe(1);
    off();
    expect(b.size()).toBe(0);
    b.set("x");
    expect(calls).toBe(0);
  });

  it("clear 空缓冲不通知（避免无效重渲染）", () => {
    const b = createStreamBuffer();
    let calls = 0;
    b.subscribe(() => { calls++; });
    b.clear();
    expect(calls).toBe(0);
  });

  it("不同实例互不干扰", () => {
    const a = createStreamBuffer();
    const b = createStreamBuffer();
    a.set("a");
    expect(b.get()).toBe("");
  });
});
