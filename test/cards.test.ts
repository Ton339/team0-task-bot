import { describe, expect, it } from "vitest";
import {
  COLOR,
  LIMIT,
  botPermissionCard,
  embedSize,
  errorCard,
  fitEmbed,
  infoCard,
  linkCard,
  linksCard,
  noPermissionCard,
  remindNowCard,
  shortName,
  successCard,
  teamGroup,
  unexpectedErrorCard,
  unlinkCard,
  wrongGuildCard,
  type LinkEntry,
} from "../src/cards";
import { dayOf } from "../src/dates";
import type { Embed } from "../src/discord";
import { bar, shares, statusChart, buildMemberMessage, buildOverview, clean, cut, nickname, pct, taskType, type OverviewInput } from "../src/messages";
import type { TaskView } from "../src/sprint";

const TODAY = dayOf(2026, 11, 28); // Sat 28 Nov 2026
const LINK = "https://app.clickup.com/90182977815/v/li/L";
let n = 0;
const t = (o: Partial<TaskView> = {}): TaskView => ({
  id: `t${++n}`,
  name: `Task ${n}`,
  status: "to do",
  assigneeIds: ["1"],
  assigneeNames: ["u1"],
  due: null,
  carryover: false,
  listName: "Sprint",
  ...o,
});
// No lone half of a surrogate pair (a cut emoji)
const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
const links = (s: string) => s.split("https://").length - 1;
const assertWithinLimits = (e: Embed) => {
  expect(e.title?.length ?? 0).toBeLessThanOrEqual(LIMIT.title);
  expect(e.description?.length ?? 0).toBeLessThanOrEqual(LIMIT.description);
  expect(e.fields?.length ?? 0).toBeLessThanOrEqual(LIMIT.fields);
  for (const f of e.fields ?? []) {
    expect(f.name.length).toBeGreaterThan(0);
    expect(f.name.length).toBeLessThanOrEqual(LIMIT.fieldName);
    expect(f.value.length).toBeGreaterThan(0);
    expect(f.value.length).toBeLessThanOrEqual(LIMIT.fieldValue);
  }
  expect(embedSize(e)).toBeLessThanOrEqual(LIMIT.total);
};

describe("status graph", () => {
  it("shares always add up and an empty sprint says so", () => {
    expect(shares([1, 1, 1], 12)).toEqual([4, 4, 4]);
    expect(shares([50, 1, 1, 1, 0], 12).reduce((a, b) => a + b, 0)).toBe(12);
    expect(shares([0, 0], 12)).toEqual([0, 0]);
    expect(statusChart([["to do", 0]])).toBe("ยังไม่มีงานใน Sprint นี้");
  });
  it("stays inside one Discord field with many odd statuses and cannot break the code block", () => {
    const v = statusChart(Array.from({ length: 40 }, (_, k) => [`\`\`\`very long status ${k}`, 999]));
    expect(v.length).toBeLessThanOrEqual(LIMIT.fieldValue);
    expect(v.split("```").length).toBe(3);
  });
});

describe("text safety", () => {
  it("cut never leaves half an emoji", () => {
    const s = cut("ก".repeat(118) + "🔥 งานด่วน", 120);
    expect(s.endsWith("…")).toBe(true);
    expect(s.length).toBeLessThanOrEqual(120);
    expect(wellFormed(s)).toBe(true);
    expect(cut("short", 10)).toBe("short");
    expect(cut("abcdef", 4)).toBe("abc…");
  });
  it("clean escapes markdown, mentions, links and start-of-line lists or headings", () => {
    expect(clean("- งาน")).toBe("\\- งาน");
    expect(clean("# หัวข้อ")).toBe("\\# หัวข้อ");
    expect(clean("1. ขั้นแรก")).toBe("1\\. ขั้นแรก");
    expect(clean("> quote")).toBe("\\> quote");
    expect(clean("a - b # c")).toBe("a - b # c"); // only the start of the line matters
    expect(clean("x\ny")).toBe("x y");
    expect(clean("@everyone <@1> https://x.y")).toBe("\\@everyone \\<\\@1> x.y");
    expect(clean("ข".repeat(200)).length).toBe(150);
    expect(wellFormed(clean("ก".repeat(148) + "🔥🔥"))).toBe(true);
  });
});

