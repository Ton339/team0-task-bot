import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDaily } from "../src/daily";
import type { Env } from "../src/env";
import { Store } from "../src/store";
import { fakeD1 } from "./fake-d1";

const NOW = Date.UTC(2026, 10, 24, 2, 0); // Tue 24 Nov 2026, 09:00 Bangkok
const day = (d: number) => String(Date.UTC(2026, 10, d, 5));
const task = (id: string, status: string, assignees: number[], due: string | null) => ({
  id, name: `Task ${id}`, status: { status }, assignees: assignees.map((a) => ({ id: a, username: `u${a}` })), due_date: due, parent: null, list: { id: "x" },
});

let sent: { channel: string; body: any }[];
let created: any[];
let env: Env;

beforeEach(async () => {
  sent = [];
  created = [];
  const channels: any[] = [];
  const roles: any[] = [{ id: "r1", name: "u1", mentionable: true }];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const ok = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
    if (u.host === "api.clickup.com") {
      expect(method).toBe("GET"); // the bot must never write to ClickUp
      if (u.pathname.endsWith("/folder")) return ok({ folders: [{ id: "c3", name: "Cycle 3", lists: [{ id: "L1", name: "Sprint#1 1 (11/14 - 11/20)" }, { id: "L2", name: "Sprint#1 2 (11/21 - 11/27)" }] }] });
      if (u.pathname.endsWith("/list")) return ok({ lists: [] });
      if (u.pathname === "/api/v2/list/L2/task") return ok({ last_page: true, tasks: [
        task("a", "to do", [1], day(22)), task("b", "in progress", [1, 2], day(24)), task("c", "complete", [1], day(20)),
        task("d", "fix", [], null), task("e", "deliver", [2], day(23)),
      ] });
      if (u.pathname === "/api/v2/list/L1/task") return ok({ last_page: true, tasks: [task("old", "to do", [2], day(18)), task("olddone", "complete", [2], day(18))] });
    }
    if (u.host === "discord.com") {
      const p = u.pathname.replace("/api/v10", "");
      if (p === "/guilds/G/channels" && method === "GET") return ok(channels);
      if (p === "/guilds/G/channels" && method === "POST") { const c = { id: `ch${channels.length}`, ...body }; channels.push(c); created.push(c); return ok(c); }
      if (p === "/guilds/G/roles" && method === "GET") return ok(roles);
      if (p === "/guilds/G/roles" && method === "POST") { const r = { id: `r${roles.length + 1}`, ...body }; roles.push(r); return ok(r); }
      if (p.startsWith("/guilds/G/members/")) return new Response(null, { status: 204 });
      const m = /^\/channels\/(\w+)\/messages$/.exec(p);
      if (m) { sent.push({ channel: m[1], body }); return ok({ id: "m" }); }
    }
    throw new Error(`unexpected ${method} ${url}`);
  });
  env = {
    DB: fakeD1(), DISCORD_TOKEN: "t", DISCORD_PUBLIC_KEY: "k", CLICKUP_API_TOKEN: "pk", DISCORD_APPLICATION_ID: "app",
    DISCORD_GUILD_ID: "G", CLICKUP_TEAM_ID: "90182977815", CLICKUP_SPACE_ID: "S",
  };
  const store = new Store(env.DB);
  await store.addLink({ clickup_user_id: "1", clickup_username: "u1", discord_user_id: "d1", role_id: "r1" });
  await store.addLink({ clickup_user_id: "2", clickup_username: "u2", discord_user_id: "d2", role_id: "gone" }); // role deleted by hand
  await store.addLink({ clickup_user_id: "3", clickup_username: "u3", discord_user_id: "d3", role_id: "r1" }); // has no open tasks
});
afterEach(() => vi.unstubAllGlobals());

describe("runDaily", () => {
  it("creates channels, posts overview and one message per person", async () => {
    const r = await runDaily(env, NOW);
    expect(r.ran).toBe(true);
    expect(created.map((c) => c.name)).toEqual(["Task tacking", "dashbord", "member-task-tacking"]);

    const [overview, ...people] = sent;
    expect(overview.channel).toBe("ch1");
    expect(overview.body.allowed_mentions).toEqual({ parse: [] });
    expect(overview.body.flags).toBe(4096); // silent
    const card = overview.body.embeds[0];
    const all = JSON.stringify(card);
    expect(card.title).toBe("Sprint#1 2 (11/21 - 11/27)");
    expect(card.url).toBe("https://app.clickup.com/90182977815/v/li/L2");
    expect(all.split("https://").length - 1).toBe(1); // one link only
    // 5 tasks, 2 closed (complete + deliver) -> 40%; day 4 of 7 -> 57%
    expect(card.description).toContain("**40%** (2/5)");
    expect(card.description).toContain("**57%** (วันที่ 4/7)");
    expect(card.description).toContain("เหลือ 3 วัน");
    expect(card.description).toContain("⚠️ ช้ากว่าเวลา"); // 57% time vs 40% done
    const f = (n: string) => card.fields.find((x: any) => x.name.includes(n));
    expect(f("to do").value).toBe("**1** · 20%");
    expect(f("complete").value).toBe("**1** · 20%");
    expect(f("ค้างจาก Sprint ก่อน").value).toBe("**1** งาน");
    // open: a, b, d + old = 4; overdue a + old = 50% -> red
    expect(f("เลยกำหนด").name).toContain("เลยกำหนด 2 งาน · 50%");
    expect(f("เลยกำหนด").value).toBe("มากสุด: u1 1 · u2 1");
    expect(f("ยังไม่มีคนรับ").name).toContain("ยังไม่มีคนรับ 1 งาน · 25%");
    expect(f("ยังไม่มีคนรับ").value).toContain("Task d");
    expect(card.color).toBe(0xf23f43);
    expect(all).not.toMatch(/<@/); // no mentions in the card

    expect(people).toHaveLength(2); // u3 has nothing open -> no message
    const u1 = people.find((p) => p.body.content.includes("u1"))!;
    expect(u1.channel).toBe("ch2");
    expect(u1.body.allowed_mentions).toEqual({ parse: [], roles: ["r1"] });
    expect(u1.body.content).toMatch(/^<@&r1> /);
    expect(u1.body.content).toContain("Task a");
    expect(u1.body.content).toContain("Task b");
    expect(u1.body.content).not.toContain("Task c");
    const u2 = people.find((p) => p.body.content.includes("u2"))!;
    expect(u2.body.allowed_mentions.roles).toEqual(["r2"]); // recreated role
    expect(u2.body.content).toContain("Task old");
    expect(u2.body.content).not.toContain("Task e"); // deliver = closed
    for (const p of people) expect(p.body.content.match(/https:\/\//g)).toHaveLength(1);
  });

  it("never sends twice on the same day", async () => {
    await runDaily(env, NOW);
    const n = sent.length;
    const again = await runDaily(env, NOW + 60_000);
    expect(again.ran).toBe(false);
    expect(sent.length).toBe(n);
  });

  it("reuses existing channels", async () => {
    await runDaily(env, NOW);
    created = [];
    await runDaily(env, NOW + 86_400_000);
    expect(created).toEqual([]);
  });
});
