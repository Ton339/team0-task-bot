// Pure message builders (Thai). Each message has exactly one link: the sprint list, at the end.
import { dayToParts, dayToShort } from "./dates";
import type { Embed } from "./discord";
import { groupTasks, isOpen, type Group, type TaskView } from "./sprint";


/** Stop names from breaking formatting or creating links/mentions. */
export function clean(s: string): string {
  const out = s
    .replace(/[\r\n]+/g, " ")
    .replace(/https?:\/\//gi, "")
    .replace(/([\\*_~`|<@])/g, "\\$1")
    // "- x", "# x", "> x", "1. x" at the start of a line would render as a list, heading or quote
    .replace(/^(\s*)([#>+-])/, "$1\\$2")
    .replace(/^(\s*)(\d+)\./, "$1$2\\.");
  return cut(out, 150);
}

/** Shorten to n UTF-16 units with "…", never leaving half of an emoji (surrogate pair) behind. */
export function cut(s: string, n: number): string {
  if (s.length <= n) return s;
  let t = s.slice(0, n - 1);
  if (/[\uD800-\uDBFF]$/.test(t)) t = t.slice(0, -1);
  return t + "…";
}

export interface OverviewInput {
  sprintName: string;
  sprintStart: number;
  sprintEnd: number;
  sprintEnded: boolean;
  today: number;
  currentTasks: TaskView[]; // every task in the current sprint list, any status
  carryoverOpen: TaskView[]; // open tasks from earlier lists in the same Cycle
  openStatuses: string[]; // counted as open work (overdue, unassigned, carryover)
  closedStatuses: string[]; // finished work, used for the done %
  link: string;
}

const COLOR = { red: 0xf23f43, yellow: 0xf0b232, green: 0x23a55a };
/** Squares close to the status colours in ClickUp. */
const STATUS_ICON: Record<string, string> = { "to do": "⬜", "in progress": "🟦", fix: "🟧", deliver: "🟪", complete: "🟩", cancel: "🟥" };
const TH_DAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** Done lagging time elapsed by more than this many percentage points = behind schedule. */
const BEHIND = 15;

export const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
export const bar = (p: number) => {
  const n = Math.max(0, Math.min(10, Math.round(p / 10)));
  return "▰".repeat(n) + "▱".repeat(10 - n);
};

/** Split `cells` squares between the counts in proportion (largest remainder), so they always add up to `cells`. */
export function shares(counts: number[], cells: number): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 0);
  const exact = counts.map((c) => (c / total) * cells);
  const out = exact.map(Math.floor);
  const rest = cells - out.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((x, k) => [x - out[k], k]).sort((a, b) => b[0] - a[0]);
  for (const [, k] of byRemainder.slice(0, rest)) out[k]++;
  return out;
}

/** One stacked bar for the whole sprint, then one bar per status (monospace, so the columns line up). */
export function statusChart(counts: [status: string, n: number][]): string {
  const icon = (s: string) => STATUS_ICON[s] ?? "⬛";
  const total = counts.reduce((a, [, n]) => a + n, 0);
  if (!total) return "ยังไม่มีงานใน Sprint นี้";
  const stacked = shares(counts.map(([, n]) => n), 12).map((n, k) => icon(counts[k][0]).repeat(n)).join("");
  const rows = counts.slice(0, 15).map(([s, n]) => {
    const cells = n && Math.max(1, Math.round((n / total) * 8)); // a few tasks still show one cell
    const name = cut(s.replace(/`/g, "'") || "-", 11).padEnd(11);
    return `${icon(s)} ${name} ${"█".repeat(cells)}${"░".repeat(8 - cells)} ${String(n).padStart(3)} ${String(pct(n, total)).padStart(3)}%`;
  });
  return [stacked, "```", ...rows, "```"].join("\n");
}

/** "TL สิษฐเชษฐ์ กระจายศรี (ต้น)" -> "ต้น"; no nickname in brackets -> the whole name. */
export function nickname(name: string): string {
  const m = /\(([^()]+)\)\s*$/.exec(name);
  return (m ? m[1] : name).replace(/^\d+_/, "").trim(); // "137_อนุสรณ์" -> "อนุสรณ์"
}

