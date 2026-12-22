import { AnalyzeOptions, SystemStatus } from './types';

// During local development Vite proxies this path to the FastAPI backend,
// keeping browser requests same-origin and avoiding CORS requirements.
const API_BASE = import.meta.env.VITE_API_URL || '/api';

export interface ApiReport {
  id: string;
  filename: string;
  video_url: string | null;
  status: string;
  metadata: {
    duration: number | null;
    frame_count: number | null;
    fps: number | null;
    resolution?: string | null;
    codec?: string | null;
  };
  summary?: Record<string, unknown>;
  created_at?: string | null;
  completed_at?: string | null;
  tracking_id?: string | null;
  error?: string | null;
}

export interface ApiIncident {
  id: string;
  type: string;
  title: string;
  timestamp: number;
  frame_number?: number;
  confidence: number;
  license_plate: string | null;
  ocr_confidence: number | null;
  evidence_url: string | null;
  bounding_box?: [number, number, number, number] | null;
  status: string;
  reward_credits: number;
  details: Record<string, unknown>;
}

export interface Progress {
  frames_read: number;
  frames_total?: number;
  frames_remaining: number;
  current_timestamp: number;
  video_duration: number;
  percent_complete: number;
  estimated_time_remaining: number;
  current_stage: string;
  detections_count?: number;
  live_incidents?: number;
  device?: string;
  inference_mode?: string;
  model_warnings?: string[];
  status: string;
  error: string | null;
}

export interface DashboardResponse {
  submitted: number;
  verified: number;
  pending: number;
  rejected: number;
  rewards: number;
  risk_index: number;
  safety_score: number;
  routes_analyzed: number;
  demo_values?: { risk_index?: boolean; safety_score?: boolean };
  recent_activity?: ApiReport[];
}

export interface Submission {
  tracking_id: string | null;
  submitted_at: string;
  incident_count: number;
  reward_credits: number;
  government_response: string;
  delivery_mode: 'government' | 'mock';
  report_text: string | null;
}

type UploadProgressHandler = (percentComplete: number) => void;

export interface UploadTask {
  promise: Promise<ApiReport>;
  abort: () => void;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || body.errors?.[0] || body.message || `Request failed (${response.status}).`);
  }
  const body = (await response.json()) as T | { data: T };
  return typeof body === 'object' && body !== null && 'data' in body ? body.data : (body as T);
}

export const api = {
  systemStatus: () => request<SystemStatus>('/system/status'),
  uploadWithAbort: (file: File, onProgress?: UploadProgressHandler): UploadTask => {
    const data = new FormData();
    data.append('video', file);
    const xhr = new XMLHttpRequest();
    const promise = new Promise<ApiReport>((resolve, reject) => {
      xhr.open('POST', `${API_BASE}/upload`);
      xhr.responseType = 'json';
      xhr.upload.addEventListener('progress', event => {
        if (!event.lengthComputable) return;
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      });
      xhr.addEventListener('load', () => {
        const body =
          xhr.response ||
          (() => {
            try {
              return JSON.parse(xhr.responseText);
            } catch {
              return {};
            }
          })();
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error(body?.detail || body?.errors?.[0] || `Request failed (${xhr.status}).`));
          return;
        }
        resolve(body && typeof body === 'object' && 'data' in body ? (body.data as ApiReport) : (body as ApiReport));
      });
      xhr.addEventListener('abort', () => reject(new Error('Upload cancelled.')));
      xhr.addEventListener('error', () => reject(new Error('Network error while uploading the video.')));
      xhr.send(data);
    });
    return { promise, abort: () => xhr.abort() };
  },
  analyze: (id: string, options?: AnalyzeOptions) =>
    request(`/analyze/${id}`, {
      method: 'POST',
      headers: options ? { 'Content-Type': 'application/json' } : undefined,
      body: options ? JSON.stringify(options) : undefined,
    }),
  progress: (id: string) => request<Progress>(`/reports/${id}/progress`),
  reports: () => request<ApiReport[]>('/reports'),
  report: (id: string) => request<ApiReport & { incidents?: ApiIncident[] }>(`/reports/${id}`),
  incidents: (id: string) => request<ApiIncident[]>(`/reports/${id}/incidents`),
  approve: (reportId: string, incidentId: string) =>
    request<ApiIncident>(`/reports/${reportId}/incidents/${incidentId}/approve`, { method: 'POST' }),
  reject: (reportId: string, incidentId: string) =>
    request<ApiIncident>(`/reports/${reportId}/incidents/${incidentId}/reject`, { method: 'POST' }),
  submit: (id: string) => request<Submission>(`/reports/${id}/submit`, { method: 'POST' }),
  dashboard: () => request<DashboardResponse>('/dashboard'),
  mediaUrl: (path: string | null) => (path ? `${API_BASE}${path}` : ''),
};
