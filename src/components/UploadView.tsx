import React, { useRef, useState } from 'react';
import { AnalyzeOptions, InferenceMode, SystemStatus, ViewState } from '../types';
import { Upload, X, Cpu, Play, Check, AlertTriangle } from 'lucide-react';
import { api, ApiReport, UploadTask } from '../api';

interface UploadViewProps {
  setView: (view: ViewState) => void;
  onUploadComplete: (report: ApiReport) => void;
  systemStatus: SystemStatus | null;
}

const formatDuration = (seconds: number | null | undefined) => {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export default function UploadView({ setView, onUploadComplete, systemStatus }: UploadViewProps) {
  const [isDragActive, setIsDragActive] = useState(false);
  const [file, setFile] = useState<{ name: string; size: string } | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState('Idle');
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ApiReport | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  // Explicit YOLO mode & inference parameters sent to POST /analyze/:id
  const [mode, setMode] = useState<InferenceMode>('auto');
  const [confidence, setConfidence] = useState(0.35);
  const [iou, setIou] = useState(0.45);
  const [device, setDevice] = useState<string>('auto');

  const inputRef = useRef<HTMLInputElement>(null);
  const activeUploadRef = useRef<UploadTask | null>(null);

  const maxUploadMb = systemStatus?.max_upload_size_mb ?? 500;

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setIsDragActive(true);
    else if (e.type === 'dragleave') setIsDragActive(false);
  };

  const processFile = async (selectedFile: File) => {
    activeUploadRef.current?.abort();
    const formattedSize = `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`;
    setFile({ name: selectedFile.name, size: formattedSize });
    setReport(null);
    setError(null);
    setProgress(0);
    setUploadStatus('Uploading stream...');

    const task = api.uploadWithAbort(selectedFile, percentComplete => {
      setProgress(percentComplete);
      setUploadStatus(percentComplete >= 99 ? 'Validating OpenCV headers...' : 'Uploading stream...');
    });
    activeUploadRef.current = task;

    try {
      const uploaded = await task.promise;
      if (activeUploadRef.current !== task) return;
      activeUploadRef.current = null;
      setProgress(100);
      setUploadStatus('Validated & queued');
      setReport(uploaded);
      onUploadComplete(uploaded);
    } catch (uploadError) {
      if (activeUploadRef.current !== task) return;
      activeUploadRef.current = null;
      setProgress(0);
      const message = uploadError instanceof Error ? uploadError.message : 'Upload failed.';
      if (message !== 'Upload cancelled.') {
        setError(message);
        setUploadStatus('Failed');
      } else {
        setUploadStatus('Cancelled');
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) void processFile(dropped);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) void processFile(selected);
  };

  const cancelUpload = () => {
    activeUploadRef.current?.abort();
    activeUploadRef.current = null;
    setFile(null);
    setProgress(0);
    setReport(null);
    setError(null);
    setUploadStatus('Idle');
    if (inputRef.current) inputRef.current.value = '';
  };

  const startAnalysis = async () => {
    if (!report || progress < 100 || isStarting) return;
    setIsStarting(true);
    setError(null);
    const options: AnalyzeOptions = { mode, confidence, iou, device };
    try {
      await api.analyze(report.id, options);
      setView('PROCESSING');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start analysis.');
    } finally {
      setIsStarting(false);
    }
  };

  const statusRows = [
    {
      label: 'Compute Device',
      ok: Boolean(systemStatus?.device.cuda_available),
      value: systemStatus
        ? systemStatus.device.cuda_available
          ? `${systemStatus.device.gpu_name || 'CUDA'} (${systemStatus.device.vram_total_mb ?? '?'} MB)`
          : 'CPU Fallback'
        : 'Checking...',
    },
    {
      label: 'Ultralytics YOLO',
      ok: Boolean(systemStatus?.ultralytics_available),
      value: systemStatus ? (systemStatus.ultralytics_available ? 'Installed' : 'Missing') : '...',
    },
    {
      label: 'Helmet Weights',
      ok: Boolean(systemStatus?.helmet_weights_ready),
      value: systemStatus ? (systemStatus.helmet_weights_ready ? 'Local Ready' : 'Not Found') : '...',
    },
    {
      label: 'Pothole Weights',
      ok: Boolean(systemStatus?.pothole_weights_ready),
      value: systemStatus ? (systemStatus.pothole_weights_ready ? 'Cached' : 'Remote/Missing') : '...',
    },
    {
      label: 'PaddleOCR',
      ok: Boolean(systemStatus?.paddleocr_available),
      value: systemStatus ? (systemStatus.paddleocr_available ? 'Installed' : 'Missing') : '...',
    },
    {
      label: 'OpenCV Decoder',
      ok: Boolean(systemStatus?.opencv_available),
      value: systemStatus ? (systemStatus.opencv_available ? 'Ready' : 'Missing') : '...',
    },
  ];

  const strictBlocked =
    mode === 'yolo' &&
    systemStatus !== null &&
    (!systemStatus.ultralytics_available || !systemStatus.helmet_weights_ready);

  return (
    <div className="min-h-screen bg-[#F0EEE9] brutal-grid pt-24 pb-20 px-4 md:px-10">
      <div className="max-w-6xl mx-auto space-y-8 brutal-reveal">
        {/* Title strip */}
        <div className="border-b-2 border-[#0A0A0A] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#FF3D00]">
              02 // Footage Ingestion &amp; Inference Config
            </span>
            <h1 className="font-display text-4xl md:text-5xl font-bold uppercase tracking-tight mt-1">
              Upload Dashcam Clip
            </h1>
          </div>
          <p className="font-mono text-xs text-[#52524E] tnum">
            ACCEPTED: MP4, MOV, AVI // MAX {maxUploadMb} MB
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Drop zone + uploaded report card */}
          <div className="lg:col-span-7 space-y-6">
            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              className={`border-2 border-dashed p-10 md:p-14 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                isDragActive
                  ? 'border-[#FF3D00] bg-[#FF3D00]/10'
                  : 'border-[#0A0A0A] bg-[#FAF9F6] hover:bg-white'
              }`}
            >
              <div className="w-14 h-14 border-2 border-[#0A0A0A] bg-[#FF3D00] text-white flex items-center justify-center mb-5">
                <Upload size={26} strokeWidth={2.5} />
              </div>
              <h2 className="font-display text-xl md:text-2xl font-bold uppercase tracking-tight">
                Drop video file or browse disk
              </h2>
              <p className="font-mono text-[11px] uppercase tracking-widest text-[#52524E] mt-2 mb-6">
                Streamed sequentially via OpenCV • Zero frame cap
              </p>
              <span className="px-5 py-2 border-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F0EEE9] font-mono text-[11px] font-bold uppercase tracking-wider">
                Select Video File
              </span>
              <input
                ref={inputRef}
                type="file"
                className="hidden"
                accept=".mp4,.mov,.avi"
                onClick={e => e.stopPropagation()}
                onChange={handleFileChange}
              />
            </div>

            {file && (
              <div className="border-2 border-[#0A0A0A] bg-[#FAF9F6] brutal-card-shadow">
                <div className="px-5 py-3 border-b-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F0EEE9] flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] uppercase tracking-wider truncate">
                    {file.name}
                  </span>
                  <button
                    onClick={cancelUpload}
                    className="p-1 text-[#F0EEE9] hover:text-[#FF3D00] cursor-pointer shrink-0"
                    aria-label="Cancel or remove file"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-3 gap-3 font-mono text-[11px] tnum">
                    <div className="border border-[#0A0A0A] p-2.5 bg-[#F0EEE9]">
                      <span className="block text-[9px] uppercase text-[#52524E]">Size</span>
                      <span className="font-bold">{file.size}</span>
                    </div>
                    <div className="border border-[#0A0A0A] p-2.5 bg-[#F0EEE9]">
                      <span className="block text-[9px] uppercase text-[#52524E]">Duration</span>
                      <span className="font-bold">{formatDuration(report?.metadata.duration)}</span>
                    </div>
                    <div className="border border-[#0A0A0A] p-2.5 bg-[#F0EEE9]">
                      <span className="block text-[9px] uppercase text-[#52524E]">Frames / FPS</span>
                      <span className="font-bold">
                        {report?.metadata.frame_count ?? '--'} / {report?.metadata.fps ? Math.round(report.metadata.fps) : '--'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between font-mono text-[11px] font-bold uppercase tnum">
                      <span className={progress === 100 ? 'text-[#0A7A3E]' : 'text-[#FF3D00]'}>
                        {uploadStatus}
                      </span>
                      <span>{progress}%</span>
                    </div>
                    <div className="w-full h-4 border-2 border-[#0A0A0A] bg-[#F0EEE9]">
                      <div
                        className={`h-full transition-all duration-150 ${progress === 100 ? 'bg-[#0A7A3E]' : 'bg-[#FF3D00]'}`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="border-2 border-[#0A0A0A] bg-[#FF3D00] text-white px-4 py-3 font-mono text-xs flex items-start gap-2.5"
              >
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <button
                onClick={() => setView('LANDING')}
                className="px-5 py-3 border-2 border-[#0A0A0A] bg-[#FAF9F6] font-mono text-xs font-bold uppercase tracking-wider cursor-pointer hover:bg-[#0A0A0A] hover:text-[#F0EEE9] transition-colors"
              >
                ← Back
              </button>

              <button
                onClick={() => void startAnalysis()}
                disabled={!report || progress < 100 || isStarting}
                className={`brutal-btn flex items-center gap-2.5 px-8 py-3.5 border-2 border-[#0A0A0A] font-mono text-xs font-bold uppercase tracking-widest ${
                  report && progress === 100 && !isStarting
                    ? 'bg-[#FF3D00] text-white cursor-pointer'
                    : 'bg-[#D6D3CC] text-[#7A7A75] cursor-not-allowed shadow-none'
                }`}
              >
                <Play size={15} fill="currentColor" />
                {isStarting ? 'Starting Worker...' : 'Run Analysis'}
              </button>
            </div>
          </div>

          {/* Right: Live Runtime Status + YOLO Tuning Panel */}
          <div className="lg:col-span-5 space-y-6">
            {/* YOLO Mode Configurator */}
            <div className="border-2 border-[#0A0A0A] bg-[#FAF9F6]">
              <div className="px-4 py-3 border-b-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F0EEE9] flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-widest">
                <Cpu size={14} className="text-[#FF3D00]" />
                YOLO Pipeline Control
              </div>

              <div className="p-5 space-y-5">
                <div className="space-y-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#52524E] block">
                    Execution Mode
                  </span>
                  <div className="grid grid-cols-3 border-2 border-[#0A0A0A]">
                    {(
                      [
                        { id: 'auto', label: 'AUTO' },
                        { id: 'yolo', label: 'STRICT YOLO' },
                        { id: 'demo', label: 'DEMO PASS' },
                      ] as const
                    ).map((opt, idx) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMode(opt.id)}
                        className={`py-2.5 font-mono text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                          idx < 2 ? 'border-r-2 border-[#0A0A0A]' : ''
                        } ${
                          mode === opt.id
                            ? 'bg-[#FF3D00] text-white'
                            : 'bg-[#FAF9F6] text-[#0A0A0A] hover:bg-[#E7E4DC]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="font-mono text-[10px] text-[#52524E] leading-relaxed">
                    {mode === 'auto' && 'Runs YOLO models when installed & cached; logs explicit warnings if weights are absent.'}
                    {mode === 'yolo' && 'Strict mode: fails fast instead of falling back if Ultralytics or weights are missing.'}
                    {mode === 'demo' && 'Validates upload/review/dispatch workflow without loading missing model weights.'}
                  </p>
                </div>

                {strictBlocked && (
                  <div className="border-2 border-[#FF3D00] bg-[#FF3D00]/10 p-3 font-mono text-[10px] text-[#0A0A0A]">
                    <strong className="text-[#CC3100]">WARN:</strong> Local Ultralytics or helmet weights are missing. Strict YOLO will fail until installed (see README.md).
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex justify-between font-mono text-[10px] font-bold uppercase tnum">
                    <span>Confidence Threshold</span>
                    <span className="text-[#FF3D00]">{confidence.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={0.85}
                    step={0.05}
                    value={confidence}
                    onChange={e => setConfidence(Number(e.target.value))}
                    className="brutal-range w-full"
                    aria-label="YOLO confidence threshold"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between font-mono text-[10px] font-bold uppercase tnum">
                    <span>NMS IoU Threshold</span>
                    <span className="text-[#FF3D00]">{iou.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={0.75}
                    step={0.05}
                    value={iou}
                    onChange={e => setIou(Number(e.target.value))}
                    className="brutal-range w-full"
                    aria-label="YOLO NMS IoU threshold"
                  />
                </div>

                <div className="space-y-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#52524E] block">
                    Target Device
                  </span>
                  <div className="grid grid-cols-3 border-2 border-[#0A0A0A]">
                    {(['auto', 'cuda:0', 'cpu'] as const).map((opt, idx) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setDevice(opt)}
                        className={`py-2 font-mono text-[10px] font-bold uppercase cursor-pointer ${
                          idx < 2 ? 'border-r-2 border-[#0A0A0A]' : ''
                        } ${device === opt ? 'bg-[#0A0A0A] text-[#F0EEE9]' : 'bg-[#FAF9F6] text-[#0A0A0A]'}`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Hardware & Model Diagnostics */}
            <div className="border-2 border-[#0A0A0A] bg-[#0A0A0A] text-[#F0EEE9]">
              <div className="px-4 py-2.5 border-b border-[#F0EEE9]/20 font-mono text-[10px] font-bold uppercase tracking-widest flex items-center justify-between">
                <span>Runtime Diagnostics</span>
                <span className="text-[#F0EEE9]/50">GET /system/status</span>
              </div>
              <div className="divide-y divide-[#F0EEE9]/15 font-mono text-[11px] tnum">
                {statusRows.map(row => (
                  <div key={row.label} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-[#F0EEE9]/70">{row.label}</span>
                    <span className={`font-bold flex items-center gap-1.5 ${row.ok ? 'text-[#4ade80]' : 'text-[#FF3D00]'}`}>
                      {row.ok ? <Check size={12} strokeWidth={3} /> : <AlertTriangle size={12} />}
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