/** Kind of work = the English words before the Thai title, e.g. "Coding BackEnd ตรวจ..." -> "Coding BackEnd". */
export function taskType(name: string): string {
  const m = /^([A-Za-z0-9&/+.,\- ]+?)\s*(?=[฀-๿(])/.exec(name);
  const t = m?.[1].trim() ?? "";
  return t.length >= 3 && t.length <= 40 ? t : "อื่นๆ";
}

const tick = (s: string) => "`" + s + "`";

/** The #dashbord card (Discord embed). The sprint title is the one link, to the ClickUp list. */
export function buildOverview(i: OverviewInput): Embed {
  // Done % = finished / (open + finished); cancelled and unknown statuses are not counted
  const openNow = i.currentTasks.filter((t) => isOpen(t, i.openStatuses));
  const done = i.currentTasks.filter((t) => i.closedStatuses.includes(t.status)).length;
  const total = openNow.length + done;
  const donePct = pct(done, total);
  const len = i.sprintEnd - i.sprintStart + 1;
  const dayNo = Math.min(len, Math.max(1, i.today - i.sprintStart + 1));
  const timePct = i.sprintEnded ? 100 : pct(dayNo, len);
  const daysLeft = i.sprintEnd - i.today;
  const left = i.sprintEnded
    ? `สิ้นสุดแล้วเมื่อ ${dayToShort(i.sprintEnd)} (ยังไม่พบ Sprint ใหม่)`
    : daysLeft === 0
      ? "วันนี้วันสุดท้าย"
      : `เหลือ ${daysLeft} วัน`;
  const behind = timePct - donePct > BEHIND;

  const open = [...openNow, ...i.carryoverOpen];
  const overdue = open.filter((t) => t.due !== null && t.due < i.today);
  const unassigned = open.filter((t) => t.assigneeIds.length === 0);
  const overduePct = pct(overdue.length, open.length);
  const color = behind || overduePct >= 30 ? COLOR.red : overdue.length ? COLOR.yellow : COLOR.green;

  // Graph of every task in the sprint by status, cancelled ones included
  const counts = new Map<string, number>([...i.openStatuses, ...i.closedStatuses].map((s) => [s, 0]));
  for (const t of i.currentTasks) counts.set(t.status, (counts.get(t.status) ?? 0) + 1);
  const fields: NonNullable<Embed["fields"]> = [
    { name: `📈 งานแยกตามสถานะ · ทั้งหมด ${i.currentTasks.length} งาน`, value: statusChart([...counts]), inline: false },
  ];
  if (i.carryoverOpen.length) fields.push({ name: "↩️ ค้างจาก Sprint ก่อน", value: `**${i.carryoverOpen.length}** งาน`, inline: false });

  // Overdue, with the people who have the most (nicknames only, no mentions)
  const per = new Map<string, number>();
  for (const t of overdue) for (const n of t.assigneeNames) per.set(nickname(n), (per.get(nickname(n)) ?? 0) + 1);
  const top = [...per].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topText = top.length
    ? "มากสุด: " + top.slice(0, 5).map(([n, c]) => `${clean(n)} ${c}`).join(" · ") + (top.length > 5 ? ` · อีก ${top.length - 5} คน` : "")
    : overdue.length
      ? "ยังไม่มีคนรับ"
      : "ไม่มีงานเลยกำหนด 🎉";
  fields.push({ name: `🔴 เลยกำหนด ${overdue.length} งาน · ${overduePct}% ของงานที่ยังเปิด`, value: cut(topText, 1024), inline: false });

  // Unassigned, grouped by kind of work, first 3 tasks listed
  const byType = new Map<string, number>();
  for (const t of unassigned) byType.set(taskType(t.name), (byType.get(taskType(t.name)) ?? 0) + 1);
  const other = "อื่นๆ";
  const types = [...byType].sort((a, b) =>
    a[0] === other ? 1 : b[0] === other ? -1 : b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const lines = unassigned.slice(0, 3).map((t) => `• ${cut(clean(t.name), 80)}${t.carryover ? " ↩️" : ""}`);
  if (unassigned.length > 3) lines.push(`…และอีก ${unassigned.length - 3} งาน`);
  const unassignedText = unassigned.length
    ? [types.map(([k, c]) => `${clean(k)} ×${c}`).join(" · "), ...lines].join("\n")
    : "ทุกงานมีคนรับแล้ว 👍";
  fields.push({
    name: `🙋 ยังไม่มีคนรับ ${unassigned.length} งาน · ${pct(unassigned.length, open.length)}% ของงานที่ยังเปิด`,
    value: cut(unassignedText, 1024),
    inline: false,
  });

  const p = dayToParts(i.today);
  return {
    author: { name: `📊 ภาพรวมประจำวัน · ${TH_DAY[p.weekday]} ${p.day} ${TH_MONTH[p.month - 1]}` },
    title: cut(i.sprintName, 256),
    url: i.link,
    color,
    description: [
      `${tick("งานเสร็จ")} ${tick(bar(donePct))} **${donePct}%** (${done}/${total})`,
      `${tick("เวลาผ่าน")} ${tick(bar(timePct))} **${timePct}%** (วันที่ ${dayNo}/${len}) · ${left} · ${behind ? "⚠️ ช้ากว่าเวลา" : "✅ ทันเวลา"}`,
    ].join("\n"),
    fields: fields.slice(0, 25),
    footer: { text: "กราฟนับงานใน Sprint นี้ · cancel ไม่นับใน % งานเสร็จ · ↩️ = ค้างจาก Sprint ก่อน · กดชื่อ Sprint เพื่อเปิด ClickUp" },
  };
}

const GROUP_TITLE: Record<Group, string> = {
  overdue: "🔴 เลยกำหนด",
  today: "🟠 ครบวันนี้",
  upcoming: "🟡 กำลังจะถึง",
  nodue: "⚪ ไม่มี due date",
};

/** Lines that fit one embed field (1024 chars), then "…และอีก N งาน". */
function fieldValue(lines: string[]): string {
  const out: string[] = [];
  let len = 0;
  for (let k = 0; k < lines.length; k++) {
    const more = lines.length - k - 1;
    const reserve = more ? 30 : 0;
    if (len + lines[k].length + 1 + reserve > 1024) {
      out.push(`…และอีก ${lines.length - k} งาน`);
      break;
    }
    out.push(lines[k]);
    len += lines[k].length + 1;
  }
  return out.join("\n");
}

export interface MemberMessage {
  content: string; // the role mention lives outside the card, so it really pings
  embeds: Embed[];
}

/** Returns null when the person has no open tasks (no message is sent then). */
export function buildMemberMessage(p: {
  roleId: string;
  clickupName: string;
  sprintName: string;
  tasks: TaskView[]; // open tasks assigned to this person
  today: number;
  link: string;
}): MemberMessage | null {
  if (!p.tasks.length) return null;
  const g = groupTasks(p.tasks, p.today);
  const line = (t: TaskView) => {
    const date = t.due !== null ? `${tick(dayToShort(t.due))} ` : "";
    const status = t.status && t.status !== "to do" ? ` · *${t.status}*` : "";
    return `${date}${cut(clean(t.name), 120)}${status}${t.carryover ? " ↩️" : ""}`;
  };
  const fields = (Object.keys(GROUP_TITLE) as Group[])
    .filter((k) => g[k].length)
    .map((k) => ({ name: `${GROUP_TITLE[k]} (${g[k].length})`, value: fieldValue(g[k].map(line)), inline: false }));

  // Keep the whole card under Discord's 6000-character limit
  while (fields.length > 1 && JSON.stringify(fields).length > 5200) fields.pop();

  const color = g.overdue.length ? 0xf23f43 : g.today.length ? 0xf0b232 : 0x23a55a;
  const overdueText = g.overdue.length ? ` · เลยกำหนด **${g.overdue.length}**` : "";
  return {
    content: `<@&${p.roleId}> มีงานค้าง **${p.tasks.length}** งาน${overdueText}`,
    embeds: [
      {
        title: cut(`งานของ ${nickname(p.clickupName)} · ${p.sprintName}`, 256),
        url: p.link,
        color,
        fields,
        footer: {
          text: `สถานะ to do ไม่แสดง (แสดงเฉพาะสถานะอื่น)${p.tasks.some((t) => t.carryover) ? " · ↩️ = ค้างจาก Sprint ก่อน" : ""}`,
        },
      },
    ],
  };
}
