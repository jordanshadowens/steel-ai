import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { RunRow } from '../api/contracts';

export type StudioSection = 'orchestrate' | 'access' | 'logs' | 'monitoring';
export type InspectorTab = 'settings' | 'last-run';

interface WorkflowRunState {
  section: StudioSection;
  setSection: (section: StudioSection) => void;
  testRunOpen: boolean;
  setTestRunOpen: (open: boolean) => void;
  /** Run started from Test Run on this screen, so LAST RUN can show it immediately. */
  sessionRunId: string | null;
  setSessionRunId: (runId: string | null) => void;
  inspectorTab: InspectorTab;
  setInspectorTab: (tab: InspectorTab) => void;
}

const WorkflowRunContext = createContext<WorkflowRunState | null>(null);

export function WorkflowRunProvider({ children }: { children: ReactNode }) {
  const [section, setSection] = useState<StudioSection>('orchestrate');
  const [testRunOpen, setTestRunOpen] = useState(false);
  const [sessionRunId, setSessionRunId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('settings');
  const value = useMemo(
    () => ({
      section,
      setSection,
      testRunOpen,
      setTestRunOpen,
      sessionRunId,
      setSessionRunId,
      inspectorTab,
      setInspectorTab,
    }),
    [section, testRunOpen, sessionRunId, inspectorTab],
  );
  return <WorkflowRunContext.Provider value={value}>{children}</WorkflowRunContext.Provider>;
}

export function useWorkflowRun(): WorkflowRunState {
  const value = useContext(WorkflowRunContext);
  if (!value) {
    throw new Error('useWorkflowRun must be used inside WorkflowRunProvider');
  }
  return value;
}

/** Optional access for components that can also render outside the studio provider. */
export function useOptionalWorkflowRun(): WorkflowRunState | null {
  return useContext(WorkflowRunContext);
}

export function latestRun(runs: RunRow[], preferredId?: string | null): RunRow | undefined {
  if (preferredId) {
    const preferred = runs.find((run) => run.run_id === preferredId);
    if (preferred) return preferred;
  }
  return [...runs].sort((a, b) => {
    const byTime = (b.created_at ?? '').localeCompare(a.created_at ?? '');
    return byTime || b.run_id.localeCompare(a.run_id);
  })[0];
}

export function useStudioSection() {
  const run = useOptionalWorkflowRun();
  const setSection = useCallback((section: StudioSection) => run?.setSection(section), [run]);
  return { section: run?.section ?? 'orchestrate', setSection };
}
