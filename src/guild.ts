// Make sure the category, channels and roles exist in the Discord server.
import type { Config } from "./env";
import { ChannelType, type Discord, type DChannel, type DRole } from "./discord";
import type { Store } from "./store";

export interface Channels {
  categoryId: string;
  dashboardId: string;
  memberId: string;
}

/**
 * Find the category "Task tacking" and its two text channels. Reuse what exists
 * (by saved id first, then by name); create only what is missing, e.g. after it was deleted.
 */
export async function ensureChannels(discord: Discord, store: Store, guildId: string, cfg: Config): Promise<Channels> {
  const [all, saved] = await Promise.all([discord.channels(guildId), store.getSettings()]);
  const byId = (id: string | undefined, type: number) => all.find((c) => c.id === id && c.type === type);
  const byName = (name: string, type: number, parent?: string) =>
    all.find((c) => c.type === type && c.name.toLowerCase() === name.toLowerCase() && (parent === undefined || c.parent_id === parent));

  let category: DChannel | undefined =
    byId(saved.category_id, ChannelType.GUILD_CATEGORY) ?? byName(cfg.categoryName, ChannelType.GUILD_CATEGORY);
  if (!category) category = await discord.createChannel(guildId, { name: cfg.categoryName, type: ChannelType.GUILD_CATEGORY });

  const text = async (savedId: string | undefined, name: string) => {
    const found = byId(savedId, ChannelType.GUILD_TEXT) ?? byName(name, ChannelType.GUILD_TEXT, category!.id);
    return found ?? (await discord.createChannel(guildId, { name, type: ChannelType.GUILD_TEXT, parent_id: category!.id }));
  };
  const dashboard = await text(saved.dashboard_channel_id, cfg.dashboardChannelName);
  const member = await text(saved.member_channel_id, cfg.memberChannelName);

  const result = { categoryId: category.id, dashboardId: dashboard.id, memberId: member.id };
  if (saved.category_id !== result.categoryId || saved.dashboard_channel_id !== result.dashboardId || saved.member_channel_id !== result.memberId) {
    await store.setSettings({
      category_id: result.categoryId,
      dashboard_channel_id: result.dashboardId,
      member_channel_id: result.memberId,
    });
  }
  return result;
}

/** Role named exactly like the ClickUp username. Reuse by id, then by name, else create (mentionable). */
export async function ensureRole(
  discord: Discord,
  guildId: string,
  name: string,
  knownId: string | undefined,
  roles?: DRole[],
): Promise<{ role: DRole; created: boolean }> {
  const list = roles ?? (await discord.roles(guildId));
  const found = list.find((r) => r.id === knownId) ?? list.find((r) => r.name === name);
  if (found) {
    if (!found.mentionable) found.mentionable = (await discord.makeMentionable(guildId, found.id)).mentionable;
    return { role: found, created: false };
  }
  const role = await discord.createRole(guildId, name.slice(0, 100));
  list.push(role);
  return { role, created: true };
}
