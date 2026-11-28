// Minimal Discord REST client (plain fetch, no gateway connection needed).
const API = "https://discord.com/api/v10";

export const PERM = {
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_ROLES: 1n << 28n,
};

export const ChannelType = { GUILD_TEXT: 0, GUILD_CATEGORY: 4 } as const;

export interface DChannel {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
}

export interface DRole {
  id: string;
  name: string;
  mentionable: boolean;
}

export interface AllowedMentions {
  parse: ("users" | "roles" | "everyone")[];
  roles?: string[];
  users?: string[];
}

export interface Embed {
  title?: string;
  url?: string;
  description?: string;
  color?: number;
  author?: { name: string };
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
}

export class Discord {
  constructor(private token: string) {}

  async request<T = unknown>(method: string, path: string, body?: unknown, reason?: string): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const headers: Record<string, string> = { Authorization: `Bot ${this.token}` };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (reason) headers["X-Audit-Log-Reason"] = encodeURIComponent(reason);
      const res = await fetch(API + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 429) {
        const data = (await res.json().catch(() => ({}))) as { retry_after?: number };
        await sleep(Math.ceil((data.retry_after ?? 1) * 1000) + 100);
        continue;
      }
      if (!res.ok) throw new DiscordError(method, path, res.status, await res.text());
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    }
    throw new Error(`Discord ${method} ${path}: still rate limited after retries`);
  }

  channels(guildId: string) {
    return this.request<DChannel[]>("GET", `/guilds/${guildId}/channels`);
  }
  createChannel(guildId: string, body: { name: string; type: number; parent_id?: string }) {
    return this.request<DChannel>("POST", `/guilds/${guildId}/channels`, body, "Task tracking bot setup");
  }
  roles(guildId: string) {
    return this.request<DRole[]>("GET", `/guilds/${guildId}/roles`);
  }
  createRole(guildId: string, name: string) {
    return this.request<DRole>(
      "POST",
      `/guilds/${guildId}/roles`,
      { name, mentionable: true, permissions: "0" },
      "Role for ClickUp user",
    );
  }
  makeMentionable(guildId: string, roleId: string) {
    return this.request<DRole>("PATCH", `/guilds/${guildId}/roles/${roleId}`, { mentionable: true }, "Role must be mentionable");
  }
  addRole(guildId: string, userId: string, roleId: string) {
    return this.request("PUT", `/guilds/${guildId}/members/${userId}/roles/${roleId}`, undefined, "/link");
  }
  removeRole(guildId: string, userId: string, roleId: string) {
    return this.request("DELETE", `/guilds/${guildId}/members/${userId}/roles/${roleId}`, undefined, "/unlink");
  }
  /** silent = like @silent: no push/desktop notification for anyone (flag SUPPRESS_NOTIFICATIONS). */
  member(guildId: string, userId: string) {
    return this.request<{ nick?: string | null; user: { username: string; global_name?: string | null } }>("GET", `/guilds/${guildId}/members/${userId}`);
  }
  send(channelId: string, content: string | { content?: string; embeds?: Embed[] }, allowed: AllowedMentions, silent = false) {
    return this.request("POST", `/channels/${channelId}/messages`, {
      ...(typeof content === "string" ? { content } : content),
      allowed_mentions: allowed,
      ...(silent ? { flags: 4096 } : {}),
    });
  }
}

export class DiscordError extends Error {
  constructor(public method: string, public path: string, public status: number, public body: string) {
    super(`Discord ${method} ${path} -> ${status} ${body}`);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Replace the deferred "thinking…" reply of an interaction. Mentions in replies never ping anyone. */
export async function editInteractionReply(
  applicationId: string,
  token: string,
  reply: { content?: string; embeds: Embed[] },
): Promise<void> {
  const res = await fetch(`${API}/webhooks/${applicationId}/${token}/messages/@original`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: reply.content ?? "", embeds: reply.embeds, allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) console.error("edit reply failed", res.status, await res.text());
}

/** Verify an interaction request signature (Ed25519). */
export async function verifyDiscordRequest(req: Request, publicKey: string, body: string): Promise<boolean> {
  const sig = req.headers.get("X-Signature-Ed25519");
  const ts = req.headers.get("X-Signature-Timestamp");
  if (!sig || !ts) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + body));
  } catch {
    return false;
  }
}

function hex(s: string): Uint8Array {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}
