// Motion and the short messages (dashboard/motion.js): when nothing may move, and how long a message and its Undo stay.
import "./test-setup.ts";
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { loadDash } from "./dash-harness.ts";

type El = { className: string; textContent: string; kids: El[]; on: Record<string, (() => void)[]>; fire: (k: string) => void };
function element(): El & Record<string, unknown> {
  const el = {
    className: "",
    textContent: "",
    kids: [] as El[],
    on: {} as El["on"],
    append: (...k: El[]) => void el.kids.push(...k),
    replaceChildren: (...k: El[]) => void (el.kids = k),
    setAttribute() {},
    addEventListener: (k: string, f: () => void) => void (el.on[k] ??= []).push(f),
    fire: (k: string) => el.on[k]?.forEach((f) => f()),
    animate: () => ({}),
  };
  return el;
}
function page(o: { reduce?: boolean; call?: boolean } = {}) {
  const slot = element(),
    keys: ((e: object) => void)[] = [];
  const d = loadDash(["motion.js"], {
    matchMedia: () => ({ matches: !!o.reduce }),
    document: {
      hidden: false,
      documentElement: { hasAttribute: () => !!o.call, dir: "ltr" },
      body: { classList: { contains: () => false } },
      createElement: element,
      getElementById: () => slot,
      addEventListener: (_k: string, f: (e: object) => void) => keys.push(f),
    },
    setTimeout,
    clearTimeout,
  });
  const press = (target: object, more = {}) =>
    keys.forEach((f) => f({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, code: "KeyZ", target, preventDefault() {}, ...more }));
  return { ...d, slot, press };
}

test("nothing moves during a call or when the computer asks for less motion", () => {
  for (const [o, moves] of [
    [{}, true],
    [{ call: true }, false],
    [{ reduce: true }, false],
  ] as const) {
    const p = page(o);
    p.g.el = element();
    assert.equal(p.run("move(el, [{ opacity: 0 }, { opacity: 1 }])") !== null, moves, JSON.stringify(o));
  }
});

test("a message goes away by itself; with Undo it stays longer, and it waits while the pointer is on it", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const p = page({ call: true });
    p.run('toast("Meeting saved")');
    assert.equal(p.slot.kids.length, 1, "messages also show during a call");
    mock.timers.tick(4000);
    assert.equal(p.slot.kids.length, 0);

    p.g.undone = 0;
    p.run('toast("Deleted Orbit renewal", { undo() { undone++ } })');
    mock.timers.tick(8000);
    p.slot.kids[0]!.fire("pointerenter");
    mock.timers.tick(60_000);
    assert.equal(p.slot.kids.length, 1);
    p.slot.kids[0]!.fire("pointerleave");
    mock.timers.tick(9000);
    assert.equal(p.slot.kids.length, 0);
    p.press({ tagName: "BODY" });
    assert.equal(p.g.undone, 0, "the keys do nothing once the offer is gone");
  } finally {
    mock.timers.reset();
  }
});

test("Ctrl or Cmd + Z takes the delete back once, and never while typing", () => {
  const p = page();
  p.g.undone = 0;
  p.run('toast("Deleted Orbit renewal", { undo() { undone++ } })');
  p.press({ tagName: "INPUT" });
  p.press({ tagName: "BODY" }, { shiftKey: true });
  assert.equal(p.g.undone, 0);
  p.press({ tagName: "BODY" });
  p.press({ tagName: "BODY" });
  assert.equal(p.g.undone, 1);
  assert.equal(p.slot.kids.length, 0);
  p.run('toast("first", { undo() { undone = 9 } }); toast("second")');
  p.press({ tagName: "BODY" });
  assert.equal(p.g.undone, 1, "a newer message ends the older offer");
  p.run("closeToast()");
});
