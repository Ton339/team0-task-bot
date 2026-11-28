import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLOR } from "../src/cards";
import { runCommand, type Interaction } from "../src/commands";
import type { Env } from "../src/env";
import worker from "../src/index";
import { Store } from "../src/store";
import { fakeD1 } from "./fake-d1";

const ADMIN = { permissions: "8", user: { id: "admin" } };
const cmd = (name: string, options: any[] = [], extra: Partial<Interaction> = {}): Interaction => ({
  type: 2,
  token: "tok",
  guild_id: "G",
  member: ADMIN,
  data: { name, options },
  ...extra,
});

let env: Env;
let calls: { method: string; path: string; body?: any }[];
let roles: any[];
let failAddRole: number | null;
let members: Record<string, any>;

beforeEach(() => {
  calls = [];
  roles = [{ id: "r-old", name: "QE เต้ย", mentionable: false }];
  failAddRole = null;
  members = { d1: { nick: null, user: { username: "ppp0067", global_name: "PPP" } } };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const ok = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
    if (u.host === "api.clickup.com") {
      expect(method).toBe("GET");
      return ok({ teams: [{ id: "T", members: [{ user: { id: 5, username: "QE เต้ย" } }, { user: { id: 6, username: "SE ภู (ภู)" } }] }] });
    }
    const p = u.pathname.replace("/api/v10", "");
    calls.push({ method, path: p, body });
    if (p === "/guilds/G/roles" && method === "GET") return ok(roles);
    if (p === "/guilds/G/roles" && method === "POST") {
      const r = { id: `r${roles.length}`, ...body };
      roles.push(r);
      return ok(r);
    }
    if (/^\/guilds\/G\/roles\/[\w-]+$/.test(p) && method === "PATCH") return ok({ ...roles.find((r) => p.endsWith(r.id)), mentionable: true });
    if (/^\/guilds\/G\/members\/\w+\/roles\//.test(p)) {
      if (method === "PUT" && failAddRole) return new Response("{}", { status: failAddRole });
      return new Response(null, { status: 204 });
    }
    const m = /^\/guilds\/G\/members\/(\w+)$/.exec(p);
    if (m) return members[m[1]] ? ok(members[m[1]]) : new Response('{"message":"Unknown Member"}', { status: 404 });
    if (p.startsWith("/webhooks/")) return ok({});
    throw new Error(`unexpected ${method} ${url}`);
  });
  env = {
    DB: fakeD1(), DISCORD_TOKEN: "t", DISCORD_PUBLIC_KEY: "k", CLICKUP_API_TOKEN: "pk", DISCORD_APPLICATION_ID: "app",
    DISCORD_GUILD_ID: "G", CLICKUP_TEAM_ID: "T", CLICKUP_SPACE_ID: "S",
  };
});
afterEach(() => vi.unstubAllGlobals());

const opts = (cu: string, d: string) => [
  { name: "clickup_user", value: cu },
  { name: "discord_user", value: d },
];

