// Pure card (Discord embed) builders for every reply the bot sends to a command.
// No network calls here, so each card can be unit tested.
import type { Embed } from "./discord";
import { clean, cut, nickname } from "./messages";

/** What a command handler returns; becomes the body of the reply message. */
export interface Reply {
  content?: string;
  embeds: Embed[];
}

export const COLOR = {
  red: 0xf23f43,
  yellow: 0xf0b232,
  green: 0x23a55a,
  blue: 0x5865f2,
  grey: 0x80848e,
} as const;

// Discord embed limits
export const LIMIT = { title: 256, description: 4096, fieldName: 256, fieldValue: 1024, fields: 25, footer: 2048, total: 6000 };

export { cut };

function card(color: number, title: string, description?: string, extra: Partial<Embed> = {}): Reply {
  const e: Embed = { color, title: cut(title, LIMIT.title), ...extra };
  if (description) e.description = cut(description, LIMIT.description);
  return { embeds: [e] };
}

export const successCard = (title: string, description?: string, extra?: Partial<Embed>) =>
  card(COLOR.green, `✅ ${title}`, description, extra);
export const infoCard = (title: string, description?: string, extra?: Partial<Embed>) =>
  card(COLOR.blue, `ℹ️ ${title}`, description, extra);
export const errorCard = (title: string, description?: string, extra?: Partial<Embed>) =>
  card(COLOR.red, `❌ ${title}`, description, extra);

/** Number of characters Discord counts toward the 6000 limit of one embed. */
export function embedSize(e: Embed): number {
  return (
    (e.title?.length ?? 0) +
    (e.description?.length ?? 0) +
    (e.author?.name.length ?? 0) +
    (e.footer?.text.length ?? 0) +
    (e.fields ?? []).reduce((n, f) => n + f.name.length + f.value.length, 0)
  );
}

// ---------- /link and /unlink ----------

export function linkCard(p: { clickupName: string; discordUserId: string; roleId: string; createdRole: boolean }): Reply {
  return successCard("จับคู่สำเร็จ", undefined, {
    fields: [
      { name: "ClickUp", value: cut(clean(p.clickupName), LIMIT.fieldValue), inline: true },
      { name: "Discord", value: `<@${p.discordUserId}>`, inline: true },
      { name: p.createdRole ? "ยศ (สร้างใหม่)" : "ยศ", value: `<@&${p.roleId}>`, inline: true },
    ],
    footer: { text: "บอทจะแท็กยศนี้ในข้อความเตือนรายคนทุกวันทำงาน 9 โมง" },
  });
}

export function unlinkCard(p: { clickupName: string; discordUserId: string; roleId: string }): Reply {
  return successCard("ยกเลิกการจับคู่แล้ว", undefined, {
    fields: [
      { name: "ClickUp", value: cut(clean(p.clickupName), LIMIT.fieldValue), inline: true },
      { name: "Discord", value: `<@${p.discordUserId}>`, inline: true },
      { name: "ถอดยศ", value: `<@&${p.roleId}>`, inline: true },
    ],
    footer: { text: "ยศยังอยู่ในเซิร์ฟเวอร์ ลบเองได้ถ้าไม่ใช้แล้ว" },
  });
}

// ---------- /links ----------

const GROUPS: [string, string[]][] = [
  ["Team Leader", ["TL"]],
  ["Development", ["DM", "DE"]],
  ["Quality", ["QM", "QE"]],
  ["Support", ["SE"]],
];
export const OTHER_GROUP = "อื่นๆ";

/** Team group from the ClickUp name prefix: "QE ธีรดนย์ ... (เต้ย)" -> "Quality". */
export function teamGroup(clickupName: string): string {
  const prefix = clickupName.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  return GROUPS.find(([, ps]) => ps.includes(prefix))?.[0] ?? OTHER_GROUP;
}

/** "QE ธีรดนย์ พันธุฤทธิ์ (เต้ย)" -> "QE เต้ย"; names without a nickname stay as they are. */
export function shortName(clickupName: string): string {
  const name = clickupName.trim();
  const nick = nickname(name);
  const prefix = name.split(/\s+/)[0];
  if (teamGroup(name) !== OTHER_GROUP && nick !== name.replace(/^\d+_/, "").trim()) return `${prefix} ${nick}`;
  return nick;
}

export interface LinkEntry {
  clickupUserId: string;
  clickupName: string;
  discordUserId: string;
}

/**
 * All links, one field per team group. Discord apps often show "@unknown-user" for members they
 * have not loaded yet, so the Discord name is printed next to every mention.
 * discordNames: user id -> name, or null when the user has left the server.
 */