describe("helpers", () => {
  it("pct and bar", () => {
    expect(pct(0, 0)).toBe(0);
    expect(pct(1, 3)).toBe(33);
    expect(pct(2, 3)).toBe(67);
    expect(bar(0)).toBe("▱▱▱▱▱▱▱▱▱▱");
    expect(bar(55)).toBe("▰▰▰▰▰▰▱▱▱▱");
    expect(bar(100)).toBe("▰▰▰▰▰▰▰▰▰▰");
    expect(bar(150)).toBe("▰▰▰▰▰▰▰▰▰▰"); // never more than 10 blocks
    expect(bar(-5)).toBe("▱▱▱▱▱▱▱▱▱▱");
  });
  it("nickname", () => {
    expect(nickname("QE ธีรดนย์ พันธุฤทธิ์ (เต้ย)")).toBe("เต้ย");
    expect(nickname("146_Thitiwass Jaitiang")).toBe("Thitiwass Jaitiang");
    expect(nickname("  CHALISA MUNGMAIPHOL ")).toBe("CHALISA MUNGMAIPHOL");
  });
  it("taskType", () => {
    expect(taskType("Coding BackEnd บันทึกสุขภาพ")).toBe("Coding BackEnd");
    expect(taskType("Figma หน้าดูประวัติ")).toBe("Figma");
    expect(taskType("ab ก")).toBe("อื่นๆ"); // too short to be a kind of work
    expect(taskType("English only title")).toBe("อื่นๆ");
  });
  it("teamGroup and shortName", () => {
    expect(teamGroup("TL สิษฐเชษฐ์ กระจายศรี (ต้น)")).toBe("Team Leader");
    expect(teamGroup("DM ศิรสิทธิ์ (โฟล์ค)")).toBe("Development");
    expect(teamGroup("de ธนิสร (บิว)")).toBe("Development");
    expect(teamGroup("QM วิมลรัตน์ (หมิว)")).toBe("Quality");
    expect(teamGroup("SE ภูรินทร์ (ภู)")).toBe("Support");
    expect(teamGroup("Sithachad Krachaisri")).toBe("อื่นๆ");
    expect(teamGroup("")).toBe("อื่นๆ");
    expect(shortName("TL สิษฐเชษฐ์ กระจายศรี (ต้น)")).toBe("TL ต้น");
    expect(shortName("137_อนุสรณ์ ชอบสอน")).toBe("อนุสรณ์ ชอบสอน");
    expect(shortName("CHALISA MUNGMAIPHOL")).toBe("CHALISA MUNGMAIPHOL");
  });
});

describe("simple cards", () => {
  it("success, info and error cards have the right colour and icon", () => {
    expect(successCard("ok").embeds[0]).toEqual({ color: COLOR.green, title: "✅ ok" });
    expect(infoCard("hi", "d").embeds[0]).toEqual({ color: COLOR.blue, title: "ℹ️ hi", description: "d" });
    expect(errorCard("bad").embeds[0].color).toBe(COLOR.red);
    expect(errorCard("x".repeat(400)).embeds[0].title!.length).toBe(LIMIT.title);
  });
  it("error cards", () => {
    for (const c of [noPermissionCard(), wrongGuildCard(), botPermissionCard(), unexpectedErrorCard(new Error("boom"))]) {
      expect(c.embeds[0].color).toBe(COLOR.red);
      expect(c.embeds[0].title).toMatch(/^❌ /);
      expect(c.content).toBeUndefined();
      assertWithinLimits(c.embeds[0]);
    }
    expect(unexpectedErrorCard(new Error("boom")).embeds[0].description).toBe("```\nboom\n```");
    expect(unexpectedErrorCard("```x```").embeds[0].description).toBe("```\n'''x'''\n```"); // cannot break the code block
    expect(unexpectedErrorCard(new Error("y".repeat(2000))).embeds[0].description!.length).toBeLessThan(520);
  });
  it("link and unlink cards", () => {
    const l = linkCard({ clickupName: "QE เต้ย_*", discordUserId: "9", roleId: "7", createdRole: true }).embeds[0];
    expect(l.title).toBe("✅ จับคู่สำเร็จ");
    expect(l.fields).toEqual([
      { name: "ClickUp", value: "QE เต้ย\\_\\*", inline: true },
      { name: "Discord", value: "<@9>", inline: true },
      { name: "ยศ (สร้างใหม่)", value: "<@&7>", inline: true },
    ]);
    expect(linkCard({ clickupName: "a", discordUserId: "9", roleId: "7", createdRole: false }).embeds[0].fields![2].name).toBe("ยศ");
    const u = unlinkCard({ clickupName: "a", discordUserId: "9", roleId: "7" }).embeds[0];
    expect(u.fields!.map((f) => f.value)).toEqual(["a", "<@9>", "<@&7>"]);
  });
});

