// D1 access. Keep the number of queries per run small (Workers Free: 50 D1 queries per invocation).
export interface LinkRow {
  clickup_user_id: string;
  clickup_username: string;
  discord_user_id: string;
  role_id: string;
}

export class Store {
  constructor(private db: D1Database) {}

  async getSettings(): Promise<Record<string, string>> {
    const r = await this.db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
    return Object.fromEntries(r.results.map((x) => [x.key, x.value]));
  }

  async setSettings(values: Record<string, string>): Promise<void> {
    const stmts = Object.entries(values).map(([k, v]) =>
      this.db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, v),
    );
    if (stmts.length) await this.db.batch(stmts);
  }

  async links(): Promise<LinkRow[]> {
    const r = await this.db.prepare("SELECT clickup_user_id, clickup_username, discord_user_id, role_id FROM links").all<LinkRow>();
    return r.results;
  }

  async addLink(l: LinkRow): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO links (clickup_user_id, clickup_username, discord_user_id, role_id) VALUES (?, ?, ?, ?)
         ON CONFLICT(clickup_user_id, discord_user_id) DO UPDATE SET clickup_username = excluded.clickup_username, role_id = excluded.role_id`,
      )
      .bind(l.clickup_user_id, l.clickup_username, l.discord_user_id, l.role_id)
      .run();
  }

  async removeLink(clickupUserId: string, discordUserId: string): Promise<LinkRow | null> {
    const row = await this.db
      .prepare("SELECT * FROM links WHERE clickup_user_id = ? AND discord_user_id = ?")
      .bind(clickupUserId, discordUserId)
      .first<LinkRow>();
    if (row) {
      await this.db.prepare("DELETE FROM links WHERE clickup_user_id = ? AND discord_user_id = ?").bind(clickupUserId, discordUserId).run();
    }
    return row;
  }

  async updateRoleId(clickupUserId: string, roleId: string): Promise<void> {
    await this.db.prepare("UPDATE links SET role_id = ? WHERE clickup_user_id = ?").bind(roleId, clickupUserId).run();
  }

  /** Take today's run lock. Returns false if today already ran or is running. A failed day may be retried. */
  async startRun(date: string): Promise<boolean> {
    const r = await this.db
      .prepare(
        `INSERT INTO runs (run_date, status) VALUES (?, 'running')
         ON CONFLICT(run_date) DO UPDATE SET status = 'running', started_at = datetime('now'), finished_at = NULL, detail = NULL
         WHERE runs.status = 'failed'`,
      )
      .bind(date)
      .run();
    return r.meta.changes > 0;
  }

  async finishRun(date: string, status: "done" | "failed", detail: string): Promise<void> {
    await this.db
      .prepare("UPDATE runs SET status = ?, finished_at = datetime('now'), detail = ? WHERE run_date = ?")
      .bind(status, detail.slice(0, 2000), date)
      .run();
  }

  async sentToday(date: string): Promise<Set<string>> {
    const r = await this.db.prepare("SELECT target FROM daily_sends WHERE run_date = ?").bind(date).all<{ target: string }>();
    return new Set(r.results.map((x) => x.target));
  }

  async markSent(date: string, target: string): Promise<void> {
    await this.db.prepare("INSERT OR IGNORE INTO daily_sends (run_date, target) VALUES (?, ?)").bind(date, target).run();
  }
}
