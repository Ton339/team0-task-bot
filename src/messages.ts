// Pure message builders (Thai). Each message has exactly one link: the sprint list, at the end.
import { dayToParts, dayToShort } from "./dates";
import type { Embed } from "./discord";
import { groupTasks, isOpen, type Group, type TaskView } from "./sprint";

const LIMIT = 2000;

/** Stop names from breaking formatting or creating links/mentions. */
export function clean(s: string): string {
  return s
    .replace(/[\r\n]+/g, " ")
    .replace(/https?:\/\//gi, "")
    .replace(/([\\*_~`|<@])/g, "\\$1")
    .slice(0, 150);
}

/** Join lines; when too long, drop list items and say how many were left out. */
function fit(head: string[], sections: { title: string; items: string[] }[], tail: string[]): string {
  const render = (maxPer: number) => {
    const out = [...head];
    for (const s of sections) {
      if (!s.items.length) continue;
      out.push("", s.title);
      const shown = s.items.slice(0, maxPer);
      out.push(...shown);
      if (s.items.length > shown.length) out.push(`…และอีก ${s.items.length - shown.length} งาน`);
    }
    out.push(...tail);
    return out.join("\n");
  };
  let maxPer = Math.max(1, ...sections.map((s) => s.items.length));
  let text = render(maxPer);
  while (text.length > LIMIT && maxPer > 1) text = render(--maxPer);
  return text.length > LIMIT ? text.slice(0, LIMIT - 1) + "…" : text;
}

export interface OverviewInput {
  sprintName: string;
  sprintStart: number;
  sprintEnd: number;
  sprintEnded: boolean;
  today: number;
  currentTasks: TaskView[]; // every task in the current sprint list, closed included
  carryoverOpen: TaskView[]; // open tasks from earlier lists in the same Cycle
  statusOrder: string[];
  closedStatuses: string[];
  link: string;
}

const COLOR = { red: 0xf23f43, yellow: 0xf0b232, green: 0x23a55a };
const STATUS_ICON: Record<string, string> = { "to do": "📋", "in progress": "🔨", fix: "🛠️", deliver: "📦", complete: "✅" };
const TH_DAY = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** Done lagging time elapsed by more than this many percentage points = behind schedule. */
const BEHIND = 15;

export const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
export const bar = (p: number) => {
  const n = Math.max(0, Math.min(10, Math.round(p / 10)));
  return "▰".repeat(n) + "▱".repeat(10 - n);
};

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

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const tick = (s: string) => "`" + s + "`";

/** The #dashbord card (Discord embed). The sprint title is the one link, to the ClickUp list. */
export function buildOverview(i: OverviewInput): Embed {
  const total = i.currentTasks.length;
  const done = i.currentTasks.filter((t) => !isOpen(t, i.closedStatuses)).length;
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

  const open = [...i.currentTasks.filter((t) => isOpen(t, i.closedStatuses)), ...i.carryoverOpen];
  const overdue = open.filter((t) => t.due !== null && t.due < i.today);
  const unassigned = open.filter((t) => t.assigneeIds.length === 0);
  const overduePct = pct(overdue.length, open.length);
  const color = behind || overduePct >= 30 ? COLOR.red : overdue.length ? COLOR.yellow : COLOR.green;

  // One small box per status: count and % of all tasks in this sprint
  const counts = new Map<string, number>();
  for (const t of i.currentTasks) counts.set(t.status, (counts.get(t.status) ?? 0) + 1);
  const order = [...i.statusOrder, ...[...counts.keys()].filter((s) => !i.statusOrder.includes(s)).sort()];
  const fields: NonNullable<Embed["fields"]> = order.map((s) => ({
    name: cut(`${STATUS_ICON[s] ?? "▫️"} ${s || "-"}`, 256),
    value: `**${counts.get(s) ?? 0}** · ${pct(counts.get(s) ?? 0, total)}%`,
    inline: true,
  }));
  if (i.carryoverOpen.length) fields.push({ name: "↩️ ค้างจาก Sprint ก่อน", value: `**${i.carryoverOpen.length}** งาน`, inline: true });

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
    footer: { text: "% สถานะคิดจากงานใน Sprint นี้ · ↩️ = ค้างจาก Sprint ก่อน · กดชื่อ Sprint เพื่อเปิด ClickUp" },
  };
}

const GROUP_TITLE: Record<Group, string> = {
  overdue: "🔴 **เลยกำหนด**",
  today: "🟠 **ครบวันนี้**",
  upcoming: "🟡 **กำลังจะถึง**",
  nodue: "⚪ **ไม่มี due date**",
};

/** Returns null when the person has no open tasks (no message is sent then). */
export function buildMemberMessage(p: {
  roleId: string;
  clickupName: string;
  tasks: TaskView[]; // open tasks assigned to this person
  today: number;
  link: string;
}): string | null {
  if (!p.tasks.length) return null;
  const g = groupTasks(p.tasks, p.today);
  const line = (t: TaskView) => {
    let due = "";
    if (t.due !== null) {
      const diff = t.due - p.today;
      due = diff < 0 ? ` — ครบ ${dayToShort(t.due)} (เลยมา ${-diff} วัน)` : diff === 0 ? "" : ` — ครบ ${dayToShort(t.due)} (อีก ${diff} วัน)`;
    }
    return `• ${clean(t.name)} \`${t.status}\`${due}${t.carryover ? " ↩️" : ""}`;
  };
  const sections = (Object.keys(GROUP_TITLE) as Group[]).map((k) => ({
    title: `${GROUP_TITLE[k]} (${g[k].length})`,
    items: g[k].map(line),
  }));
  const head = [`<@&${p.roleId}> งานค้างของ **${clean(p.clickupName)}** ${p.tasks.length} งาน`];
  const tail = ["", ...(p.tasks.some((t) => t.carryover) ? ["↩️ = ค้างจาก Sprint ก่อน"] : []), `🔗 <${p.link}>`];
  return fit(head, sections, tail);
}
