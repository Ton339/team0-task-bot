// The 09:00 job: overview to #dashbord, then one message per linked ClickUp user to #member-task-tacking.
import { ClickUp, listUrl } from "./clickup";
import { bkkDay, dayToIso } from "./dates";
import { Discord } from "./discord";
import { readConfig, type Env } from "./env";
import { ensureChannels, ensureRole } from "./guild";
import { buildMemberMessage, buildOverview } from "./messages";
import { isOpen, pickSprint, toView, type TaskView } from "./sprint";
import { Store, type LinkRow } from "./store";

export interface RunResult {
  ran: boolean; // false = already sent today, nothing done
  ok: boolean; // false = the run failed (it can be retried)
  summary: string; // parts joined with " | "
  sent: number; // messages posted in this run
}

export async function runDaily(env: Env, now = Date.now()): Promise<RunResult> {
  const cfg = readConfig(env);
  const store = new Store(env.DB);
  const today = bkkDay(now);
  const date = dayToIso(today);

  if (!(await store.startRun(date))) {
    return { ran: false, ok: true, sent: 0, summary: `วันนี้ (${date}) ส่งไปแล้วหรือกำลังส่งอยู่ ไม่ส่งซ้ำ` };
  }

  try {
    const { summary, sent } = await doRun(env, store, cfg, today, date);
    await store.finishRun(date, "done", summary);
    return { ran: true, ok: true, sent, summary };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("daily run failed", msg);
    await store.finishRun(date, "failed", msg);
    return { ran: true, ok: false, sent: 0, summary: msg };
  }
}

async function doRun(env: Env, store: Store, cfg: ReturnType<typeof readConfig>, today: number, date: string): Promise<{ summary: string; sent: number }> {
  const discord = new Discord(env.DISCORD_TOKEN);
  const clickup = new ClickUp(env.CLICKUP_API_TOKEN);
  const guildId = env.DISCORD_GUILD_ID;

  // 1) ClickUp (read only)
  const lists = await clickup.lists(env.CLICKUP_SPACE_ID);
  const pick = pickSprint(lists, today);
  // A failed run, so /remind-now can try again once the list exists
  if (!pick) throw new Error("ไม่พบ List ที่มีช่วงวันที่ในชื่อ เช่น (11/21 - 11/27) ใน Space นี้");

  const subtasks = cfg.includeSubtasks;
  const [currentRaw, ...earlierRaw] = await Promise.all([
    clickup.tasks(pick.current.id, { includeClosed: true, subtasks }),
    ...pick.earlier.map((l) => clickup.tasks(l.id, { includeClosed: false, subtasks })),
  ]);
  const currentTasks = currentRaw.map((t) => toView(t, pick.current.name, false));
  const carryoverOpen = earlierRaw
    .flatMap((tasks, i) => tasks.map((t) => toView(t, pick.earlier[i].name, true)))
    .filter((t) => isOpen(t, cfg.closedStatuses));
  const openTasks: TaskView[] = dedupe([...currentTasks.filter((t) => isOpen(t, cfg.closedStatuses)), ...carryoverOpen]);
  const link = listUrl(env.CLICKUP_TEAM_ID, pick.current.id);

  // 2) Discord channels (created once, reused, recreated if deleted)
  const ch = await ensureChannels(discord, store, guildId, cfg);
  const sent = await store.sentToday(date);
  const log: string[] = [`Sprint: ${pick.current.name}`, `งานเปิด: ${openTasks.length}`];

  // 3) Overview
  if (!sent.has("dashboard")) {
    const embed = buildOverview({
      sprintName: pick.current.name,
      sprintStart: pick.current.start,
      sprintEnd: pick.current.end,
      sprintEnded: pick.ended,
      today,
      currentTasks,
      carryoverOpen,
      statusOrder: [...cfg.openStatuses, ...cfg.closedStatuses],
      closedStatuses: cfg.closedStatuses,
      link,
    });
    await discord.send(ch.dashboardId, { embeds: [embed] }, { parse: [] }, true); // no pings, sent silently
    await store.markSent(date, "dashboard");
    log.push("ภาพรวม: ส่งแล้ว");
  }

  // 4) Per person: one message per linked ClickUp user, tagging only that user's role
  const links = await store.links();
  const byUser = new Map<string, LinkRow[]>();
  for (const l of links) byUser.set(l.clickup_user_id, [...(byUser.get(l.clickup_user_id) ?? []), l]);

  const roles = byUser.size ? await discord.roles(guildId) : [];
  let sentCount = 0;
  for (const [cuId, rows] of byUser) {
    const target = `user:${cuId}`;
    if (sent.has(target)) continue; // never tag the same role twice in a day

    const mine = openTasks.filter((t) => t.assigneeIds.includes(cuId));
    if (!mine.length) continue;

    // Role could have been deleted by hand: recreate it and give it back to the linked people
    const { role, created } = await ensureRole(discord, guildId, rows[0].clickup_username, rows[0].role_id, roles);
    if (role.id !== rows[0].role_id) {
      await store.updateRoleId(cuId, role.id);
      if (created) for (const r of rows) await discord.addRole(guildId, r.discord_user_id, role.id).catch(() => {});
    }

    const msg = buildMemberMessage({ roleId: role.id, clickupName: rows[0].clickup_username, sprintName: pick.current.name, tasks: mine, today, link });
    if (!msg) continue;
    await discord.send(ch.memberId, msg, { parse: [], roles: [role.id] }); // only this role can be pinged
    await store.markSent(date, target);
    sentCount++;
  }
  log.push(`รายคน: ส่ง ${sentCount} ข้อความ`);
  return { summary: log.join(" | "), sent: sentCount + (log.includes("ภาพรวม: ส่งแล้ว") ? 1 : 0) };
}

function dedupe(tasks: TaskView[]): TaskView[] {
  const seen = new Set<string>();
  return tasks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}
