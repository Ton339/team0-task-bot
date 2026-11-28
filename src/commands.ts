// Slash command definitions and handlers.
import { ClickUp, displayName } from "./clickup";
import { Discord, DiscordError, PERM } from "./discord";
import type { Env } from "./env";
import { ensureRole } from "./guild";
import { runDaily } from "./daily";
import { botPermissionCard, errorCard, infoCard, linkCard, linksCard, noPermissionCard, remindNowCard, unexpectedErrorCard, unlinkCard, type Reply } from "./cards";
import { Store } from "./store";

const MANAGE_ROLES = String(PERM.MANAGE_ROLES);

/** Registered by scripts/register-commands.mjs (kept here as the single source of truth). */
export const COMMANDS = [
  {
    name: "link",
    description: "จับคู่ user ClickUp กับสมาชิก Discord (สร้างยศชื่อเดียวกับ ClickUp แล้วใส่ให้)",
    default_member_permissions: MANAGE_ROLES,
    dm_permission: false,
    options: [
      { type: 3, name: "clickup_user", description: "user ใน ClickUp", required: true, autocomplete: true },
      { type: 6, name: "discord_user", description: "สมาชิกใน Discord", required: true },
    ],
  },
  {
    name: "unlink",
    description: "ยกเลิกการจับคู่ user ClickUp กับสมาชิก Discord (ถอดยศออก)",
    default_member_permissions: MANAGE_ROLES,
    dm_permission: false,
    options: [
      { type: 3, name: "clickup_user", description: "user ใน ClickUp ที่จับคู่ไว้", required: true, autocomplete: true },
      { type: 6, name: "discord_user", description: "สมาชิกใน Discord", required: true },
    ],
  },
  {
    name: "links",
    description: "ดูรายการจับคู่ ClickUp กับ Discord ทั้งหมด",
    default_member_permissions: MANAGE_ROLES,
    dm_permission: false,
  },
  {
    name: "remind-now",
    description: "ส่งข้อความเตือนของวันนี้ทันที (ถ้าวันนี้ส่งไปแล้วจะไม่ส่งซ้ำ)",
    default_member_permissions: MANAGE_ROLES,
    dm_permission: false,
  },
];

// Discord interaction shapes we use
export interface Interaction {
  type: number;
  token: string;
  guild_id?: string;
  member?: { permissions?: string; user?: { id: string } };
  data?: {
    name: string;
    options?: { name: string; value: string; focused?: boolean }[];
    resolved?: { users?: Record<string, { id: string; username: string; bot?: boolean }> };
  };
}

export function canManageRoles(i: Interaction): boolean {
  const p = BigInt(i.member?.permissions ?? "0");
  return (p & PERM.MANAGE_ROLES) !== 0n || (p & PERM.ADMINISTRATOR) !== 0n;
}

const opt = (i: Interaction, name: string) => i.data?.options?.find((o) => o.name === name)?.value;

/** Autocomplete for clickup_user: up to 25 matching names. */
export async function autocomplete(env: Env, i: Interaction): Promise<{ name: string; value: string }[]> {
  const focused = i.data?.options?.find((o) => o.focused);
  const q = String(focused?.value ?? "").toLowerCase();
  let choices: { name: string; value: string }[];
  if (i.data?.name === "unlink") {
    const seen = new Map<string, string>();
    for (const l of await new Store(env.DB).links()) seen.set(l.clickup_user_id, l.clickup_username);
    choices = [...seen].map(([value, name]) => ({ name, value }));
  } else {
    const members = await new ClickUp(env.CLICKUP_API_TOKEN).members(env.CLICKUP_TEAM_ID);
    choices = members.map((u) => ({ name: displayName(u) + (u.email ? ` (${u.email})` : ""), value: String(u.id) }));
  }
  return choices
    .filter((c) => c.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 25)
    .map((c) => ({ name: c.name.slice(0, 100), value: c.value }));
}

