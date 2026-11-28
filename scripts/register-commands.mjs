// Registers the slash commands in your server (guild commands appear instantly).
// Usage: DISCORD_TOKEN=... DISCORD_APPLICATION_ID=... DISCORD_GUILD_ID=... npm run register
// (values are also read from .dev.vars and wrangler.toml [vars] if not set in the shell)
import { readFileSync, existsSync } from "node:fs";

function fromFile(path, re) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const m of readFileSync(path, "utf8").matchAll(re)) out[m[1]] = m[2];
  return out;
}
const env = {
  ...fromFile("wrangler.toml", /^\s*([A-Z_]+)\s*=\s*"([^"]*)"/gm),
  ...fromFile(".dev.vars", /^\s*([A-Z_]+)\s*=\s*"?([^"\n]*)"?/gm),
  ...process.env,
};
for (const k of ["DISCORD_TOKEN", "DISCORD_APPLICATION_ID", "DISCORD_GUILD_ID"]) {
  if (!env[k] || env[k].startsWith("PUT-")) {
    console.error(`Missing ${k}`);
    process.exit(1);
  }
}

// Keep in sync with COMMANDS in src/commands.ts
const MANAGE_ROLES = String(1n << 28n);
const pair = (desc) => [
  { type: 3, name: "clickup_user", description: desc, required: true, autocomplete: true },
  { type: 6, name: "discord_user", description: "สมาชิกใน Discord", required: true },
];
const commands = [
  { name: "link", description: "จับคู่ user ClickUp กับสมาชิก Discord (สร้างยศชื่อเดียวกับ ClickUp แล้วใส่ให้)", default_member_permissions: MANAGE_ROLES, dm_permission: false, options: pair("user ใน ClickUp") },
  { name: "unlink", description: "ยกเลิกการจับคู่ user ClickUp กับสมาชิก Discord (ถอดยศออก)", default_member_permissions: MANAGE_ROLES, dm_permission: false, options: pair("user ใน ClickUp ที่จับคู่ไว้") },
  { name: "links", description: "ดูรายการจับคู่ ClickUp กับ Discord ทั้งหมด", default_member_permissions: MANAGE_ROLES, dm_permission: false },
  { name: "remind-now", description: "ส่งข้อความเตือนของวันนี้ทันที (ถ้าวันนี้ส่งไปแล้วจะไม่ส่งซ้ำ)", default_member_permissions: MANAGE_ROLES, dm_permission: false },
];

const res = await fetch(
  `https://discord.com/api/v10/applications/${env.DISCORD_APPLICATION_ID}/guilds/${env.DISCORD_GUILD_ID}/commands`,
  { method: "PUT", headers: { Authorization: `Bot ${env.DISCORD_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(commands) },
);
if (!res.ok) {
  console.error("Failed:", res.status, await res.text());
  process.exit(1);
}
console.log("Registered:", (await res.json()).map((c) => "/" + c.name).join(", "));
