import React, { useEffect, useState } from 'react';
import { ViewState } from '../types';
import { AlertTriangle, Check, RotateCcw, ArrowLeft } from 'lucide-react';
import { api, ApiReport } from '../api';
import PipelineCube3D from './PipelineCube3D';

interface ProcessingViewProps {
  setView: (view: ViewState) => void;
  report: ApiReport | null;
  onCompleted: () => Promise<void>;
}

export default function ProcessingView({ setView, report, onCompleted }: ProcessingViewProps) {
  const [progress, setProgress] = useState(0);
  const [framesRead, setFramesRead] = useState(0);
  const [framesTotal, setFramesTotal] = useState(report?.metadata.frame_count || 0);
  const [estCompletion, setEstCompletion] = useState('--:--');
  const [stageText, setStageText] = useState('Queued for worker');
  const [detectionsCount, setDetectionsCount] = useState(0);
  const [liveIncidents, setLiveIncidents] = useState(0);
  const [device, setDevice] = useState('auto');
  const [inferenceMode, setInferenceMode] = useState('auto');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [pollEpoch, setPollEpoch] = useState(0);

  useEffect(() => {
    if (!report) {
      setView('UPLOAD');
      return;
    }

    let cancelled = false;
    let timerId: number | undefined;

    // Recursive setTimeout avoids overlapping requests and duplicate transitions
    // while await onCompleted() is in flight.
    const poll = async () => {
      try {
        const data = await api.progress(report.id);
        if (cancelled) return;

        setProgress(data.percent_complete);
        setFramesRead(data.frames_read);
        if (data.frames_total) setFramesTotal(data.frames_total);
        const seconds = Math.max(0, Math.ceil(data.estimated_time_remaining || 0));
        setEstCompletion(`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`);
        setStageText(data.current_stage || 'Processing');
        setDetectionsCount(data.detections_count ?? 0);
        setLiveIncidents(data.live_incidents ?? 0);
        if (data.device) setDevice(data.device);
        if (data.inference_mode) setInferenceMode(data.inference_mode);
        if (Array.isArray(data.model_warnings)) setWarnings(data.model_warnings);

        if (data.status === 'READY_FOR_REVIEW' || data.status === 'completed') {
          setFailed(false);
          setErrorMessage(null);
          try {
            await onCompleted();
          } catch (loadErr) {
            setErrorMessage(loadErr instanceof Error ? loadErr.message : 'Unable to load incidents.');
          }
          if (!cancelled) setView('CONSOLE');
          return;
        }

        if (data.status === 'FAILED' || data.status === 'failed') {
          setFailed(true);
          setErrorMessage(data.error || 'Analysis failed. Inspect backend logs or retry.');
          return;
        }

        timerId = window.setTimeout(() => void poll(), 900);
      } catch (err) {
        if (cancelled) return;
        setStageText('Connection interrupted — retrying...');
        setErrorMessage(err instanceof Error ? err.message : 'Unable to reach backend progress endpoint.');
        timerId = window.setTimeout(() => void poll(), 1800);
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [onCompleted, report, setView, pollEpoch]);

  const retryAnalysis = async () => {
    if (!report || retrying) return;
    setRetrying(true);
    setErrorMessage(null);
    try {
      await api.analyze(report.id, { mode: 'auto' });
      setFailed(false);
      setProgress(0);
      setFramesRead(0);
      setDetectionsCount(0);
      setLiveIncidents(0);
      setWarnings([]);
      setStageText('Restarting analysis...');
      setPollEpoch(v => v + 1);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not restart analysis.');
    } finally {
      setRetrying(false);
    }
  };

  const phaseIndex = failed ? -1 : progress < 10 ? 0 : progress < 55 ? 1 : progress < 95 ? 2 : 3;

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F0EEE9] flex flex-col justify-between">
      {/* Top strip */}
      <header className="px-6 md:px-10 h-16 border-b-2 border-[#F0EEE9]/25 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 font-mono text-xs uppercase tracking-widest min-w-0">
          <span className={`w-3 h-3 inline-block shrink-0 ${failed ? 'bg-[#FF3D00]' : 'bg-[#FF3D00] brutal-blink'}`} />
          <span className="font-bold truncate">{report?.filename || 'dashcam_video'}</span>
          <span className="hidden sm:inline text-[#F0EEE9]/45">//</span>
          <span className="hidden sm:inline text-[#F0EEE9]/70">{device.toUpperCase()}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {progress >= 100 && !failed && (
            <button
              onClick={() => {
                void onCompleted().finally(() => setView('CONSOLE'));
              }}
              className="px-4 py-2 bg-[#0A7A3E] text-white border-2 border-[#F0EEE9] font-mono text-[11px] font-bold uppercase tracking-wider cursor-pointer"
            >
              Open Verification Console →
            </button>
          )}
          {failed && (
            <button
              onClick={() => void retryAnalysis()}
              disabled={retrying}
              className="px-4 py-2 bg-[#FF3D00] text-white border-2 border-[#F0EEE9] font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw size={13} />
              {retrying ? 'Restarting...' : 'Retry'}
            </button>
          )}
          <button
            onClick={() => setView('UPLOAD')}
            className="px-4 py-2 border-2 border-[#F0EEE9]/40 hover:border-[#F0EEE9] font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft size={13} />
            Back
          </button>
        </div>
      </header>

      {/* Main grid */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Phase readout + real counters */}
        <div className="lg:col-span-5 p-6 md:p-10 border-b-2 lg:border-b-0 lg:border-r-2 border-[#F0EEE9]/25 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#FF3D00] font-bold">
                {failed ? 'WORKER ERROR' : `MODE: ${inferenceMode.toUpperCase()}`}
              </span>
              <h1 className="font-display text-5xl md:text-7xl font-bold tracking-tighter tnum mt-2 leading-none">
                {failed ? 'HALT' : `${Math.round(progress)}%`}
              </h1>
              <p className="font-mono text-xs text-[#F0EEE9]/70 mt-3 uppercase tracking-wider">
                {stageText}
              </p>
            </div>

            {/* Brutalist linear bar */}
            <div className="w-full h-5 border-2 border-[#F0EEE9] bg-[#161616]">
              <div
                className={`h-full transition-all duration-300 ${failed ? 'bg-[#FF3D00]/40' : 'bg-[#FF3D00]'}`}
                style={{ width: `${failed ? 100 : Math.min(100, progress)}%` }}
              />
            </div>

            {/* Pipeline stages */}
            <ol className="space-y-2 font-mono text-xs uppercase tracking-wider">
              {[
                '01 Video Validation & Queue',
                '02 Traffic & Helmet Pass (5 FPS)',
                '03 Pothole ROI Scan (2 FPS)',
                '04 Evidence Packaging & Commit',
              ].map((label, idx) => {
                const done = !failed && phaseIndex > idx;
                const active = !failed && phaseIndex === idx;
                return (
                  <li
                    key={label}
                    className={`flex items-center justify-between px-3 py-2.5 border ${
                      active
                        ? 'border-[#FF3D00] bg-[#FF3D00]/15 text-white font-bold'
                        : done
                        ? 'border-[#0A7A3E] text-[#4ade80]'
                        : 'border-[#F0EEE9]/15 text-[#F0EEE9]/45'
                    }`}
                  >
                    <span>{label}</span>
                    {done && <Check size={14} strokeWidth={3} />}
                    {active && <span className="w-2 h-2 bg-[#FF3D00] brutal-blink" />}
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Real telemetry counters */}
          <div className="grid grid-cols-2 gap-3 font-mono tnum">
            <div className="border border-[#F0EEE9]/25 p-3">
              <span className="block text-[9px] uppercase text-[#F0EEE9]/50">Frames Read</span>
              <span className="text-xl font-bold">
                {framesRead.toLocaleString()}
                <span className="text-xs text-[#F0EEE9]/45 font-normal"> / {framesTotal.toLocaleString()}</span>
              </span>
            </div>
            <div className="border border-[#F0EEE9]/25 p-3">
              <span className="block text-[9px] uppercase text-[#F0EEE9]/50">ETA</span>
              <span className="text-xl font-bold text-[#FF3D00]">{estCompletion}</span>
            </div>
            <div className="border border-[#F0EEE9]/25 p-3">
              <span className="block text-[9px] uppercase text-[#F0EEE9]/50">Raw Detections</span>
              <span className="text-xl font-bold">{detectionsCount}</span>
            </div>
            <div className="border border-[#F0EEE9]/25 p-3">
              <span className="block text-[9px] uppercase text-[#F0EEE9]/50">Unique Incidents</span>
              <span className="text-xl font-bold">{liveIncidents}</span>
            </div>
          </div>
        </div>

        {/* Right: 3D Frame Stack + Warnings */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="px-5 py-2.5 border-b border-[#F0EEE9]/20 font-mono text-[10px] uppercase tracking-widest flex justify-between">
            <span>3D Frame-Sampling Stack</span>
            <span className="text-[#F0EEE9]/50">GREEN = SCANNED // ORANGE = ACTIVE</span>
          </div>
          <PipelineCube3D progress={progress} failed={failed} className="w-full h-[320px] lg:flex-1" />

          {(errorMessage || warnings.length > 0) && (
            <div className="p-5 border-t-2 border-[#F0EEE9]/25 space-y-2 bg-[#141414] font-mono text-xs">
              {errorMessage && (
                <div className="flex items-start gap-2.5 text-[#FF3D00]">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2.5 text-[#F5C542] text-[11px]">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
