import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface PipelineCube3DProps {
  progress: number;
  failed?: boolean;
  className?: string;
}

/**
 * Spatial frame-stack visualization showing sampled dashcam slices moving
 * through the YOLO inference gate. Slices illuminate in signal orange as the
 * backend reports real percent_complete progress.
 */
export default function PipelineCube3D({ progress, failed = false, className = '' }: PipelineCube3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(progress);
  const failedRef = useRef(failed);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    progressRef.current = progress;
    failedRef.current = failed;
  }, [progress, failed]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      setWebglFailed(true);
      return;
    }

    const w = Math.max(container.clientWidth, 260);
    const h = Math.max(container.clientHeight, 260);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x0a0a0a, 1);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    camera.position.set(4.5, 3.6, 5.4);
    camera.lookAt(0, 0, 0);

    const group = new THREE.Group();
    scene.add(group);

    // Outer calibration wireframe cage
    const cageGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(3.2, 3.2, 3.6));
    const cageMat = new THREE.LineBasicMaterial({ color: 0xf0eee9, transparent: true, opacity: 0.25 });
    const cage = new THREE.LineSegments(cageGeo, cageMat);
    group.add(cage);

    // 10 sampled frame slices
    const sliceCount = 10;
    const sliceGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(2.7, 2.0));
    const sliceMaterials: THREE.LineBasicMaterial[] = [];
    const fillGeo = new THREE.PlaneGeometry(2.7, 2.0);
    const fillMaterials: THREE.MeshBasicMaterial[] = [];
    const slices: THREE.Group[] = [];

    for (let i = 0; i < sliceCount; i++) {
      const sliceGroup = new THREE.Group();
      const z = -1.45 + (i / (sliceCount - 1)) * 2.9;
      sliceGroup.position.z = z;

      const lineMat = new THREE.LineBasicMaterial({ color: 0xf0eee9, transparent: true, opacity: 0.3 });
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0xff3d00,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      sliceMaterials.push(lineMat);
      fillMaterials.push(fillMat);

      sliceGroup.add(new THREE.LineSegments(sliceGeo, lineMat));
      sliceGroup.add(new THREE.Mesh(fillGeo, fillMat));
      group.add(sliceGroup);
      slices.push(sliceGroup);
    }

    const resizeObserver = new ResizeObserver(() => {
      const nextW = Math.max(container.clientWidth, 1);
      const nextH = Math.max(container.clientHeight, 1);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();

    const updateVisual = (elapsed: number) => {
      const pct = Math.max(0, Math.min(100, progressRef.current));
      const litCount = Math.floor((pct / 100) * sliceCount);
      const isFailed = failedRef.current;

      group.rotation.y = reducedMotion ? 0.35 : elapsed * 0.38;
      group.rotation.x = reducedMotion ? -0.1 : Math.sin(elapsed * 0.4) * 0.08;

      slices.forEach((slice, i) => {
        const active = i === Math.min(sliceCount - 1, litCount) && pct < 100 && !isFailed;
        const done = i < litCount;
        if (isFailed) {
          sliceMaterials[i].color.setHex(0xff3d00);
          sliceMaterials[i].opacity = active || i === 0 ? 0.95 : 0.25;
          fillMaterials[i].opacity = 0.05;
        } else if (active) {
          sliceMaterials[i].color.setHex(0xff3d00);
          sliceMaterials[i].opacity = 1;
          fillMaterials[i].color.setHex(0xff3d00);
          fillMaterials[i].opacity = 0.18 + Math.sin(elapsed * 6) * 0.08;
          slice.scale.setScalar(1.04);
        } else if (done) {
          sliceMaterials[i].color.setHex(0x0a7a3e);
          sliceMaterials[i].opacity = 0.9;
          fillMaterials[i].color.setHex(0x0a7a3e);
          fillMaterials[i].opacity = 0.08;
          slice.scale.setScalar(1);
        } else {
          sliceMaterials[i].color.setHex(0xf0eee9);
          sliceMaterials[i].opacity = 0.26;
          fillMaterials[i].opacity = 0;
          slice.scale.setScalar(1);
        }
      });

      renderer.render(scene, camera);
    };

    if (reducedMotion) {
      updateVisual(0);
    } else {
      const animate = () => {
        rafId = requestAnimationFrame(animate);
        updateVisual(clock.getElapsedTime());
      };
      animate();
    }

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      cageGeo.dispose();
      cageMat.dispose();
      sliceGeo.dispose();
      fillGeo.dispose();
      sliceMaterials.forEach(m => m.dispose());
      fillMaterials.forEach(m => m.dispose());
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  if (webglFailed) {
    return (
      <div className={`bg-[#0A0A0A] brutal-grid-dark flex items-center justify-center p-6 ${className}`}>
        <div className="w-full max-w-xs space-y-2">
          {Array.from({ length: 10 }).map((_, idx) => {
            const threshold = (idx + 1) * 10;
            const active = progress >= threshold;
            return (
              <div
                key={idx}
                className={`h-3 border ${active ? 'bg-[#FF3D00] border-[#FF3D00]' : 'border-[#F0EEE9]/30'}`}
              />
            );
          })}
        </div>
      </div>
    );
  }

  return <div ref={containerRef} className={`bg-[#0A0A0A] overflow-hidden ${className}`} aria-hidden="true" />;
}
