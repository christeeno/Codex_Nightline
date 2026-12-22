import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface RoadScanner3DProps {
  className?: string;
}

/**
 * Lightweight Three.js wireframe road-survey corridor illustrating PARA AI's
 * dual-pass dashcam inference: pothole surface depressions + motorcycle/rider
 * bounding-box tracking swept by a forward frame-sampling plane.
 */
export default function RoadScanner3D({ className = '' }: RoadScanner3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x0a0a0a, 1);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0a0a, 0.048);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 100);
    camera.position.set(0, 3.6, 8.2);
    camera.lookAt(0, 0.8, -5);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposableGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposableMaterials.push(m);
      return m;
    };

    // 1. Road corridor wireframe surface with subtle elevation contour
    const roadGeo = trackGeo(new THREE.PlaneGeometry(16, 46, 20, 40));
    roadGeo.rotateX(-Math.PI / 2);
    const roadPos = roadGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < roadPos.count; i++) {
      const x = roadPos.getX(i);
      const z = roadPos.getZ(i);
      // Slight crowned highway profile + raised curbs outside lane corridor
      let y = Math.abs(x) > 5.2 ? 0.35 + (Math.abs(x) - 5.2) * 0.12 : Math.cos(x * 0.25) * 0.04;
      // Carve a visible pothole crater in the right lane
      const dx = x - 1.9;
      const dz = z + 2.5;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < 1.35) {
        y -= (1 - dist / 1.35) * 0.52;
      }
      roadPos.setY(i, y);
    }
    roadGeo.computeVertexNormals();

    const roadMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf0eee9,
        wireframe: true,
        transparent: true,
        opacity: 0.22,
      })
    );
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.position.z = -10;
    scene.add(roadMesh);

    // 2. Lane divider center dashes
    const dashGroup = new THREE.Group();
    const dashGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.04, 1.5));
    const dashMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf0eee9, transparent: true, opacity: 0.65 }));
    for (let i = 0; i < 12; i++) {
      const dash = new THREE.Mesh(dashGeo, dashMat);
      dash.position.set(0, 0.06, 6 - i * 3.6);
      dashGroup.add(dash);
    }
    scene.add(dashGroup);

    // 3. Highlighted pothole depression wireframe ring + YOLO ground box
    const potholeGroup = new THREE.Group();
    potholeGroup.position.set(1.9, 0.02, -2.5);
    const craterGeo = trackGeo(new THREE.RingGeometry(0.45, 1.25, 18, 2));
    craterGeo.rotateX(-Math.PI / 2);
    const craterMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xff3d00, wireframe: true, side: THREE.DoubleSide })
    );
    potholeGroup.add(new THREE.Mesh(craterGeo, craterMat));

    const potholeBoxGeo = trackGeo(new THREE.EdgesGeometry(new THREE.BoxGeometry(2.6, 0.35, 2.6)));
    const signalLineMat = trackMat(new THREE.LineBasicMaterial({ color: 0xff3d00 }));
    const potholeBox = new THREE.LineSegments(potholeBoxGeo, signalLineMat);
    potholeBox.position.y = 0.08;
    potholeGroup.add(potholeBox);
    scene.add(potholeGroup);

    // 4. Wireframe Motorcycle + Rider target volume with tracked bounding box
    const riderGroup = new THREE.Group();
    riderGroup.position.set(-1.75, 0, -1.6);

    const chassisMat = trackMat(new THREE.LineBasicMaterial({ color: 0xf0eee9, transparent: true, opacity: 0.9 }));
    const addEdgePart = (geo: THREE.BufferGeometry, mat: THREE.LineBasicMaterial, x: number, y: number, z: number) => {
      const edges = trackGeo(new THREE.EdgesGeometry(trackGeo(geo)));
      const lines = new THREE.LineSegments(edges, mat);
      lines.position.set(x, y, z);
      riderGroup.add(lines);
    };

    // Wheels (front + rear, rotated upright along Z travel axis)
    const frontWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.18, 12);
    frontWheelGeo.rotateZ(Math.PI / 2);
    addEdgePart(frontWheelGeo, chassisMat, 0, 0.42, 0.72);
    const rearWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.18, 12);
    rearWheelGeo.rotateZ(Math.PI / 2);
    addEdgePart(rearWheelGeo, chassisMat, 0, 0.42, -0.72);
    // Bike body + handlebars
    addEdgePart(new THREE.BoxGeometry(0.55, 0.52, 1.5), chassisMat, 0, 0.85, 0);
    addEdgePart(new THREE.BoxGeometry(0.95, 0.08, 0.12), chassisMat, 0, 1.24, 0.48);
    // Rider torso & head (signal orange target)
    addEdgePart(new THREE.BoxGeometry(0.52, 0.86, 0.44), chassisMat, 0, 1.52, 0.08);
    addEdgePart(new THREE.IcosahedronGeometry(0.24, 0), signalLineMat, 0, 2.22, 0.06);

    // Outer YOLO tracking volume (signal orange)
    const riderBboxGeo = trackGeo(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.45, 2.7, 2.3)));
    const riderBbox = new THREE.LineSegments(riderBboxGeo, signalLineMat);
    riderBbox.position.set(0, 1.35, 0);
    riderGroup.add(riderBbox);
    scene.add(riderGroup);

    // 5. Sweeping LiDAR / frame-sampling plane
    const scanPlaneGeo = trackGeo(new THREE.PlaneGeometry(11.5, 3.6));
    const scanPlaneMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff3d00,
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const scanPlane = new THREE.Mesh(scanPlaneGeo, scanPlaneMat);
    scanPlane.position.set(0, 1.8, -6);
    scene.add(scanPlane);

    const scanBorderGeo = trackGeo(new THREE.EdgesGeometry(new THREE.PlaneGeometry(11.5, 3.6)));
    const scanBorder = new THREE.LineSegments(scanBorderGeo, signalLineMat);
    scanPlane.add(scanBorder);

    // Pointer parallax state
    let targetX = 0;
    let targetY = 0;
    let scrollTilt = 0;
    const onPointerMove = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      targetX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      targetY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    const onScroll = () => {
      scrollTilt = Math.min(1.5, window.scrollY / 600);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      const nextW = Math.max(container.clientWidth, 1);
      const nextH = Math.max(container.clientHeight, 1);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    const clock = new THREE.Clock();

    const renderFrame = (elapsed: number) => {
      // Smooth camera parallax
      camera.position.x += (targetX * 1.1 - camera.position.x) * 0.06;
      camera.position.y += (3.55 - targetY * 0.55 + scrollTilt * 0.8 - camera.position.y) * 0.06;
      camera.lookAt(0, 0.9, -4.2);

      // Animate lane dashes to convey forward dashcam travel
      dashGroup.children.forEach((child, idx) => {
        const z = ((6 - idx * 3.6 + elapsed * 7.5) % 43.2) - 36;
        child.position.z = z > 6.5 ? z - 43.2 : z;
      });

      // Sweep frame-sampling gate back and forth across targets
      scanPlane.position.z = -5.5 + Math.sin(elapsed * 1.05) * 6.5;

      // Subtle lateral drift on tracked targets
      riderGroup.position.x = -1.75 + Math.sin(elapsed * 0.65) * 0.18;
      riderBbox.scale.setScalar(1 + Math.sin(elapsed * 3.2) * 0.015);
      potholeGroup.rotation.y = Math.sin(elapsed * 0.4) * 0.08;

      renderer.render(scene, camera);
    };

    if (reducedMotion) {
      scanPlane.position.z = -1.6;
      renderer.render(scene, camera);
    } else {
      const animate = () => {
        frameId = requestAnimationFrame(animate);
        renderFrame(clock.getElapsedTime());
      };
      animate();
    }

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      disposableGeometries.forEach(g => g.dispose());
      disposableMaterials.forEach(m => m.dispose());
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [reducedMotion]);

  if (webglFailed) {
    return (
      <div className={`relative bg-[#0A0A0A] brutal-grid-dark overflow-hidden flex items-center justify-center ${className}`}>
        <svg viewBox="0 0 600 420" className="w-full h-full max-w-[600px]" aria-label="Road survey wireframe schematic">
          <g stroke="#F0EEE9" strokeOpacity="0.28" fill="none" strokeWidth="1.2">
            <line x1="300" y1="60" x2="20" y2="410" />
            <line x1="300" y1="60" x2="580" y2="410" />
            <line x1="300" y1="60" x2="180" y2="410" />
            <line x1="300" y1="60" x2="420" y2="410" />
            <line x1="120" y1="260" x2="480" y2="260" />
            <line x1="65" y1="330" x2="535" y2="330" />
            <line x1="175" y1="190" x2="425" y2="190" />
          </g>
          <rect x="148" y="138" width="96" height="156" fill="none" stroke="#FF3D00" strokeWidth="2.5" />
          <text x="150" y="129" fill="#FF3D00" fontFamily="monospace" fontSize="11" fontWeight="700">
            NO_HELMET // 0.89
          </text>
          <rect x="330" y="268" width="128" height="58" fill="none" stroke="#FF3D00" strokeWidth="2.5" />
          <text x="332" y="259" fill="#FF3D00" fontFamily="monospace" fontSize="11" fontWeight="700">
            POTHOLE // 0.78
          </text>
          <line x1="40" y1="210" x2="560" y2="210" stroke="#FF3D00" strokeOpacity="0.65" strokeDasharray="6 4" />
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative bg-[#0A0A0A] overflow-hidden ${className}`}
      aria-label="Interactive 3D road survey corridor with YOLO target bounding boxes"
    />
  );
}