/** Runs after the deferred reply; the returned card replaces "Bot is thinking…". */
export async function runCommand(env: Env, i: Interaction): Promise<Reply> {
  if (!canManageRoles(i)) return noPermissionCard();
  try {
    switch (i.data?.name) {
      case "link":
        return await link(env, i);
      case "unlink":
        return await unlink(env, i);
      case "links":
        return await listLinks(env);
      case "remind-now":
        return remindNowCard(await runDaily(env));
      default:
        return errorCard("ไม่รู้จักคำสั่งนี้", `\`/${i.data?.name ?? "?"}\``);
    }
  } catch (err) {
    console.error("command failed", err);
    if (err instanceof DiscordError && err.status === 403) return botPermissionCard();
    return unexpectedErrorCard(err);
  }
}

async function link(env: Env, i: Interaction): Promise<Reply> {
  const cuId = String(opt(i, "clickup_user") ?? "");
  const dId = String(opt(i, "discord_user") ?? "");
  const dUser = i.data?.resolved?.users?.[dId];
  if (dUser?.bot) return errorCard("จับคู่กับบอทไม่ได้", "เลือกสมาชิกที่เป็นคน");

  const members = await new ClickUp(env.CLICKUP_API_TOKEN).members(env.CLICKUP_TEAM_ID);
  const cu = members.find((u) => String(u.id) === cuId);
  if (!cu) return errorCard("ไม่พบ user นี้ใน ClickUp", "กรุณาเลือกจากรายชื่อที่ขึ้นมาให้ ห้ามพิมพ์ชื่อเอง");
  const name = displayName(cu);

  const discord = new Discord(env.DISCORD_TOKEN);
  const store = new Store(env.DB);
  const existing = (await store.links()).find((l) => l.clickup_user_id === cuId);
  const { role, created } = await ensureRole(discord, env.DISCORD_GUILD_ID, name, existing?.role_id);
  await discord.addRole(env.DISCORD_GUILD_ID, dId, role.id);
  await store.addLink({ clickup_user_id: cuId, clickup_username: name, discord_user_id: dId, role_id: role.id });
  if (existing && existing.role_id !== role.id) await store.updateRoleId(cuId, role.id);

  return linkCard({ clickupName: name, discordUserId: dId, roleId: role.id, createdRole: created });
}

async function unlink(env: Env, i: Interaction): Promise<Reply> {
  const cuId = String(opt(i, "clickup_user") ?? "");
  const dId = String(opt(i, "discord_user") ?? "");
  const row = await new Store(env.DB).removeLink(cuId, dId);
  if (!row) return infoCard("ไม่พบการจับคู่นี้", "ดูการจับคู่ทั้งหมดได้ด้วย `/links`");
  await new Discord(env.DISCORD_TOKEN).removeRole(env.DISCORD_GUILD_ID, dId, row.role_id).catch((e) => {
    if (!(e instanceof DiscordError && e.status === 404)) throw e; // member or role already gone
  });
  return unlinkCard({ clickupName: row.clickup_username, discordUserId: dId, roleId: row.role_id });
}

async function listLinks(env: Env): Promise<Reply> {
  const links = await new Store(env.DB).links();
  if (!links.length) return linksCard([], new Map());
  const discord = new Discord(env.DISCORD_TOKEN);
  const ids = [...new Set(links.map((l) => l.discord_user_id))];
  const [names, clickupCount] = await Promise.all([
    Promise.all(
      ids.map(async (id): Promise<[string, string | null | undefined]> => {
        try {
          const m = await discord.member(env.DISCORD_GUILD_ID, id);
          return [id, m.nick || m.user.global_name || m.user.username];
        } catch (e) {
          // 404 = no longer in the server; anything else = unknown, shown as "?"
          return [id, e instanceof DiscordError && e.status === 404 ? null : undefined];
        }
      }),
    ),
    new ClickUp(env.CLICKUP_API_TOKEN)
      .members(env.CLICKUP_TEAM_ID)
      .then((m) => m.length)
      .catch(() => undefined),
  ]);
  const nameMap = new Map<string, string | null>();
  for (const [id, n] of names) if (n !== undefined) nameMap.set(id, n);
  return linksCard(
    links.map((l) => ({ clickupUserId: l.clickup_user_id, clickupName: l.clickup_username, discordUserId: l.discord_user_id })),
    nameMap,
    clickupCount,
  );
}
