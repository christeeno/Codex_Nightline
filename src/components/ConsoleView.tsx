import React, { useEffect, useRef, useState } from 'react';
import { ViewState, Incident } from '../types';
import { ApiReport } from '../api';
import {
  Check,
  X,
  Search,
  Send,
  Upload,
  Play,
  ImageOff,
  Film,
} from 'lucide-react';

interface ConsoleViewProps {
  setView: (view: ViewState) => void;
  report: ApiReport | null;
  incidents: Incident[];
  onReview: (incidentId: string, action: 'APPROVE' | 'REJECT') => Promise<void>;
  onSubmit: () => Promise<void>;
  canSubmit: boolean;
}

export default function ConsoleView({
  setView,
  report,
  incidents,
  onReview,
  onSubmit,
  canSubmit,
}: ConsoleViewProps) {
  const [selectedId, setSelectedId] = useState<string>(incidents[0]?.id || '');
  const [filterType, setFilterType] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [mediaMode, setMediaMode] = useState<'evidence' | 'video'>('evidence');

  const videoRef = useRef<HTMLVideoElement>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const selectTimerRef = useRef<number | undefined>(undefined);

  const filteredIncidents = incidents.filter(inc => {
    const matchesFilter = filterType === 'All' || inc.type === filterType;
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      inc.title.toLowerCase().includes(query) ||
      inc.licensePlate.toLowerCase().includes(query) ||
      inc.trackingId.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  const activeIncident =
    filteredIncidents.find(inc => inc.id === selectedId) ||
    incidents.find(inc => inc.id === selectedId) ||
    filteredIncidents[0] ||
    incidents[0];

  useEffect(() => {
    if (incidents.length > 0 && !incidents.some(item => item.id === selectedId)) {
      setSelectedId(incidents[0].id);
    }
  }, [incidents, selectedId]);

  useEffect(() => {
    setImgFailed(false);
  }, [activeIncident?.id, activeIncident?.evidenceUrl]);

  useEffect(() => {
    if (activeIncident && videoRef.current && activeIncident.timestampSeconds !== undefined) {
      videoRef.current.currentTime = activeIncident.timestampSeconds;
    }
  }, [activeIncident, mediaMode]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
      if (selectTimerRef.current !== undefined) window.clearTimeout(selectTimerRef.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== undefined) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3200);
  };

  const handleAction = async (id: string, action: 'APPROVE' | 'REJECT') => {
    const inc = incidents.find(i => i.id === id);
    if (!inc || reviewing) return;
    if (inc.status !== 'Pending') {
      showToast(`Already marked as ${inc.status}.`);
      return;
    }
    setReviewing(true);
    try {
      await onReview(id, action);
      showToast(action === 'APPROVE' ? `Approved (+${inc.rewardCr} Cr).` : 'Rejected as false positive.');
      const nextPending = incidents.find(item => item.id !== id && item.status === 'Pending');
      if (nextPending) {
        if (selectTimerRef.current !== undefined) window.clearTimeout(selectTimerRef.current);
        selectTimerRef.current = window.setTimeout(() => setSelectedId(nextPending.id), 250);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Unable to save review.');
    } finally {
      setReviewing(false);
    }
  };

  const handleSubmit = async () => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  // Keyboard review shortcuts (A = approve, R = reject, J/K = next/prev)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!activeIncident) return;
      const idx = filteredIncidents.findIndex(item => item.id === activeIncident.id);
      if (event.key === 'j' || event.key === 'J') {
        if (idx >= 0 && idx < filteredIncidents.length - 1) setSelectedId(filteredIncidents[idx + 1].id);
      } else if (event.key === 'k' || event.key === 'K') {
        if (idx > 0) setSelectedId(filteredIncidents[idx - 1].id);
      } else if ((event.key === 'a' || event.key === 'A') && activeIncident.status === 'Pending') {
        void handleAction(activeIncident.id, 'APPROVE');
      } else if ((event.key === 'r' || event.key === 'R') && activeIncident.status === 'Pending') {
        void handleAction(activeIncident.id, 'REJECT');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pendingCount = incidents.filter(i => i.status === 'Pending').length;
  const approvedCount = incidents.filter(i => i.status === 'Verified').length;
  const helmetCount = incidents.filter(i => i.type === 'Helmet Violations').length;
  const potholeCount = incidents.filter(i => i.type === 'Potholes').length;
  const modelWarnings = Array.isArray(report?.summary?.model_warnings)
    ? (report?.summary?.model_warnings as string[])
    : [];

  const bbox = activeIncident?.boundingBoxNorm ?? null;

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden bg-[#F0EEE9] text-[#0A0A0A]">
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 border-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F0EEE9] px-5 py-3 font-mono text-xs uppercase tracking-wider brutal-card-shadow-signal"
        >
          ■ {toastMessage}
        </div>
      )}

      {/* Workspace top bar */}
      <header className="shrink-0 min-h-16 px-4 md:px-6 py-2.5 border-b-2 border-[#0A0A0A] bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-lg md:text-xl font-bold uppercase tracking-tight truncate">
            Verification Console
          </h1>
          <p className="font-mono text-[10px] text-[#52524E] uppercase tracking-wider truncate tnum">
            {report ? `REPORT ${report.id.slice(0, 8).toUpperCase()} // ${report.filename}` : 'NO ACTIVE REPORT'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => void handleSubmit()}
            disabled={!canSubmit || submitting}
            className={`px-4 py-2 border-2 border-[#0A0A0A] font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-2 ${
              canSubmit && !submitting
                ? 'brutal-btn bg-[#0A7A3E] text-white cursor-pointer'
                : 'bg-[#E2DFD8] text-[#7A7A75] cursor-not-allowed'
            }`}
          >
            <Send size={13} strokeWidth={2.5} />
            {submitting ? 'Sending...' : `Submit (${approvedCount})`}
          </button>
          <button
            onClick={() => setView('UPLOAD')}
            className="px-3.5 py-2 border-2 border-[#0A0A0A] bg-[#FAF9F6] hover:bg-[#0A0A0A] hover:text-[#F0EEE9] font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Upload size={13} strokeWidth={2.5} />
            <span className="hidden sm:inline">New Video</span>
          </button>
        </div>
      </header>

      {/* Main split */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Left queue & filters */}
        <section className="w-full lg:w-[360px] shrink-0 border-b-2 lg:border-b-0 lg:border-r-2 border-[#0A0A0A] flex flex-col overflow-hidden bg-[#F0EEE9] max-h-[42vh] lg:max-h-none">
          {/* Summary counts */}
          <div className="grid grid-cols-4 border-b-2 border-[#0A0A0A] bg-[#FAF9F6] font-mono tnum">
            {[
              { k: 'PEND', v: pendingCount },
              { k: 'APPR', v: approvedCount },
              { k: 'HELM', v: helmetCount },
              { k: 'POTH', v: potholeCount },
            ].map((s, idx) => (
              <div key={s.k} className={`p-2.5 text-center ${idx < 3 ? 'border-r border-[#0A0A0A]' : ''}`}>
                <div className="text-[9px] text-[#52524E] font-bold">{s.k}</div>
                <div className="text-lg font-bold leading-tight">{s.v}</div>
              </div>
            ))}
          </div>

          {/* Search & filter */}
          <div className="p-3 border-b-2 border-[#0A0A0A] space-y-2.5 bg-[#FAF9F6]">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-[#52524E]" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search ID, title, or plate..."
                className="w-full pl-9 pr-3 py-2 border-2 border-[#0A0A0A] bg-[#F0EEE9] font-mono text-xs focus:bg-white focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-3 border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase">
              {['All', 'Helmet Violations', 'Potholes'].map((cat, idx) => (
                <button
                  key={cat}
                  onClick={() => setFilterType(cat)}
                  className={`py-1.5 cursor-pointer transition-colors ${idx < 2 ? 'border-r border-[#0A0A0A]' : ''} ${
                    filterType === cat ? 'bg-[#0A0A0A] text-[#F0EEE9]' : 'bg-[#FAF9F6] text-[#0A0A0A] hover:bg-[#E7E4DC]'
                  }`}
                >
                  {cat === 'Helmet Violations' ? 'Helmet' : cat}
                </button>
              ))}
            </div>
          </div>

          {/* Incident rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#0A0A0A]">
            {filteredIncidents.length === 0 ? (
              <div className="p-8 text-center font-mono text-xs text-[#52524E] space-y-2">
                <p className="font-bold uppercase text-[#0A0A0A]">No incidents in queue</p>
                {modelWarnings.length > 0 ? (
                  <p className="text-[11px] text-[#CC3100]">{modelWarnings[0]}</p>
                ) : (
                  <p className="text-[11px]">
                    {incidents.length === 0
                      ? 'Analysis returned zero detections matching active thresholds.'
                      : 'Adjust search or category filter.'}
                  </p>
                )}
              </div>
            ) : (
              filteredIncidents.map(inc => {
                const selected = activeIncident?.id === inc.id;
                return (
                  <button
                    key={inc.id}
                    onClick={() => setSelectedId(inc.id)}
                    className={`w-full text-left p-4 cursor-pointer transition-colors block ${
                      selected ? 'bg-[#0A0A0A] text-[#F0EEE9]' : 'bg-[#F0EEE9] hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[10px] uppercase tracking-wider flex items-center gap-2">
                          <span
                            className={`w-2 h-2 inline-block ${
                              inc.type === 'Potholes' ? 'bg-[#F59E0B]' : 'bg-[#FF3D00]'
                            }`}
                          />
                          <span className={selected ? 'text-[#F0EEE9]/70' : 'text-[#52524E]'}>
                            {inc.trackingId} // {inc.time}
                          </span>
                        </div>
                        <div className="font-display font-bold text-sm uppercase mt-1 truncate">
                          {inc.title}
                        </div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase border shrink-0 ${
                          inc.status === 'Verified'
                            ? 'bg-[#0A7A3E] text-white border-[#0A7A3E]'
                            : inc.status === 'Rejected'
                            ? 'bg-[#52524E] text-white border-[#52524E]'
                            : selected
                            ? 'border-[#FF3D00] text-[#FF3D00]'
                            : 'border-[#0A0A0A] text-[#0A0A0A]'
                        }`}
                      >
                        {inc.status}
                      </span>
                    </div>
                    <div
                      className={`mt-2 pt-2 border-t flex justify-between font-mono text-[10px] tnum ${
                        selected ? 'border-[#F0EEE9]/20 text-[#F0EEE9]/80' : 'border-[#0A0A0A]/20 text-[#52524E]'
                      }`}
                    >
                      <span>PLATE: {inc.licensePlate}</span>
                      <span className={selected ? 'text-[#FF3D00] font-bold' : 'font-bold text-[#0A0A0A]'}>
                        {inc.confidence.toFixed(1)}%
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right evidence inspection pane */}
        <section className="flex-1 overflow-y-auto p-4 md:p-6 bg-[#FAF9F6] flex flex-col gap-5">
          {!activeIncident ? (
            <div className="flex-1 border-2 border-dashed border-[#0A0A0A] flex flex-col items-center justify-center p-10 text-center gap-4">
              <p className="font-display text-2xl font-bold uppercase">Ready For Review</p>
              <p className="font-mono text-xs text-[#52524E] max-w-md">
                {modelWarnings.length > 0
                  ? modelWarnings.join(' ')
                  : 'No incidents were detected in this report. Upload footage with local YOLO weights configured to generate evidence items.'}
              </p>
              <button
                onClick={() => setView('UPLOAD')}
                className="brutal-btn px-6 py-3 bg-[#FF3D00] text-white border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-widest cursor-pointer"
              >
                Upload Another Clip
              </button>
            </div>
          ) : (
            <>
              {/* Media header toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#FF3D00]">
                    {activeIncident.type} // FRAME {activeIncident.frameNumber ?? '--'}
                  </span>
                  <h2 className="font-display text-2xl font-bold uppercase tracking-tight">
                    {activeIncident.title}
                  </h2>
                </div>
                <div className="flex border-2 border-[#0A0A0A] font-mono text-[10px] font-bold uppercase">
                  <button
                    onClick={() => setMediaMode('evidence')}
                    className={`px-3 py-1.5 cursor-pointer border-r border-[#0A0A0A] ${
                      mediaMode === 'evidence' ? 'bg-[#0A0A0A] text-[#F0EEE9]' : 'bg-[#FAF9F6]'
                    }`}
                  >
                    Evidence Frame
                  </button>
                  <button
                    onClick={() => setMediaMode('video')}
                    disabled={!activeIncident.videoUrl}
                    className={`px-3 py-1.5 flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                      mediaMode === 'video' ? 'bg-[#0A0A0A] text-[#F0EEE9]' : 'bg-[#FAF9F6]'
                    }`}
                  >
                    <Film size={12} />
                    Source Video
                  </button>
                </div>
              </div>

              {/* Frame viewer with REAL bounding box overlay */}
              <div className="w-full aspect-video border-2 border-[#0A0A0A] bg-[#0A0A0A] relative overflow-hidden">
                {mediaMode === 'video' && activeIncident.videoUrl ? (
                  <video
                    ref={videoRef}
                    src={activeIncident.videoUrl}
                    controls
                    className="w-full h-full object-contain"
                  />
                ) : activeIncident.evidenceUrl && !imgFailed ? (
                  <>
                    <img
                      alt={`${activeIncident.title} evidence frame`}
                      src={activeIncident.evidenceUrl}
                      onError={() => setImgFailed(true)}
                      className="w-full h-full object-contain"
                    />
                    {bbox && (
                      <div
                        className="absolute border-2 border-[#FF3D00] bg-[#FF3D00]/15 pointer-events-none"
                        style={{
                          left: `${bbox[0] * 100}%`,
                          top: `${bbox[1] * 100}%`,
                          width: `${Math.max(0.02, bbox[2] - bbox[0]) * 100}%`,
                          height: `${Math.max(0.02, bbox[3] - bbox[1]) * 100}%`,
                        }}
                      >
                        <span className="absolute -top-5 left-0 bg-[#FF3D00] text-white px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase whitespace-nowrap">
                          {activeIncident.rawType} {activeIncident.confidence.toFixed(1)}%
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[#F0EEE9]/60 font-mono text-xs gap-2 p-6 text-center">
                    <ImageOff size={28} />
                    <span>Evidence image unavailable for this incident.</span>
                    {activeIncident.videoUrl && (
                      <button
                        onClick={() => setMediaMode('video')}
                        className="mt-2 px-3 py-1.5 border border-[#FF3D00] text-[#FF3D00] font-mono text-[10px] uppercase font-bold cursor-pointer flex items-center gap-1"
                      >
                        <Play size={11} /> Jump to Video @ {activeIncident.time}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Telemetry cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 border-2 border-[#0A0A0A] bg-[#F0EEE9] font-mono tnum">
                <div className="p-3.5 border-b md:border-b-0 border-r border-[#0A0A0A]">
                  <span className="block text-[9px] uppercase text-[#52524E]">Confidence</span>
                  <span className="text-xl font-bold text-[#FF3D00]">
                    {activeIncident.confidence.toFixed(1)}%
                  </span>
                </div>
                <div className="p-3.5 border-b md:border-b-0 md:border-r border-[#0A0A0A]">
                  <span className="block text-[9px] uppercase text-[#52524E]">License Plate</span>
                  <span className="text-lg font-bold tracking-wider">{activeIncident.licensePlate}</span>
                </div>
                <div className="p-3.5 border-r border-[#0A0A0A]">
                  <span className="block text-[9px] uppercase text-[#52524E]">OCR Conf</span>
                  <span className="text-xl font-bold">
                    {activeIncident.ocrConfidence ? `${(activeIncident.ocrConfidence * 100).toFixed(0)}%` : 'N/A'}
                  </span>
                </div>
                <div className="p-3.5">
                  <span className="block text-[9px] uppercase text-[#52524E]">Device / Time</span>
                  <span className="text-sm font-bold block mt-1">
                    {(activeIncident.device || 'cpu').toUpperCase()} @ {activeIncident.time}
                  </span>
                </div>
              </div>

              <div className="border-2 border-[#0A0A0A] p-4 bg-[#FAF9F6] font-mono text-xs space-y-1">
                <div className="text-[10px] font-bold uppercase text-[#52524E]">
                  Diagnostic Metadata // Keys: [A] Approve [R] Reject [J/K] Step
                </div>
                <p className="text-[#0A0A0A]">{activeIncident.aiAnalysis}</p>
                <p className="text-[11px] text-[#52524E]">
                  BBox: {bbox ? `[${bbox.map(n => n.toFixed(3)).join(', ')}]` : 'none recorded'} • Source:{' '}
                  {activeIncident.source || 'approved_model'}
                </p>
              </div>

              {/* Decision bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-auto pt-2">
                <button
                  onClick={() => void handleAction(activeIncident.id, 'REJECT')}
                  disabled={activeIncident.status !== 'Pending' || reviewing}
                  className={`py-3.5 px-5 border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 ${
                    activeIncident.status === 'Pending' && !reviewing
                      ? 'brutal-btn bg-[#FAF9F6] hover:bg-[#0A0A0A] hover:text-white cursor-pointer'
                      : 'bg-[#E2DFD8] text-[#7A7A75] cursor-not-allowed'
                  }`}
                >
                  <X size={15} strokeWidth={2.5} />
                  Reject False Positive [R]
                </button>
                <button
                  onClick={() => void handleAction(activeIncident.id, 'APPROVE')}
                  disabled={activeIncident.status !== 'Pending' || reviewing}
                  className={`py-3.5 px-5 border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-widest flex items-center justify-center gap-2 ${
                    activeIncident.status === 'Pending' && !reviewing
                      ? 'brutal-btn bg-[#FF3D00] text-white cursor-pointer'
                      : 'bg-[#E2DFD8] text-[#7A7A75] cursor-not-allowed'
                  }`}
                >
                  <Check size={15} strokeWidth={2.5} />
                  Approve Citation [A]
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
