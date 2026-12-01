import { steelApi } from './steelApi';

export type WorkspaceScheduleConfig = {
  version: number;
  time_zone: string;
  catch_up?: boolean;
} & (
  | { cadence: 'interval'; interval_minutes: number }
  | { cadence: 'daily'; local_time: string }
  | { cadence: 'weekly'; local_time: string; weekdays: number[] }
);

export type WorkspaceSchedule = WorkspaceScheduleConfig & {
  enabled: boolean;
  revision: number;
  acknowledged_revision: number | null;
  next_due_at?: string | null;
  last_dispatch?: {
    due_at: string;
    status: 'offered' | 'admitted' | 'skipped' | 'rejected' | 'interrupted';
    reason: string | null;
    run_id?: string | null;
  } | null;
};

export interface WorkspaceAgent {
  workflow_id: string;
  name: string;
  version: number;
  connection_status: 'awaiting_connection' | 'online' | 'offline';
  last_heartbeat_at?: string | null;
  schedule_capable?: boolean;
  schedule: WorkspaceSchedule | null;
  latest_run: {
    run_id: string;
    status: string;
    verification_reason?: string | null;
  } | null;
}

const catalogTag = { type: 'Workflow', id: 'workspace-agents' } as const;
const agentPath = (id: string) => `/workspace/agents/${encodeURIComponent(id)}`;

const workspaceAgentsApi = steelApi.injectEndpoints({
  endpoints: (build) => ({
    listWorkspaceAgents: build.query<
      { agents: WorkspaceAgent[]; next_cursor: string | null },
      { cursor?: string; workflow_id?: string } | void
    >({
      query: (args) => ({ url: '/workspace/agents', params: args || undefined }),
      providesTags: ['Workflow', catalogTag],
    }),
    saveWorkspaceSchedule: build.mutation<
      { agent: WorkspaceAgent },
      { workflowId: string; config: WorkspaceScheduleConfig; revision?: number }
    >({
      query: ({ workflowId, config, revision }) => ({
        url: `${agentPath(workflowId)}/schedule`,
        method: 'PUT',
        body: { ...config, revision },
      }),
      invalidatesTags: [catalogTag],
    }),
    setWorkspaceScheduleState: build.mutation<
      { agent: WorkspaceAgent },
      { workflowId: string; action: 'start' | 'stop'; revision: number }
    >({
      query: ({ workflowId, action, revision }) => ({
        url: `${agentPath(workflowId)}/schedule/${action}`,
        method: 'POST',
        body: { revision },
      }),
      invalidatesTags: [catalogTag],
    }),
  }),
});

export const {
  useListWorkspaceAgentsQuery,
  useSaveWorkspaceScheduleMutation,
  useSetWorkspaceScheduleStateMutation,
} = workspaceAgentsApi;

export const workspaceConnectionLabel = {
  awaiting_connection: 'Awaiting runner connection',
  online: 'Runner online',
  offline: 'Runner offline',
} satisfies Record<WorkspaceAgent['connection_status'], string>;

export function workspaceScheduleLabel(schedule: WorkspaceSchedule | null) {
  if (!schedule) return 'No schedule';
  const pending = schedule.acknowledged_revision !== schedule.revision;
  if (schedule.enabled) return pending ? 'Enabled · sync pending' : 'Scheduled';
  return pending ? 'Paused · sync pending' : 'Paused';
}