describe("remindNowCard", () => {
  it("success shows each part as a field", () => {
    const e = remindNowCard({ ran: true, ok: true, sent: 3, summary: "Sprint: S3 | งานเปิด: 5 | ภาพรวม: ส่งแล้ว | รายคน: ส่ง 2 ข้อความ" }).embeds[0];
    expect(e.color).toBe(COLOR.green);
    expect(e.title).toBe("✅ ส่งข้อความเตือนของวันนี้แล้ว");
    expect(e.description).toBe("ส่งไป 3 ข้อความ");
    expect(e.fields).toEqual([
      { name: "Sprint", value: "S3", inline: true },
      { name: "งานเปิด", value: "5", inline: true },
      { name: "ภาพรวม", value: "ส่งแล้ว", inline: true },
      { name: "รายคน", value: "ส่ง 2 ข้อความ", inline: true },
    ]);
  });
  it("a part without a label becomes a full-width line", () => {
    const e = remindNowCard({ ran: true, ok: true, sent: 1, summary: "ข้อความไม่มีหัวข้อ" }).embeds[0];
    expect(e.fields).toEqual([{ name: "​", value: "ข้อความไม่มีหัวข้อ", inline: false }]);
  });
  it("ran but posted nothing is not shown as sent", () => {
    const e = remindNowCard({ ran: true, ok: true, sent: 0, summary: "Sprint: S3 | งานเปิด: 0 | รายคน: ส่ง 0 ข้อความ" }).embeds[0];
    expect(e.color).toBe(COLOR.blue);
    expect(e.title).toBe("ℹ️ ไม่มีข้อความใหม่ให้ส่ง");
  });
  it("already sent / failed", () => {
    expect(remindNowCard({ ran: false, ok: true, sent: 0, summary: "ส่งไปแล้ว" }).embeds[0]).toMatchObject({ color: COLOR.blue, description: "ส่งไปแล้ว" });
    const f = remindNowCard({ ran: true, ok: false, sent: 0, summary: "ไม่พบ List" }).embeds[0];
    expect(f).toMatchObject({ color: COLOR.red, title: "❌ ส่งข้อความเตือนไม่สำเร็จ" });
    expect(f.description).toBe("ไม่พบ List\n\nแก้แล้วใช้ `/remind-now` อีกครั้งได้");
  });
});

