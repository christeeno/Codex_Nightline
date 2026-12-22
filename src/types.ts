export type ViewState = 'LANDING' | 'UPLOAD' | 'PROCESSING' | 'SUCCESS' | 'CONSOLE' | 'CITIZEN_DASHBOARD';

export type InferenceMode = 'auto' | 'yolo' | 'demo';

export interface AnalyzeOptions {
  mode: InferenceMode;
  confidence?: number;
  iou?: number;
  device?: string;
}

export interface Incident {
  id: string;
  trackingId: string;
  type: 'Helmet Violations' | 'Potholes' | 'Traffic Violations' | 'Triple Riding';
  rawType: string;
  title: string;
  time: string;
  date: string;
  frameNumber?: number;
  severity: 'High' | 'Medium' | 'Low';
  confidence: number;
  licensePlate: string;
  location: string;
  status: 'Pending' | 'Verified' | 'Rejected';
  aiAnalysis: string;
  videoUrl: string;
  thumbnailUrl: string;
  evidenceUrl: string;
  rewardCr: number;
  timestampSeconds?: number;
  ocrConfidence?: number | null;
  plateDetected?: boolean;
  boundingBox?: [number, number, number, number] | null;
  boundingBoxNorm?: [number, number, number, number] | null;
  frameWidth?: number | null;
  frameHeight?: number | null;
  device?: string | null;
  source?: string | null;
}

export interface SubmissionSummary {
  trackingId: string | null;
  submittedAt: string;
  incidentCount: number;
  rewardCredits: number;
  governmentResponse: string;
  deliveryMode: 'government' | 'mock';
  reportText: string | null;
}

export interface RecentActivityItem {
  id: string;
  filename: string;
  status: string;
  createdAt?: string | null;
  duration?: number | null;
  helmetCount?: number;
  potholeCount?: number;
  inferenceMode?: string;
}

export interface DashboardStats {
  submitted: number;
  verified: number;
  pending: number;
  rejected: number;
  rewards: number;
  riskIndex: number;
  safetyScore: number;
  routesAnalyzed: number;
  demoValues?: { risk_index?: boolean; safety_score?: boolean };
  recentActivity: RecentActivityItem[];
}

export interface SystemDeviceInfo {
  requested: string;
  resolved: string;
  cuda_available: boolean;
  gpu_name: string | null;
  vram_total_mb: number | null;
  fallback_reason: string | null;
}

export interface SystemStatus {
  device: SystemDeviceInfo;
  ultralytics_available: boolean;
  paddleocr_available: boolean;
  opencv_available: boolean;
  helmet_weights_path: string;
  helmet_weights_ready: boolean;
  pothole_weights_source: string;
  pothole_weights_ready: boolean;
  demo_inference_enabled: boolean;
  max_upload_size_mb: number;
}
