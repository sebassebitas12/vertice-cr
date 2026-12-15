import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { Box, Move3d, RotateCcw, RotateCw } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';

interface QuoteModelPreviewProps {
  file?: File;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  compact?: boolean;
}

interface ModelMetrics {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  faceCount: number;
}

type PreviewStatus = 'loading' | 'ready' | 'fallback_heavy' | 'fallback_no_webgl' | 'error';

const MAX_PREVIEW_BYTES = 15 * 1024 * 1024; // 15 MB para vista previa fluida (envío permite hasta 25 MB)

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function checkWebGlSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function disposeObject3D(root: THREE.Object3D | null) {
  if (!root) return;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && typeof m.dispose === 'function') {
          for (const value of Object.values(m)) {
            if (value instanceof THREE.Texture) value.dispose();
          }
          m.dispose();
        }
      }
    }
  });
}

function countFacesInObject(root: THREE.Object3D): number {
  let total = 0;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    if (geo.index) {
      total += Math.floor(geo.index.count / 3);
    } else {
      const pos = geo.getAttribute('position');
      if (pos) total += Math.floor(pos.count / 3);
    }
  });
  return total;
}

export default function QuoteModelPreview({
  file,
  fileUrl,
  fileName,
  fileSize,
  compact = false,
}: QuoteModelPreviewProps) {
  const { resolvedTheme } = usePreferences();
  const isLight = resolvedTheme === 'light';

  const hostRef = useRef<HTMLDivElement | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const rotateModelRef = useRef<(() => void) | null>(null);

  const [status, setStatus] = useState<PreviewStatus>('loading');
  const [metrics, setMetrics] = useState<ModelMetrics | null>(null);

  const resolvedName = file?.name || fileName || 'modelo.stl';
  const resolvedSize = file?.size ?? fileSize ?? 0;
  const fileSizeLabel = useMemo(
    () => (resolvedSize > 0 ? formatFileSize(resolvedSize) : ''),
    [resolvedSize]
  );
  const is3mf = useMemo(() => /\.3mf$/i.test(resolvedName), [resolvedName]);

  const isGlb = /\.glb$/i.test(resolvedName);

  useEffect(() => {
    let cancelled = false;
    setMetrics(null);

    if (resolvedSize > MAX_PREVIEW_BYTES) {
      setStatus('fallback_heavy');
      return;
    }

    if (!checkWebGlSupport()) {
      setStatus('fallback_no_webgl');
      return;
    }

    const host = hostRef.current;
    if (!host) return;
    if (!file && !fileUrl) {
      setStatus('error');
      return;
    }

    setStatus('loading');

    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let loadedRoot: THREE.Object3D | null = null;
    let gridHelper: THREE.GridHelper | null = null;
    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let rafId: number | null = null;
    let settleUntil = 0;
    let isInteracting = false;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isLight ? 0xf3f1ed : 0x18181c);

    const width = Math.max(host.clientWidth || 320, 200);
    const height = Math.max(host.clientHeight || 220, 180);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 2000);

    const renderOnce = () => {
      if (!renderer || cancelled) return;
      renderer.render(scene, camera);
    };

    const runLoop = () => {
      rafId = null;
      if (cancelled || !renderer || !controls) return;
      controls.update();
      renderer.render(scene, camera);
      if (isInteracting || performance.now() < settleUntil) {
        rafId = window.requestAnimationFrame(runLoop);
      }
    };

    const kickLoop = (ms = 450) => {
      settleUntil = Math.max(settleUntil, performance.now() + ms);
      if (rafId === null && !cancelled) {
        rafId = window.requestAnimationFrame(runLoop);
      }
    };

    (async () => {
      try {
        let buffer: ArrayBuffer;
        if (file) {
          buffer = await file.arrayBuffer();
        } else {
          const resp = await fetch(fileUrl!, { credentials: 'include' });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          buffer = await resp.arrayBuffer();
          if (buffer.byteLength > MAX_PREVIEW_BYTES) {
            if (!cancelled) setStatus('fallback_heavy');
            return;
          }
        }
        if (cancelled) return;

        let group: THREE.Object3D;
        if (isGlb) {
          group = (await new GLTFLoader().parseAsync(buffer, '')).scene;
          if (cancelled) {
            disposeObject3D(group);
            return;
          }
        } else if (is3mf) {
          const loader = new ThreeMFLoader();
          group = loader.parse(buffer);
        } else {
          const loader = new STLLoader();
          const geometry = loader.parse(buffer);
          geometry.computeVertexNormals();
          const material = new THREE.MeshStandardMaterial({
            color: 0xff6a1f,
            roughness: 0.42,
            metalness: 0.08,
          });
          group = new THREE.Mesh(geometry, material);
        }

        const faceCount = countFacesInObject(group);
        if (faceCount <= 0) {
          disposeObject3D(group);
          if (!cancelled) setStatus('error');
          return;
        }

        // Asegurar material visible y uniforme si el .3MF no traía colores válidos
        if (is3mf) {
          group.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh) return;
            if (mesh.geometry && !mesh.geometry.getAttribute('normal')) {
              mesh.geometry.computeVertexNormals();
            }
            if (!mesh.material) {
              mesh.material = new THREE.MeshStandardMaterial({
                color: 0xff6a1f,
                roughness: 0.42,
                metalness: 0.08,
              });
            }
          });
        }

        // Convención CAD/slicer (.STL y .3MF usan eje Z arriba; Three.js usa eje Y arriba).
        // Giramos -90° en X por defecto para que la pieza aparezca recta y apoyada sobre la cama.
        const orientGroup = new THREE.Group();
        orientGroup.add(group);
        orientGroup.rotation.x = isGlb ? 0 : -Math.PI / 2;

        const wrapper = new THREE.Group();
        wrapper.add(orientGroup);

        let scaledHeight = 1.5;
        let targetY = 0.7;

        const applyOrientationAndFit = (): { widthMm: number; heightMm: number; depthMm: number } | null => {
          orientGroup.position.set(0, 0, 0);
          wrapper.position.set(0, 0, 0);
          wrapper.scale.setScalar(1);
          wrapper.updateMatrixWorld(true);

          const rawBox = new THREE.Box3().setFromObject(orientGroup);
          const rawSize = new THREE.Vector3();
          rawBox.getSize(rawSize);

          if (
            !Number.isFinite(rawSize.x) ||
            !Number.isFinite(rawSize.y) ||
            !Number.isFinite(rawSize.z) ||
            (rawSize.x === 0 && rawSize.y === 0 && rawSize.z === 0)
          ) {
            return null;
          }

          const rawCenter = new THREE.Vector3();
          rawBox.getCenter(rawCenter);
          orientGroup.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);

          const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
          const targetExtent = 3.2;
          const normScale = targetExtent / maxDim;
          wrapper.scale.setScalar(normScale);
          wrapper.updateMatrixWorld(true);

          scaledHeight = rawSize.y * normScale;
          targetY = Math.max(scaledHeight * 0.45, 0.25);

          return {
            widthMm: round1(rawSize.x),
            heightMm: round1(rawSize.y),
            depthMm: round1(rawSize.z),
          };
        };

        const initialDims = applyOrientationAndFit();
        if (!initialDims) {
          disposeObject3D(wrapper);
          if (!cancelled) setStatus('error');
          return;
        }

        loadedRoot = wrapper;
        scene.add(wrapper);

        // Iluminación industrial limpia
        const hemiLight = new THREE.HemisphereLight(0xffffff, isLight ? 0xd4d4d8 : 0x27272a, 1.15);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
        keyLight.position.set(5, 8, 6);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0xff8c4d, 0.55);
        rimLight.position.set(-5, 4, -5);
        scene.add(rimLight);

        gridHelper = new THREE.GridHelper(
          6,
          12,
          isLight ? 0xcbd5e1 : 0x3f3f46,
          isLight ? 0xe2e8f0 : 0x27272a
        );
        gridHelper.position.y = -0.005;
        scene.add(gridHelper);

        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = isGlb ? 1.18 : 1.05;

        // Entorno de estudio PBR para que texturas metálicas/rugosas de GLB no se vean oscuras
        if (isGlb) {
          const pmrem = new THREE.PMREMGenerator(renderer);
          const roomEnv = new RoomEnvironment();
          envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
          scene.environment = envRenderTarget.texture;
          roomEnv.dispose();
          pmrem.dispose();
        }

        host.innerHTML = '';
        host.appendChild(renderer.domElement);
        renderer.domElement.style.display = 'block';
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';

        const resetCamera = () => {
          camera.position.set(3.6, Math.max(2.6, scaledHeight * 1.4), 3.6);
          if (controls) {
            controls.target.set(0, targetY, 0);
            controls.update();
          }
          renderOnce();
        };
        resetViewRef.current = resetCamera;

        rotateModelRef.current = () => {
          orientGroup.rotation.x += Math.PI / 2;
          const nextDims = applyOrientationAndFit();
          if (nextDims && !cancelled) {
            setMetrics({
              ...nextDims,
              faceCount,
            });
          }
          resetCamera();
        };

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.enablePan = false;
        controls.minDistance = 1.6;
        controls.maxDistance = 12;

        controls.addEventListener('start', () => {
          isInteracting = true;
          kickLoop(600);
        });
        controls.addEventListener('end', () => {
          isInteracting = false;
          kickLoop(500);
        });
        controls.addEventListener('change', () => {
          if (!isInteracting && rafId === null) {
            renderOnce();
          }
        });

        resetCamera();

        resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry || !renderer) return;
          const nextW = Math.max(Math.round(entry.contentRect.width), 160);
          const nextH = Math.max(Math.round(entry.contentRect.height), 140);
          camera.aspect = nextW / nextH;
          camera.updateProjectionMatrix();
          renderer.setSize(nextW, nextH);
          renderOnce();
        });
        resizeObserver.observe(host);

        if (!cancelled) {
          setMetrics({
            widthMm: initialDims.widthMm,
            depthMm: initialDims.depthMm,
            heightMm: initialDims.heightMm,
            faceCount,
          });
          setStatus('ready');
        }
      } catch {
        if (!cancelled) {
          setStatus('error');
        }
      }
    })();

    return () => {
      cancelled = true;
      resetViewRef.current = null;
      rotateModelRef.current = null;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      if (controls) {
        controls.dispose();
      }
      if (envRenderTarget) {
        envRenderTarget.dispose();
      }
      disposeObject3D(loadedRoot);
      if (gridHelper) {
        gridHelper.geometry.dispose();
        const gm = gridHelper.material;
        if (Array.isArray(gm)) gm.forEach((m) => m.dispose());
        else gm.dispose();
      }
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode === host) {
          host.removeChild(renderer.domElement);
        }
      }
    };
  }, [file, fileUrl, resolvedSize, is3mf, isGlb, isLight]);

  if (status === 'fallback_heavy' || status === 'fallback_no_webgl') {
    return (
      <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Box className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <span className="truncate">{resolvedName}</span>
          {fileSizeLabel && (
            <span className="ml-auto shrink-0 text-[var(--text-muted)]">{fileSizeLabel}</span>
          )}
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {status === 'fallback_heavy'
            ? (isGlb ? 'El modelo supera el tamaño permitido por el visor.' : 'Este archivo pesa bastante para mostrarlo aquí, pero podés enviarlo sin problema y el taller lo revisa.')
            : (isGlb ? 'Tu navegador no pudo habilitar el visor 3D.' : 'Tu navegador no tiene vista previa 3D activada. Igual podés enviar el archivo y el taller lo revisa.')}
        </p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 space-y-1.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Box className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <span className="truncate">{resolvedName}</span>
          {fileSizeLabel && (
            <span className="ml-auto shrink-0 text-[var(--text-muted)]">{fileSizeLabel}</span>
          )}
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {isGlb ? 'No pudimos mostrar la vista 3D.' : 'No pudimos mostrar la vista previa de este archivo. Igual podés enviarlo, el taller lo revisa.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div
        className={`relative w-full overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] ${
          compact ? 'aspect-[16/10]' : 'aspect-[4/3] sm:aspect-[16/10]'
        }`}
      >
        <div ref={hostRef} className="h-full w-full touch-none cursor-grab active:cursor-grabbing" />

        {status === 'loading' && (
          <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-surface)]/85 text-xs font-medium text-[var(--text-secondary)]">
            Cargando vista previa 3D...
          </div>
        )}

        {status === 'ready' && (
          <>
            <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-xs">
              <Move3d className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Girar y acercar</span>
            </div>
            <div className="absolute right-3 top-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => rotateModelRef.current?.()}
                aria-label="Girar pieza 90 grados"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] backdrop-blur-xs transition hover:border-[var(--accent)] cursor-pointer"
              >
                <RotateCw className="h-3 w-3 text-[var(--accent)]" />
                <span>Girar 90°</span>
              </button>
              <button
                type="button"
                onClick={() => resetViewRef.current?.()}
                aria-label="Centrar vista"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] backdrop-blur-xs transition hover:border-[var(--accent)] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3 text-[var(--accent)]" />
                <span>Centrar</span>
              </button>
            </div>
          </>
        )}
      </div>

      {metrics && !isGlb && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs sm:grid-cols-4">
          <div>
            <p className="text-[11px] text-[var(--text-muted)]">Ancho aprox.</p>
            <p className="font-semibold text-[var(--text-primary)]">{metrics.widthMm} mm</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-muted)]">Alto aprox.</p>
            <p className="font-semibold text-[var(--text-primary)]">{metrics.heightMm} mm</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-muted)]">Profundidad</p>
            <p className="font-semibold text-[var(--text-primary)]">{metrics.depthMm} mm</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-muted)]">Detalle (caras)</p>
            <p className="font-semibold text-[var(--text-primary)]">
              {metrics.faceCount.toLocaleString('es-CR')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
