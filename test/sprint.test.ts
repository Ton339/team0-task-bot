import { describe, expect, it } from "vitest";
import { dayOf, dayToIso } from "../src/dates";
import { groupTasks, parseListRange, pickSprint, toView } from "../src/sprint";

const today = dayOf(2026, 11, 24);
const L = (id: string, name: string, folderId: string | null = "c3") => ({ id, name, folderId, folderName: folderId });

describe("parseListRange", () => {
  it("reads M/D - M/D from the list name", () => {
    const r = parseListRange("Sprint#1 2 (11/21 - 11/27)", today)!;
    expect(dayToIso(r.start)).toBe("2026-11-21");
    expect(dayToIso(r.end)).toBe("2026-11-27");
  });
  it("handles a range across new year", () => {
    const r = parseListRange("Sprint#3 1 (12/28 - 1/3)", dayOf(2026, 12, 30))!;
    expect(dayToIso(r.start)).toBe("2026-12-28");
    expect(dayToIso(r.end)).toBe("2027-01-03");
  });
  it("picks the year closest to today (January looking at December)", () => {
    const r = parseListRange("Sprint (12/20 - 12/26)", dayOf(2027, 1, 4))!;
    expect(dayToIso(r.start)).toBe("2026-12-20");
  });
  it("ignores names without a range", () => {
    expect(parseListRange("Backlog", today)).toBeNull();
  });
});

describe("pickSprint", () => {
  const lists = [
    L("a", "Sprint#1 1 (11/14 - 11/20)"),
    L("b", "Sprint#1 2 (11/21 - 11/27)"),
    L("c", "Sprint#1 3 (11/28 - 12/4)"),
    L("x", "Sprint#9 (11/7 - 11/13)", "c2"),
    L("n", "Backlog"),
  ];
  it("current = list covering today; earlier = same Cycle only", () => {
    const p = pickSprint(lists, today)!;
    expect(p.current.id).toBe("b");
    expect(p.ended).toBe(false);
    expect(p.earlier.map((l) => l.id)).toEqual(["a"]);
  });
  it("falls back to the last started sprint when none covers today", () => {
    const p = pickSprint([L("a", "S (11/14 - 11/20)")], today)!;
    expect(p.current.id).toBe("a");
    expect(p.ended).toBe(true);
  });
});

describe("groupTasks", () => {
  const t = (id: string, due: string | null) =>
    toView({ id, name: id, status: { status: "to do" }, assignees: [], due_date: due, parent: null, list: { id: "b" } }, "b", false);
  it("splits overdue / today / upcoming / no due date (Bangkok days)", () => {
    // 2026-11-24 23:30 Bangkok = 16:30 UTC -> still "today"
    const g = groupTasks(
      [t("late", String(Date.UTC(2026, 10, 22, 10))), t("now", String(Date.UTC(2026, 10, 24, 16, 30))), t("soon", String(Date.UTC(2026, 10, 26))), t("none", null)],
      today,
    );
    expect(g.overdue.map((x) => x.id)).toEqual(["late"]);
    expect(g.today.map((x) => x.id)).toEqual(["now"]);
    expect(g.upcoming.map((x) => x.id)).toEqual(["soon"]);
    expect(g.nodue.map((x) => x.id)).toEqual(["none"]);
  });
});

import { bar, nickname, taskType } from "../src/messages";
describe("overview helpers", () => {
  it("reads nickname and kind of work", () => {
    expect(nickname("TL สิษฐเชษฐ์ กระจายศรี (ต้น)")).toBe("ต้น");
    expect(nickname("Jirayu")).toBe("Jirayu");
    expect(nickname("137_อนุสรณ์ ชอบสอน")).toBe("อนุสรณ์ ชอบสอน");
    expect(taskType("Test & Fix Coding BackEnd ตรวจสอบเอกสาร (Verify Document)")).toBe("Test & Fix Coding BackEnd");
    expect(taskType("Coding FrontEnd สร้างแผน")).toBe("Coding FrontEnd");
    expect(taskType("วางแผนงานใน Sprint 3")).toBe("อื่นๆ");
    expect(bar(14)).toBe("▰▱▱▱▱▱▱▱▱▱");
    expect(bar(100)).toBe("▰▰▰▰▰▰▰▰▰▰");
  });
});