describe("linksCard", () => {
  const entries: LinkEntry[] = [
    { clickupUserId: "1", clickupName: "TL สิษฐเชษฐ์ กระจายศรี (ต้น)", discordUserId: "d1" },
    { clickupUserId: "2", clickupName: "125Jirayu Wongkumharn", discordUserId: "d2" },
    { clickupUserId: "2", clickupName: "125Jirayu Wongkumharn", discordUserId: "d3" },
    { clickupUserId: "3", clickupName: "QE ธีรดนย์ (เต้ย)", discordUserId: "d4" },
    { clickupUserId: "4", clickupName: "SE ภู (ภู)", discordUserId: "d5" },
  ];
  const names = new Map<string, string | null>([["d1", "ต้นครับ"], ["d2", "PPP"], ["d3", "kun_jirayu"], ["d4", null]]);

  it("groups by team, prints Discord names and flags people who left", () => {
    const e = linksCard(entries, names, 12).embeds[0];
    expect(e.color).toBe(COLOR.blue);
    expect(e.description).toContain("จับคู่แล้ว 4 จาก 12 คนใน ClickUp");
    expect(e.description).toContain("มี 1 คนที่ออกจากเซิร์ฟเวอร์แล้ว");
    expect(e.fields!.map((f) => f.name)).toEqual(["Team Leader", "Quality", "Support", "อื่นๆ"]);
    expect(e.fields![0].value).toBe("**TL ต้น** → <@d1> (ต้นครับ)");
    expect(e.fields![1].value).toBe("**QE เต้ย** → <@d4> ⚠️ ออกจากเซิร์ฟเวอร์แล้ว");
    expect(e.fields![2].value).toBe("**SE ภู** → <@d5> (?)"); // name lookup failed
    expect(e.fields![3].value).toBe("**125Jirayu Wongkumharn** → <@d2> (PPP), <@d3> (kun\\_jirayu)");
    assertWithinLimits(e);
  });
  it("counts people who left once, even with two links", () => {
    const two: LinkEntry[] = [
      { clickupUserId: "1", clickupName: "A", discordUserId: "x" },
      { clickupUserId: "2", clickupName: "B", discordUserId: "x" },
    ];
    expect(linksCard(two, new Map([["x", null]])).embeds[0].description).toContain("มี 1 คนที่ออกจากเซิร์ฟเวอร์แล้ว");
  });
  it("without the ClickUp member count", () => {
    expect(linksCard(entries.slice(0, 1), names).embeds[0].description).toBe("จับคู่แล้ว 1 คนใน ClickUp");
  });
  it("empty", () => {
    const e = linksCard([], new Map()).embeds[0];
    expect(e.title).toBe("ℹ️ ยังไม่มีการจับคู่");
  });
  it("splits a long group into more fields and stays within Discord limits", () => {
    const many: LinkEntry[] = Array.from({ length: 120 }, (_, k) => ({
      clickupUserId: String(k),
      clickupName: `DE คนที่ ${k} นามสกุลยาวมากๆๆๆๆ (ชื่อเล่น${k})`,
      discordUserId: `d${k}`,
    }));
    const e = linksCard(many, new Map(many.map((m) => [m.discordUserId, "ชื่อ Discord ที่ยาวพอสมควร"]))).embeds[0];
    expect(e.fields![0].name).toBe("Development");
    expect(e.fields![1].name).toBe("Development (ต่อ)");
    expect(e.footer!.text).toContain("ซ่อนไว้"); // too many for one card: says so
    assertWithinLimits(e);
  });
  it("fitEmbed leaves a small card alone", () => {
    const r = successCard("x", undefined, { fields: [{ name: "a", value: "b" }], footer: { text: "f" } });
    expect(fitEmbed(r).embeds[0].footer!.text).toBe("f");
  });
});

