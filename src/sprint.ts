// Pure logic: find the sprint, pick open tasks, group them. No network calls here.
import type { CuList, CuTask } from "./clickup";
import { bkkDay, dayOf, dayToParts } from "./dates";

export interface SprintList extends CuList {
  start: number; // Bangkok day number
  end: number;
}

const RANGE = /\(\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*-\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\)/;

/**
 * Parse "Sprint#1 2 (11/21 - 11/27)" -> start/end day numbers.
 * The name has no year, so the year is the one that puts the start closest to today.
 */
export function parseListRange(name: string, today: number): { start: number; end: number } | null {
  const m = RANGE.exec(name);
  if (!m) return null;
  const [sm, sd, em, ed] = m.slice(1).map(Number);
  if (!valid(sm, sd) || !valid(em, ed)) return null;
  const y = dayToParts(today).year;
  let best: { start: number; end: number } | null = null;
  for (const year of [y - 1, y, y + 1]) {
    const start = dayOf(year, sm, sd);
    let end = dayOf(year, em, ed);
    if (end < start) end = dayOf(year + 1, em, ed); // range crosses new year (12/28 - 1/3)
    if (!best || Math.abs(start - today) < Math.abs(best.start - today)) best = { start, end };
  }
  return best;
}

const valid = (m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31;

export interface SprintPick {
  current: SprintList;
  /** true when no list covers today and the latest started sprint is used instead */
  ended: boolean;
  /** earlier sprints in the same folder (Cycle), for carryover tasks */
  earlier: SprintList[];
}

export function pickSprint(lists: CuList[], today: number): SprintPick | null {
  const dated: SprintList[] = [];
  for (const l of lists) {
    const r = parseListRange(l.name, today);
    if (r) dated.push({ ...l, ...r });
  }
  const covering = dated.filter((l) => l.start <= today && today <= l.end).sort((a, b) => b.start - a.start);
  let current = covering[0];
  let ended = false;
  if (!current) {
    // e.g. a weekend between sprints: keep using the most recent sprint that already started
    const started = dated.filter((l) => l.start <= today).sort((a, b) => b.start - a.start);
    current = started[0];
    ended = true;
  }
  if (!current) return null;
  const earlier = dated
    .filter((l) => l.id !== current.id && l.folderId === current.folderId && l.start < current.start)
    .sort((a, b) => a.start - b.start);
  return { current, ended, earlier };
}

export type Group = "overdue" | "today" | "upcoming" | "nodue";

export interface TaskView {
  id: string;
  name: string;
  status: string; // lower case
  assigneeIds: string[];
  assigneeNames: string[]; // ClickUp usernames, same order as assigneeIds
  due: number | null; // Bangkok day number
  carryover: boolean; // from an earlier sprint list
  listName: string;
}

export function toView(t: CuTask, listName: string, carryover: boolean): TaskView {
  return {
    id: t.id,
    name: t.name,
    status: (t.status?.status ?? "").toLowerCase().trim(),
    assigneeIds: (t.assignees ?? []).map((a) => String(a.id)),
    assigneeNames: (t.assignees ?? []).map((a) => a.username?.trim() || a.email || String(a.id)),
    due: t.due_date ? bkkDay(Number(t.due_date)) : null,
    carryover,
    listName,
  };
}

/**
 * Open = not one of the closed statuses. A status that is neither open nor closed
 * (someone added a new one in ClickUp) still counts as open, so no task is missed.
 */
export function isOpen(t: TaskView, closed: string[]): boolean {
  return !closed.includes(t.status);
}

export function groupOf(t: TaskView, today: number): Group {
  if (t.due === null) return "nodue";
  if (t.due < today) return "overdue";
  if (t.due === today) return "today";
  return "upcoming";
}

export function groupTasks(tasks: TaskView[], today: number): Record<Group, TaskView[]> {
  const g: Record<Group, TaskView[]> = { overdue: [], today: [], upcoming: [], nodue: [] };
  for (const t of tasks) g[groupOf(t, today)].push(t);
  g.overdue.sort((a, b) => a.due! - b.due!);
  g.upcoming.sort((a, b) => a.due! - b.due!);
  return g;
}