describe("runCommand replies are cards", () => {
  it("refuses people without Manage Roles", async () => {
    const r = await runCommand(env, cmd("links", [], { member: { permissions: "0" } }));
    expect(r.embeds[0]).toMatchObject({ color: COLOR.red, title: "❌ ใช้คำสั่งนี้ไม่ได้" });
    expect(calls).toEqual([]);
  });

  it("/link reuses a role by name, makes it mentionable and saves the link", async () => {
    const r = await runCommand(env, cmd("link", opts("5", "d1")));
    const e = r.embeds[0];
    expect(e.title).toBe("✅ จับคู่สำเร็จ");
    expect(e.fields!.map((f) => f.value)).toEqual(["QE เต้ย", "<@d1>", "<@&r-old>"]);
    expect(calls.some((c) => c.method === "PATCH" && c.body?.mentionable)).toBe(true);
    expect(calls.some((c) => c.method === "PUT" && c.path === "/guilds/G/members/d1/roles/r-old")).toBe(true);
    expect(await new Store(env.DB).links()).toEqual([{ clickup_user_id: "5", clickup_username: "QE เต้ย", discord_user_id: "d1", role_id: "r-old" }]);
  });

  it("/link creates the role when missing", async () => {
    const e = (await runCommand(env, cmd("link", opts("6", "d1")))).embeds[0];
    expect(e.fields![2].name).toBe("ยศ (สร้างใหม่)");
    expect(roles.at(-1)).toMatchObject({ name: "SE ภู (ภู)", mentionable: true, permissions: "0" });
  });

  it("/link refuses bots and unknown ClickUp users", async () => {
    const bot = cmd("link", opts("5", "b1"));
    bot.data!.resolved = { users: { b1: { id: "b1", username: "bot", bot: true } } };
    expect((await runCommand(env, bot)).embeds[0].title).toBe("❌ จับคู่กับบอทไม่ได้");
    expect((await runCommand(env, cmd("link", opts("error", "d1")))).embeds[0].title).toBe("❌ ไม่พบ user นี้ใน ClickUp");
    expect(await new Store(env.DB).links()).toEqual([]);
  });

  it("a 403 from Discord explains the bot role order", async () => {
    failAddRole = 403;
    const e = (await runCommand(env, cmd("link", opts("5", "d1")))).embeds[0];
    expect(e.title).toBe("❌ บอทไม่มีสิทธิ์พอ");
  });

  it("other errors become an error card", async () => {
    failAddRole = 500;
    const e = (await runCommand(env, cmd("link", opts("5", "d1")))).embeds[0];
    expect(e.title).toBe("❌ เกิดข้อผิดพลาด");
    expect(e.description).toContain("500");
  });

  it("/unlink removes the role and the link", async () => {
    await new Store(env.DB).addLink({ clickup_user_id: "5", clickup_username: "QE เต้ย", discord_user_id: "d1", role_id: "r-old" });
    const e = (await runCommand(env, cmd("unlink", opts("5", "d1")))).embeds[0];
    expect(e.title).toBe("✅ ยกเลิกการจับคู่แล้ว");
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/guilds/G/members/d1/roles/r-old")).toBe(true);
    expect(await new Store(env.DB).links()).toEqual([]);
    expect((await runCommand(env, cmd("unlink", opts("5", "d1")))).embeds[0].title).toBe("ℹ️ ไม่พบการจับคู่นี้");
  });

  it("/links shows Discord names and who left the server", async () => {
    const s = new Store(env.DB);
    await s.addLink({ clickup_user_id: "5", clickup_username: "QE ธีรดนย์ (เต้ย)", discord_user_id: "d1", role_id: "r" });
    await s.addLink({ clickup_user_id: "6", clickup_username: "SE ภู (ภู)", discord_user_id: "gone", role_id: "r" });
    const e = (await runCommand(env, cmd("links"))).embeds[0];
    expect(e.description).toContain("จับคู่แล้ว 2 จาก 2 คนใน ClickUp");
    expect(e.fields).toEqual([
      { name: "Quality", value: "**QE เต้ย** → <@d1> (PPP)", inline: false },
      { name: "Support", value: "**SE ภู** → <@gone> ⚠️ ออกจากเซิร์ฟเวอร์แล้ว", inline: false },
    ]);
  });

  it("/links with nothing linked", async () => {
    expect((await runCommand(env, cmd("links"))).embeds[0].title).toBe("ℹ️ ยังไม่มีการจับคู่");
  });

  it("unknown command", async () => {
    expect((await runCommand(env, cmd("nope"))).embeds[0].title).toBe("❌ ไม่รู้จักคำสั่งนี้");
  });
});

describe("interactions endpoint sends cards", () => {
  // Signature check is tested in interactions.test.ts; here it is skipped by stubbing verify.
  it("edits the deferred reply with the card and never pings", async () => {
    vi.spyOn(crypto.subtle, "importKey").mockResolvedValue({} as CryptoKey);
    vi.spyOn(crypto.subtle, "verify").mockResolvedValue(true);
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const req = new Request("https://bot/", {
      method: "POST",
      body: JSON.stringify(cmd("links")),
      headers: { "X-Signature-Ed25519": "00", "X-Signature-Timestamp": "1" },
    });
    const res = await worker.fetch(req, env, ctx);
    expect(await res.json()).toEqual({ type: 5, data: { flags: 64 } });
    await Promise.all(waits);
    const patch = calls.find((c) => c.method === "PATCH" && c.path === "/webhooks/app/tok/messages/@original")!;
    expect(patch.body.embeds[0].title).toBe("ℹ️ ยังไม่มีการจับคู่");
    expect(patch.body.allowed_mentions).toEqual({ parse: [] });
    vi.restoreAllMocks();
  });

  it("wrong server gets an error card right away", async () => {
    vi.spyOn(crypto.subtle, "importKey").mockResolvedValue({} as CryptoKey);
    vi.spyOn(crypto.subtle, "verify").mockResolvedValue(true);
    const req = new Request("https://bot/", {
      method: "POST",
      body: JSON.stringify(cmd("links", [], { guild_id: "OTHER" })),
      headers: { "X-Signature-Ed25519": "00", "X-Signature-Timestamp": "1" },
    });
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const body: any = await (await worker.fetch(req, env, ctx)).json();
    expect(body.type).toBe(4);
    expect(body.data.flags).toBe(64);
    expect(body.data.embeds[0].title).toBe("❌ ใช้ที่นี่ไม่ได้");
    vi.restoreAllMocks();
  });
});