export function linksCard(links: LinkEntry[], discordNames: Map<string, string | null>, clickupMembers?: number): Reply {
  if (!links.length) return infoCard("ยังไม่มีการจับคู่", "ใช้ `/link` เพื่อจับคู่ user ClickUp กับสมาชิก Discord");

  const byUser = new Map<string, { name: string; discord: string[] }>();
  for (const l of links) {
    const u = byUser.get(l.clickupUserId) ?? { name: l.clickupName, discord: [] };
    const dn = discordNames.get(l.discordUserId);
    const who = dn === null ? `<@${l.discordUserId}> ⚠️ ออกจากเซิร์ฟเวอร์แล้ว` : `<@${l.discordUserId}> (${clean(dn ?? "?")})`;
    u.discord.push(who);
    byUser.set(l.clickupUserId, u);
  }

  const order = [...GROUPS.map(([g]) => g), OTHER_GROUP];
  const grouped = new Map<string, string[]>(order.map((g) => [g, []]));
  const users = [...byUser.values()].sort((a, b) => shortName(a.name).localeCompare(shortName(b.name)));
  for (const u of users) grouped.get(teamGroup(u.name))!.push(`**${clean(shortName(u.name))}** → ${u.discord.join(", ")}`);

  const fields: NonNullable<Embed["fields"]> = [];
  for (const g of order) {
    const lines = grouped.get(g)!;
    if (!lines.length) continue;
    // Split a long group over several fields so nothing is cut off
    let chunk: string[] = [];
    let part = 0;
    const flush = () => {
      if (!chunk.length) return;
      fields.push({ name: part++ ? `${g} (ต่อ)` : g, value: chunk.join("\n"), inline: false });
      chunk = [];
    };
    for (const line of lines.map((l) => cut(l, LIMIT.fieldValue))) {
      if ([...chunk, line].join("\n").length > LIMIT.fieldValue) flush();
      chunk.push(line);
    }
    flush();
  }

  const left = new Set(links.filter((l) => discordNames.get(l.discordUserId) === null).map((l) => l.discordUserId)).size;
  const count = clickupMembers ? `จับคู่แล้ว ${byUser.size} จาก ${clickupMembers} คนใน ClickUp` : `จับคู่แล้ว ${byUser.size} คนใน ClickUp`;
  const reply = card(COLOR.blue, "🔗 การจับคู่ ClickUp ↔ Discord", count + (left ? `\n⚠️ มี ${left} คนที่ออกจากเซิร์ฟเวอร์แล้ว ใช้ \`/unlink\` เพื่อลบ` : ""), {
    fields: fields.slice(0, LIMIT.fields),
    footer: { text: "แยกกลุ่มจากคำนำหน้าชื่อ ClickUp (TL / DM / DE / QM / QE / SE)" },
  });
  return fitEmbed(reply);
}

/** Drop trailing fields until the embed is within Discord's 6000-character total. */
export function fitEmbed(r: Reply): Reply {
  const e = r.embeds[0];
  let dropped = 0;
  while (e.fields && e.fields.length > 1 && embedSize(e) > LIMIT.total - 100) {
    e.fields.pop();
    dropped++;
  }
  if (dropped && e.footer) e.footer.text = cut(`${e.footer.text} · ซ่อนไว้ ${dropped} กลุ่มเพราะยาวเกิน`, LIMIT.footer);
  return r;
}

// ---------- /remind-now ----------

export interface RunSummary {
  ran: boolean;
  ok: boolean;
  sent: number;
  summary: string;
}

/** Card for the result of the daily reminder run (summary parts are joined with " | "). */
export function remindNowCard(r: RunSummary): Reply {
  if (!r.ran) return infoCard("ไม่ได้ส่งซ้ำ", r.summary);
  if (!r.ok) return errorCard("ส่งข้อความเตือนไม่สำเร็จ", `${r.summary}\n\nแก้แล้วใช้ \`/remind-now\` อีกครั้งได้`);
  const parts = r.summary.split(" | ").filter(Boolean);
  const fields = parts.map((p) => {
    const i = p.indexOf(":");
    return i > 0 ? { name: p.slice(0, i).trim(), value: p.slice(i + 1).trim() || "-", inline: true } : { name: "​", value: p, inline: false };
  });
  const extra = { fields: fields.slice(0, LIMIT.fields) };
  // Ran fine but nothing new to post (overview already sent today, nobody else has open tasks)
  if (!r.sent) return infoCard("ไม่มีข้อความใหม่ให้ส่ง", undefined, extra);
  return successCard("ส่งข้อความเตือนของวันนี้แล้ว", `ส่งไป ${r.sent} ข้อความ`, extra);
}

// ---------- errors ----------

export const noPermissionCard = () =>
  errorCard("ใช้คำสั่งนี้ไม่ได้", "คำสั่งนี้ใช้ได้เฉพาะคนที่มีสิทธิ์ **Manage Roles** หรือ **Administrator**");

export const wrongGuildCard = () => errorCard("ใช้ที่นี่ไม่ได้", "บอทนี้ใช้ได้เฉพาะเซิร์ฟเวอร์ของ Team 0");

export const botPermissionCard = () =>
  errorCard(
    "บอทไม่มีสิทธิ์พอ",
    "ตรวจว่าบอทมีสิทธิ์ **Manage Roles** และยศของบอทอยู่**สูงกว่า**ยศที่จะใส่ (Server Settings → Roles แล้วลากยศบอทขึ้นไปด้านบน)",
  );

export const unexpectedErrorCard = (err: unknown) =>
  errorCard("เกิดข้อผิดพลาด", "```\n" + cut(err instanceof Error ? err.message : String(err), 500).replace(/```/g, "'''") + "\n```");
