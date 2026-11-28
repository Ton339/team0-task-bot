export interface Env {
  DB: D1Database;

  // secrets
  DISCORD_TOKEN: string;
  DISCORD_PUBLIC_KEY: string;
  CLICKUP_API_TOKEN: string;

  // vars
  DISCORD_APPLICATION_ID: string;
  DISCORD_GUILD_ID: string;
  CLICKUP_TEAM_ID: string;
  CLICKUP_SPACE_ID: string;
  CATEGORY_NAME?: string;
  DASHBOARD_CHANNEL_NAME?: string;
  MEMBER_CHANNEL_NAME?: string;
  OPEN_STATUSES?: string;
  CLOSED_STATUSES?: string;
  INCLUDE_SUBTASKS?: string;
}

export interface Config {
  categoryName: string;
  dashboardChannelName: string;
  memberChannelName: string;
  openStatuses: string[];
  closedStatuses: string[];
  includeSubtasks: boolean;
}

const list = (v: string | undefined, fallback: string) =>
  (v ?? fallback)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export function readConfig(env: Env): Config {
  return {
    categoryName: env.CATEGORY_NAME || "Task tacking",
    dashboardChannelName: env.DASHBOARD_CHANNEL_NAME || "dashbord",
    memberChannelName: env.MEMBER_CHANNEL_NAME || "member-task-tacking",
    openStatuses: list(env.OPEN_STATUSES, "to do,in progress,fix"),
    closedStatuses: list(env.CLOSED_STATUSES, "deliver,complete"),
    includeSubtasks: (env.INCLUDE_SUBTASKS ?? "true").toLowerCase() !== "false",
  };
}
