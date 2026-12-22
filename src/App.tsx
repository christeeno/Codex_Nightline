import { useCallback, useEffect, useState } from 'react';
import { api, ApiIncident, ApiReport, DashboardResponse } from './api';
import { DashboardStats, Incident, SubmissionSummary, SystemStatus, ViewState } from './types';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import LandingView from './components/LandingView';
import UploadView from './components/UploadView';
import ProcessingView from './components/ProcessingView';
import SuccessView from './components/SuccessView';
import ConsoleView from './components/ConsoleView';
import CitizenDashboardView from './components/CitizenDashboardView';

const EMPTY_STATS: DashboardStats = {
  submitted: 0,
  verified: 0,
  pending: 0,
  rejected: 0,
  rewards: 0,
  riskIndex: 12,
  safetyScore: 94,
  routesAnalyzed: 0,
  recentActivity: [],
};

const toIncident = (item: ApiIncident, report: ApiReport | null): Incident => {
  const rawUpper = (item.type || '').toUpperCase();
  const mappedType: Incident['type'] = rawUpper.includes('POTHOLE')
    ? 'Potholes'
    : rawUpper.includes('TRIPLE')
    ? 'Triple Riding'
    : rawUpper.includes('TRAFFIC')
    ? 'Traffic Violations'
    : 'Helmet Violations';

  const details = item.details || {};
  const bboxNorm = Array.isArray(details.bounding_box_norm) && details.bounding_box_norm.length === 4
    ? (details.bounding_box_norm as [number, number, number, number])
    : null;

  return {
    id: item.id,
    trackingId: item.id.slice(0, 8).toUpperCase(),
    type: mappedType,
    rawType: rawUpper || item.type,
    title: item.title,
    time: new Date(Math.max(0, item.timestamp) * 1000).toISOString().slice(14, 19),
    date: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
    frameNumber: item.frame_number,
    severity: item.confidence >= 0.8 ? 'High' : 'Medium',
    confidence: item.confidence * 100,
    licensePlate: item.license_plate || 'UNKNOWN',
    location: 'Dashcam route',
    status:
      item.status.toUpperCase() === 'APPROVED'
        ? 'Verified'
        : item.status.toUpperCase() === 'REJECTED'
        ? 'Rejected'
        : 'Pending',
    aiAnalysis:
      details.source === 'demo_inference'
        ? 'Demo inference result awaiting human confirmation.'
        : 'Model-detected evidence awaiting human reviewer verification.',
    videoUrl: api.mediaUrl(report?.video_url || null),
    thumbnailUrl: api.mediaUrl(item.evidence_url),
    evidenceUrl: api.mediaUrl(item.evidence_url),
    rewardCr: item.reward_credits,
    timestampSeconds: item.timestamp,
    ocrConfidence: item.ocr_confidence,
    plateDetected: Boolean(details.plate_detected),
    boundingBox: item.bounding_box ?? null,
    boundingBoxNorm: bboxNorm,
    frameWidth: typeof details.frame_width === 'number' ? details.frame_width : null,
    frameHeight: typeof details.frame_height === 'number' ? details.frame_height : null,
    device: typeof details.device === 'string' ? details.device : null,
    source: typeof details.source === 'string' ? details.source : null,
  };
};

const toStats = (data: DashboardResponse): DashboardStats => ({
  submitted: data.submitted,
  verified: data.verified,
  pending: data.pending,
  rejected: data.rejected,
  rewards: data.rewards,
  riskIndex: data.risk_index,
  safetyScore: data.safety_score,
  routesAnalyzed: data.routes_analyzed,
  demoValues: data.demo_values,
  recentActivity: (data.recent_activity || []).map(item => ({
    id: item.id,
    filename: item.filename,
    status: item.status,
    createdAt: item.created_at ?? null,
    duration: item.metadata?.duration ?? null,
    helmetCount: typeof item.summary?.helmet_violations === 'number' ? item.summary.helmet_violations : undefined,
    potholeCount: typeof item.summary?.potholes === 'number' ? item.summary.potholes : undefined,
    inferenceMode: typeof item.summary?.inference_mode === 'string' ? item.summary.inference_mode : undefined,
  })),
});