describe("buildMemberMessage", () => {
  const base = { roleId: "R", clickupName: "QE ธีรดนย์ พันธุฤทธิ์ (เต้ย)", sprintName: "Sprint 3 (11/28 - 12/4)", today: TODAY, link: LINK };

  it("returns null with no tasks", () => {
    expect(buildMemberMessage({ ...base, tasks: [] })).toBeNull();
  });

  it("puts the mention outside the card and groups tasks", () => {
    const m = buildMemberMessage({
      ...base,
      tasks: [
        t({ name: "late", due: TODAY - 2, status: "in progress", carryover: true }),
        t({ name: "due now", due: TODAY }),
        t({ name: "soon", due: TODAY + 3, status: "fix" }),
        t({ name: "no date" }),
      ],
    })!;
    expect(m.content).toBe("<@&R> มีงานค้าง **4** งาน · เลยกำหนด **1**");
    const e = m.embeds[0];
    expect(e.title).toBe("งานของ เต้ย · Sprint 3 (11/28 - 12/4)");
    expect(e.url).toBe(LINK);
    expect(e.color).toBe(COLOR.red);
    expect(e.fields!.map((f) => f.name)).toEqual(["🔴 เลยกำหนด (1)", "🟠 ครบวันนี้ (1)", "🟡 กำลังจะถึง (1)", "⚪ ไม่มี due date (1)"]);
    expect(e.fields![0].value).toBe("`26/11` late · *in progress* ↩️");
    expect(e.fields![1].value).toBe("`28/11` due now"); // "to do" is not shown
    expect(e.fields![3].value).toBe("no date");
    expect(e.footer!.text).toContain("↩️ = ค้างจาก Sprint ก่อน");
    expect(JSON.stringify(e)).not.toMatch(/<@/); // no mentions inside the card
    expect(links(JSON.stringify(m))).toBe(1);
  });

  it("colour: yellow when something is due today, green otherwise", () => {
    expect(buildMemberMessage({ ...base, tasks: [t({ due: TODAY })] })!.embeds[0].color).toBe(COLOR.yellow);
    const g = buildMemberMessage({ ...base, tasks: [t({ due: TODAY + 1 })] })!;
    expect(g.embeds[0].color).toBe(COLOR.green);
    expect(g.content).toBe("<@&R> มีงานค้าง **1** งาน");
    expect(g.embeds[0].footer!.text).not.toContain("↩️");
  });

  it("long lists are cut with a count and stay within Discord limits", () => {
    const tasks = Array.from({ length: 200 }, (_, k) => t({ name: `งานที่ยาวมาก ${"ก".repeat(150)} ${k}`, due: TODAY - 1 - (k % 5) }));
    const m = buildMemberMessage({ ...base, tasks })!;
    const f = m.embeds[0].fields![0];
    expect(f.name).toBe("🔴 เลยกำหนด (200)");
    expect(f.value).toMatch(/…และอีก \d+ งาน$/);
    assertWithinLimits(m.embeds[0]);
  });

  it("a task name starting with '-' or '#' does not turn into a list or heading", () => {
    const m = buildMemberMessage({ ...base, tasks: [t({ name: "- แก้บั๊ก" }), t({ name: "# หัวข้อ", due: TODAY + 1 })] })!;
    expect(m.embeds[0].fields!.find((f) => f.name.startsWith("⚪"))!.value).toBe("\\- แก้บั๊ก");
    expect(m.embeds[0].fields!.find((f) => f.name.startsWith("🟡"))!.value).toBe("`29/11` \\# หัวข้อ");
  });

  it("escapes markdown and strips links in task names", () => {
    const m = buildMemberMessage({ ...base, tasks: [t({ name: "fix *bold* https://evil.example <@123>" })] })!;
    const v = m.embeds[0].fields![0].value;
    expect(v).toContain("\\*bold\\*");
    expect(v).not.toContain("https://");
    expect(v).toContain("\\<\\@123>");
  });
});

