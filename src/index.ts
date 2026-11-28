// Cloudflare Worker entry: POST / = Discord interactions, cron = daily reminder.
import { autocomplete, runCommand, type Interaction } from "./commands";
import { runDaily } from "./daily";
import { verifyDiscordRequest } from "./discord";
import type { Env } from "./env";

const T = { PING: 1, COMMAND: 2, AUTOCOMPLETE: 4 } as const; // interaction types
const R = { PONG: 1, DEFERRED: 5, AUTOCOMPLETE_RESULT: 8 } as const; // response types
const EPHEMERAL = 64;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (req.method === "GET") return new Response("team0-task-bot is running");
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

    const body = await req.text();
    if (!(await verifyDiscordRequest(req, env.DISCORD_PUBLIC_KEY, body))) {
      return new Response("Bad request signature", { status: 401 });
    }
    const i = JSON.parse(body) as Interaction;

    if (i.type === T.PING) return json({ type: R.PONG });

    const wrongGuild = !!i.guild_id && i.guild_id !== env.DISCORD_GUILD_ID;
    if (wrongGuild) console.warn("wrong guild", i.guild_id, "expected", env.DISCORD_GUILD_ID);

    if (i.type === T.AUTOCOMPLETE) {
      // Must always answer with type 8 within 3 s, or Discord shows "Loading options failed".
      const warn = (msg: string) => [{ name: `⚠️ ${msg}`.slice(0, 100), value: "error" }];
      if (wrongGuild) return json({ type: R.AUTOCOMPLETE_RESULT, data: { choices: warn("บอทนี้ใช้ได้เฉพาะเซิร์ฟเวอร์ของ Team 0") } });
      const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout 2.5s")), 2500));
      const choices = await Promise.race([autocomplete(env, i), timeout]).catch((e) => {
        console.error("autocomplete", e);
        return warn(e instanceof Error ? e.message : String(e));
      });
      return json({ type: R.AUTOCOMPLETE_RESULT, data: { choices } });
    }

    if (wrongGuild) {
      return json({ type: 4, data: { content: "บอทนี้ใช้ได้เฉพาะเซิร์ฟเวอร์ของ Team 0", flags: EPHEMERAL } });
    }

    if (i.type === T.COMMAND) {
      // Reply "thinking…" within 3 seconds, then do the work and edit the reply.
      ctx.waitUntil(
        runCommand(env, i).then((content) =>
          fetch(`https://discord.com/api/v10/webhooks/${env.DISCORD_APPLICATION_ID}/${i.token}/messages/@original`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
          }),
        ),
      );
      return json({ type: R.DEFERRED, data: { flags: EPHEMERAL } });
    }

    return new Response("Unhandled interaction", { status: 400 });
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runDaily(env).then((r) => console.log("daily", r.summary)));
  },
} satisfies ExportedHandler<Env>;