export default function App() {
  const [view, setView] = useState<ViewState>('LANDING');
  const [report, setReport] = useState<ApiReport | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [submission, setSubmission] = useState<SubmissionSummary | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [statusOffline, setStatusOffline] = useState(false);

  const refreshDashboard = useCallback(async () => {
    try {
      setStats(toStats(await api.dashboard()));
    } catch {
      /* dashboard remains usable when backend is temporarily offline */
    }
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      setSystemStatus(await api.systemStatus());
      setStatusOffline(false);
    } catch {
      setStatusOffline(true);
    }
  }, []);

  useEffect(() => {
    void refreshDashboard();
    void refreshSystemStatus();
  }, [refreshDashboard, refreshSystemStatus]);

  const loadIncidents = useCallback(async () => {
    if (!report) return;
    const [freshReport, values] = await Promise.all([
      api.report(report.id).catch(() => report),
      api.incidents(report.id),
    ]);
    setReport(freshReport);
    setIncidents(values.map(item => toIncident(item, freshReport)));
    await refreshDashboard();
  }, [report, refreshDashboard]);

  const handleOpenReport = useCallback(
    async (reportId: string) => {
      try {
        const fetched = await api.report(reportId);
        const items = fetched.incidents ?? (await api.incidents(reportId));
        setReport(fetched);
        setIncidents(items.map(item => toIncident(item, fetched)));
        setSubmission(null);
        setView(fetched.status === 'PROCESSING' ? 'PROCESSING' : 'CONSOLE');
      } catch {
        setView('CONSOLE');
      }
    },
    []
  );

  const handleUploaded = (nextReport: ApiReport) => {
    setReport(nextReport);
    setIncidents([]);
    setSubmission(null);
  };

  const handleReview = async (incidentId: string, action: 'APPROVE' | 'REJECT') => {
    if (!report) return;
    const updated =
      action === 'APPROVE'
        ? await api.approve(report.id, incidentId)
        : await api.reject(report.id, incidentId);
    setIncidents(current => current.map(item => (item.id === incidentId ? toIncident(updated, report) : item)));
    await refreshDashboard();
  };

  const handleSubmit = async () => {
    if (!report) return;
    const result = await api.submit(report.id);
    setSubmission({
      trackingId: result.tracking_id,
      submittedAt: result.submitted_at,
      incidentCount: result.incident_count,
      rewardCredits: result.reward_credits,
      governmentResponse: result.government_response,
      deliveryMode: result.delivery_mode,
      reportText: result.report_text,
    });
    await refreshDashboard();
    setView('SUCCESS');
  };

  const content = () => {
    switch (view) {
      case 'LANDING':
        return <LandingView setView={setView} systemStatus={systemStatus} />;
      case 'UPLOAD':
        return (
          <UploadView
            setView={setView}
            onUploadComplete={handleUploaded}
            systemStatus={systemStatus}
          />
        );
      case 'PROCESSING':
        return <ProcessingView setView={setView} report={report} onCompleted={loadIncidents} />;
      case 'CONSOLE':
        return (
          <ConsoleView
            setView={setView}
            report={report}
            incidents={incidents}
            onReview={handleReview}
            onSubmit={handleSubmit}
            canSubmit={incidents.some(item => item.status === 'Verified')}
          />
        );
      case 'SUCCESS':
        return (
          <SuccessView
            setView={setView}
            fileName={report?.filename || 'dashcam footage'}
            submission={submission}
          />
        );
      case 'CITIZEN_DASHBOARD':
        return (
          <CitizenDashboardView
            setView={setView}
            stats={stats}
            systemStatus={systemStatus}
            onOpenReport={id => void handleOpenReport(id)}
          />
        );
      default:
        return <LandingView setView={setView} systemStatus={systemStatus} />;
    }
  };

  const hasSideBar = view === 'CONSOLE' || view === 'CITIZEN_DASHBOARD';
  const hasHeader = view === 'LANDING' || view === 'UPLOAD' || view === 'SUCCESS';

  if (hasSideBar) {
    return (
      <div className="flex h-screen overflow-hidden bg-[#F0EEE9] font-sans">
        <Sidebar
          currentView={view}
          setView={setView}
          systemStatus={systemStatus}
          onEmergencyTrigger={() => alert('Emergency SOS broadcast is a demo-only action.')}
        />
        <div className="flex-1 flex flex-col overflow-hidden relative">{content()}</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F0EEE9] relative overflow-x-hidden font-sans">
      {hasHeader && (
        <Header
          currentView={view}
          setView={setView}
          systemStatus={systemStatus}
          statusOffline={statusOffline}
        />
      )}
      <div className="w-full">{content()}</div>
    </div>
  );
}
