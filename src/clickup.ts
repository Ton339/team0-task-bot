// Read-only ClickUp API client. This bot never writes to ClickUp.
const BASE = "https://api.clickup.com/api/v2";

export interface CuUser {
  id: number;
  username: string | null;
  email?: string;
}

export interface CuList {
  id: string;
  name: string;
  folderId: string | null;
  folderName: string | null;
}

export interface CuTask {
  id: string;
  name: string;
  status: { status: string; type?: string };
  assignees: CuUser[];
  due_date: string | null;
  parent: string | null;
  list: { id: string; name?: string };
}

export class ClickUp {
  constructor(private token: string) {}

  private async get<T>(path: string): Promise<T> {
    // GET only: there is deliberately no method for POST/PUT/DELETE.
    const res = await fetch(BASE + path, { headers: { Authorization: this.token } });
    if (!res.ok) {
      throw new Error(`ClickUp GET ${path} -> ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  /** Members of the workspace (team). */
  async members(teamId: string): Promise<CuUser[]> {
    const data = await this.get<{ teams: { id: string; members: { user: CuUser }[] }[] }>("/team");
    const team = data.teams.find((t) => String(t.id) === String(teamId));
    return (team?.members ?? []).map((m) => m.user);
  }

  /** Every list in the space, in folders and folderless. */
  async lists(spaceId: string): Promise<CuList[]> {
    const [folders, loose] = await Promise.all([
      this.get<{ folders: { id: string; name: string; lists: { id: string; name: string }[] }[] }>(
        `/space/${spaceId}/folder?archived=false`,
      ),
      this.get<{ lists: { id: string; name: string }[] }>(`/space/${spaceId}/list?archived=false`),
    ]);
    const out: CuList[] = [];
    for (const f of folders.folders) {
      for (const l of f.lists ?? []) out.push({ id: l.id, name: l.name, folderId: f.id, folderName: f.name });
    }
    for (const l of loose.lists) out.push({ id: l.id, name: l.name, folderId: null, folderName: null });
    return out;
  }

  /** All tasks in a list (every page). */
  async tasks(listId: string, opts: { includeClosed: boolean; subtasks: boolean }): Promise<CuTask[]> {
    const all: CuTask[] = [];
    for (let page = 0; page < 20; page++) {
      const q = new URLSearchParams({
        archived: "false",
        page: String(page),
        include_closed: String(opts.includeClosed),
        subtasks: String(opts.subtasks),
      });
      const data = await this.get<{ tasks: CuTask[]; last_page?: boolean }>(`/list/${listId}/task?${q}`);
      all.push(...data.tasks);
      if (data.last_page !== false || data.tasks.length < 100) break;
    }
    return all;
  }
}

export function listUrl(teamId: string, listId: string): string {
  return `https://app.clickup.com/${teamId}/v/li/${listId}`;
}

export function displayName(u: CuUser): string {
  return u.username?.trim() || u.email || String(u.id);
}