describe("buildOverview", () => {
  const input = (o: Partial<OverviewInput> = {}): OverviewInput => ({
    sprintName: "Sprint 3 (11/28 - 12/4)",
    sprintStart: TODAY,
    sprintEnd: TODAY + 6,
    sprintEnded: false,
    today: TODAY,
    currentTasks: [],
    carryoverOpen: [],
    openStatuses: ["to do", "in progress", "fix"],
    closedStatuses: ["deliver", "complete"],
    link: LINK,
    ...o,
  });

  it("empty sprint is green and has no NaN", () => {
    const e = buildOverview(input());
    expect(e.color).toBe(COLOR.green);
    expect(JSON.stringify(e)).not.toContain("NaN");
    expect(e.description).toContain("**0%** (0/0)");
    expect(e.description).toContain("**14%** (วันที่ 1/7)");
    expect(e.description).toContain("เหลือ 6 วัน");
    expect(e.author!.name).toBe("📊 ภาพรวมประจำวัน · ส. 28 พ.ย.");
    expect(e.fields!.find((f) => f.name.startsWith("🔴"))!.value).toBe("ไม่มีงานเลยกำหนด 🎉");
    expect(e.fields!.find((f) => f.name.startsWith("🙋"))!.value).toBe("ทุกงานมีคนรับแล้ว 👍");
    assertWithinLimits(e);
  });

  it("yellow with a few overdue, red when behind schedule", () => {
    const ok = [...Array.from({ length: 9 }, () => t({ due: TODAY + 1 })), t({ due: TODAY - 1 })];
    expect(buildOverview(input({ currentTasks: ok })).color).toBe(COLOR.yellow); // 10% overdue, day 1 of 7
    // Day 7 of 7 (100% time), 0% done -> behind
    const late = buildOverview(input({ today: TODAY + 6, currentTasks: [t({ due: TODAY + 6 })] }));
    expect(late.color).toBe(COLOR.red);
    expect(late.description).toContain("⚠️ ช้ากว่าเวลา");
    expect(late.description).toContain("วันนี้วันสุดท้าย");
  });

  it("ended sprint counts as 100% time", () => {
    const e = buildOverview(input({ today: TODAY + 9, sprintEnded: true }));
    expect(e.description).toContain("**100%** (วันที่ 7/7)");
    expect(e.description).toContain("สิ้นสุดแล้วเมื่อ 4/12");
  });

  it("other statuses are only in the graph, top overdue people are listed by nickname", () => {
    const e = buildOverview(
      input({
        currentTasks: [t({ status: "fix" }), t({ status: "complete" }), t({ status: "review", due: TODAY - 1 }), t({ status: "cancel", due: TODAY - 1 })],
        carryoverOpen: [
          t({ due: TODAY - 1, assigneeIds: ["1"], assigneeNames: ["QE ธีรดนย์ (เต้ย)"], carryover: true }),
          t({ due: TODAY - 1, assigneeIds: ["1"], assigneeNames: ["QE ธีรดนย์ (เต้ย)"], carryover: true }),
          t({ due: TODAY - 1, assigneeIds: ["2"], assigneeNames: ["137_อนุสรณ์ ชอบสอน"], carryover: true }),
          t({ due: TODAY - 1, assigneeIds: [], assigneeNames: [], name: "Coding BackEnd งาน", carryover: true }),
        ],
      }),
    );
    expect(e.fields![0].value).toMatch(/🟥 cancel +██░{6} +1 +25%/);
    expect(e.fields![0].value).toMatch(/⬛ review +██░{6} +1 +25%/);
    expect(e.description).toContain("**50%** (1/2)");
    expect(e.fields!.find((f) => f.name.includes("ค้างจาก"))!.value).toBe("**4** งาน");
    const od = e.fields!.find((f) => f.name.startsWith("🔴"))!;
    expect(od.name).toBe("🔴 เลยกำหนด 4 งาน · 80% ของงานที่ยังเปิด");
    expect(od.value).toBe("มากสุด: เต้ย 2 · อนุสรณ์ ชอบสอน 1");
    const un = e.fields!.find((f) => f.name.startsWith("🙋"))!;
    expect(un.value).toBe("Coding BackEnd ×1\n• Coding BackEnd งาน ↩️");
  });

  it("more than 5 people and more than 3 unassigned are summarised", () => {
    const people = Array.from({ length: 7 }, (_, k) => t({ due: TODAY - 1, assigneeIds: [String(k)], assigneeNames: [`P${k}`] }));
    const free = Array.from({ length: 5 }, (_, k) => t({ assigneeIds: [], assigneeNames: [], name: `ไม่มีคนรับ ${k}` }));
    const e = buildOverview(input({ currentTasks: [...people, ...free] }));
    expect(e.fields!.find((f) => f.name.startsWith("🔴"))!.value).toContain("· อีก 2 คน");
    expect(e.fields!.find((f) => f.name.startsWith("🙋"))!.value).toContain("…และอีก 2 งาน");
  });

  it("only one link, no mentions, within limits for a huge sprint", () => {
    const huge = Array.from({ length: 500 }, (_, k) =>
      t({ name: `Test & Fix Coding BackEnd ${"ข".repeat(200)} ${k}`, assigneeIds: [], assigneeNames: [], due: TODAY - 1 }),
    );
    const e = buildOverview(input({ currentTasks: huge, sprintName: "S".repeat(300) }));
    expect(links(JSON.stringify(e))).toBe(1);
    expect(JSON.stringify(e)).not.toMatch(/<@/);
    assertWithinLimits(e);
  });
});
