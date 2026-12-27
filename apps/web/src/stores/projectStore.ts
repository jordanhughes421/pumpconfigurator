import { create } from 'zustand';
import { apiDelete, apiGet, apiPost, apiPutEdit, isEditConflict } from '../lib/api';
import type { CertificationCode } from '@magnum-opus/shared';

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  certifications: CertificationCode[];
  cmtrLevel: string;
  createdAt: string;
  /** The sample project of the guided tour */
  isDemo?: boolean;
  /** Set while the project is archived */
  archivedAt?: string | null;
  _count?: { configurations: number };
}

export interface ProjectDetail extends ProjectSummary {
  api610MaterialClass?: string | null;
  /** Numbers of the quotes that went out; a project with any can be archived but not deleted */
  issuedQuotes?: string[];
  configurations: Array<{
    id: string;
    tagNumber: string | null;
    service: string | null;
    validationStatus: string;
    dutyFlowM3h?: string | number;
    dutyHeadM?: string | number;
    impellerTrimMm?: string | number | null;
    speedRpm?: number | null;
    updatedAt?: string;
    motor?: { modelNumber: string | null; powerKw: string | number } | null;
    pumpSize: {
      sizeDesignation: string;
      model: { modelCode: string; family: { hiTypeCode: string } };
    };
  }>;
}

interface ProjectState {
  projects: ProjectSummary[];
  activeProject: ProjectDetail | null;
  loading: boolean;
  error: string | null;

  fetchProjects: () => Promise<void>;
  fetchProject: (id: string) => Promise<void>;
  createProject: (name: string, certifications: CertificationCode[]) => Promise<ProjectSummary>;
  updateProject: (id: string, data: { name?: string; certifications?: CertificationCode[]; archived?: boolean }) => Promise<void>;
  /** Delete a project with its pumps and draft quotes. Refused once a quote was issued. */
  deleteProject: (id: string) => Promise<void>;
  /** Copy a job: its pumps with everything chosen on them, and its quotes as new drafts. */
  duplicateProject: (id: string, opts: { name?: string; includeQuotes: boolean }) => Promise<{ id: string; pumps: number; quotes: number }>;
}

// Only the newest project fetch is applied; an older, slower answer (another project) is dropped.
let projectSeq = 0;

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  activeProject: null,
  loading: false,
  error: null,

  fetchProjects: async () => {
    set({ loading: true, error: null });
    try {
      const projects = await apiGet<ProjectSummary[]>('/api/projects');
      set({ projects, loading: false });
    } catch (err: any) {
      set({ error: err.message, loading: false });
    }
  },

  fetchProject: async (id) => {
    const seq = ++projectSeq;
    set({ loading: true, error: null });
    try {
      const project = await apiGet<ProjectDetail>(`/api/projects/${id}`);
      if (seq === projectSeq) set({ activeProject: project, loading: false });
    } catch (err: any) {
      if (seq === projectSeq) set({ error: err.message, loading: false });
    }
  },

  createProject: async (name, certifications) => {
    const project = await apiPost<ProjectSummary>('/api/projects', { name, certifications });
    set({ projects: [project, ...get().projects] });
    return project;
  },

  duplicateProject: async (id, { name, includeQuotes }) => {
    const copy = await apiPost<{ id: string; pumps: number; quotes: number }>(`/api/projects/${id}/duplicate`, { name, include_quotes: includeQuotes });
    return copy;
  },

  deleteProject: async (id) => {
    await apiDelete(`/api/projects/${id}`);
    set({ projects: get().projects.filter(p => p.id !== id), activeProject: get().activeProject?.id === id ? null : get().activeProject });
  },

  updateProject: async (id, data) => {
    const shown = get().activeProject?.id === id ? get().activeProject : get().projects.find(p => p.id === id);
    let updated: ProjectDetail;
    try {
      updated = await apiPutEdit<ProjectDetail>(`/api/projects/${id}`, data, shown);
    } catch (err) {
      if (isEditConflict(err) && get().activeProject?.id === id) await get().fetchProject(id);
      throw err;
    }
    // Re-fetch to get full detail with configurations
    if (get().activeProject?.id === id) {
      await get().fetchProject(id);
    }
    set({ projects: get().projects.map(p => p.id === id ? { ...p, ...updated } : p) });
  },
}));
