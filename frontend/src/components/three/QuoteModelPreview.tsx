import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { Box, Move3d, Palette, RotateCcw, RotateCw } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';

export type FilamentColorSelection = {
  id: string;
  label: string;
  finish: string;
  hex: string;
};

export type QuoteModelMetrics = {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  faceCount: number;
  volumeCm3?: number;
};

interface QuoteModelPreviewProps {
  file?: File;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  compact?: boolean;
  isConceptualDraft?: boolean;
  onColorChange?: (selection: FilamentColorSelection | null) => void;
  onMetricsReady?: (metrics: QuoteModelMetrics) => void;
}

type PreviewStatus = 'loading' | 'awaiting_click' | 'ready' | 'fallback_heavy' | 'fallback_no_webgl' | 'error';

interface FilamentPreset {
  id: string;
  label: string;
  finish: string;
  hex: string;
  roughness: number;
  metalness: number;
}

const FILAMENT_PRESETS: FilamentPreset[] = [
  { id: 'mint', label: 'Verde Menta', finish: 'PLA Matte', hex: '#72d6b0', roughness: 0.54, metalness: 0.04 },
  { id: 'ivory', label: 'Blanco Marfil', finish: 'PLA Matte', hex: '#f2f0ea', roughness: 0.52, metalness: 0.04 },
  { id: 'black', label: 'Negro Mate', finish: 'PLA Matte', hex: '#282a32', roughness: 0.56, metalness: 0.06 },
  { id: 'orange', label: 'Naranja Vértice', finish: 'PLA+', hex: '#ff6a1f', roughness: 0.38, metalness: 0.08 },
  { id: 'cobalt', label: 'Azul Cobalto', finish: 'PLA+', hex: '#2563eb', roughness: 0.36, metalness: 0.08 },
  { id: 'titanium', label: 'Gris Titanio', finish: 'PLA+', hex: '#7c8491', roughness: 0.42, metalness: 0.14 },
  { id: 'crimson', label: 'Rojo Carmesí', finish: 'PLA+', hex: '#dc2626', roughness: 0.36, metalness: 0.08 },
  { id: 'gold', label: 'Dorado Silk', finish: 'PLA Silk', hex: '#d4af37', roughness: 0.22, metalness: 0.62 },
  { id: 'pastel-pink', label: 'Rosa Pastel', finish: 'PLA Matte', hex: '#f4a7b9', roughness: 0.54, metalness: 0.04 },
];

const MAX_PREVIEW_BYTES = 50 * 1024 * 1024; // 50 MB para vista previa fluida de modelos 3D GLB/STL/3MF
const AUTO_PARSE_3MF_MAX_BYTES = 5 * 1024 * 1024; // .3MF > 5 MB suelen descomprimir > 40 MB de XML y congelar el hilo principal
const AUTO_PARSE_STL_MAX_BYTES = 20 * 1024 * 1024;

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

function computeVolumeCm3InObject(root: THREE.Object3D, faceCount: number): number | undefined {
  if (faceCount <= 0 || faceCount > 350_000) return undefined;
  let volMm3 = 0;
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const idx = mesh.geometry.index;
    const m = mesh.matrixWorld;
    if (idx) {
      const arr = idx.array;
      for (let i = 0; i + 2 < arr.length; i += 3) {
        v0.fromBufferAttribute(pos, arr[i]).applyMatrix4(m);
        v1.fromBufferAttribute(pos, arr[i + 1]).applyMatrix4(m);
        v2.fromBufferAttribute(pos, arr[i + 2]).applyMatrix4(m);
        cross.crossVectors(v1, v2);
        volMm3 += v0.dot(cross) / 6;
      }
    } else {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        v0.fromBufferAttribute(pos, i).applyMatrix4(m);
        v1.fromBufferAttribute(pos, i + 1).applyMatrix4(m);
        v2.fromBufferAttribute(pos, i + 2).applyMatrix4(m);
        cross.crossVectors(v1, v2);
        volMm3 += v0.dot(cross) / 6;
      }
    }
  });
  const cm3 = Math.round((Math.abs(volMm3) / 1000) * 10) / 10;
  return Number.isFinite(cm3) && cm3 > 0.1 ? cm3 : undefined;
}

export default function QuoteModelPreview({
  file,
  fileUrl,
  fileName,
  fileSize,
  compact = false,
  isConceptualDraft = false,
  onColorChange,
  onMetricsReady,
}: QuoteModelPreviewProps) {
  const { resolvedTheme } = usePreferences();
  const isLight = resolvedTheme === 'light';

  const hostRef = useRef<HTMLDivElement | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const rotateModelRef = useRef<(() => void) | null>(null);
  const applyFilamentColorRef = useRef<((swatchId: string, hexOverride?: string) => void) | null>(null);
  const onMetricsReadyRef = useRef(onMetricsReady);
  useEffect(() => {
    onMetricsReadyRef.current = onMetricsReady;
  }, [onMetricsReady]);

  const [status, setStatus] = useState<PreviewStatus>('loading');
  const [metrics, setMetrics] = useState<QuoteModelMetrics | null>(null);
  const [selectedSwatchId, setSelectedSwatchId] = useState<string>('original');
  const [customHex, setCustomHex] = useState<string>('#72d6b0');
  const [hasEmbeddedColor, setHasEmbeddedColor] = useState<boolean>(false);
  const [userRequestedLoad, setUserRequestedLoad] = useState<boolean>(false);

  const resolvedName = file?.name || fileName || 'modelo.stl';
  const resolvedSize = file?.size ?? fileSize ?? 0;
  const fileSizeLabel = useMemo(
    () => (resolvedSize > 0 ? formatFileSize(resolvedSize) : ''),
    [resolvedSize]
  );
  const is3mf = useMemo(() => /\.3mf$/i.test(resolvedName), [resolvedName]);

  const isGlb = /\.glb$/i.test(resolvedName);
  const requiresManualLoad =
    !isGlb &&
    ((is3mf && resolvedSize > AUTO_PARSE_3MF_MAX_BYTES) ||
      (!is3mf && resolvedSize > AUTO_PARSE_STL_MAX_BYTES));

  useEffect(() => {
    setUserRequestedLoad(false);
  }, [file, fileUrl]);

  useEffect(() => {
    let cancelled = false;
    setMetrics(null);
    setSelectedSwatchId('original');
    setHasEmbeddedColor(false);

    if (resolvedSize > MAX_PREVIEW_BYTES) {
      setStatus('fallback_heavy');
      return;
    }

    if (!checkWebGlSupport()) {
      setStatus('fallback_no_webgl');
      return;
    }

    if (requiresManualLoad && !userRequestedLoad) {
      setStatus('awaiting_click');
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
    const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    let activeOverrideMaterial: THREE.MeshStandardMaterial | null = null;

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
          // Ceder un frame antes de parsear XML denso para que la UI muestre el estado de carga sin parpadear
          await new Promise<void>((resolve) =>
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
          );
          if (cancelled) return;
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

        // Guardar materiales originales para poder simular colores de filamento al instante y volver a Original/Textura IA
        let detectedColorTexture = false;
        group.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (mesh.material) {
            originalMaterials.set(mesh, mesh.material);
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              const std = mat as THREE.MeshStandardMaterial;
              if (std.map || std.vertexColors) {
                detectedColorTexture = true;
              }
            }
          }
          if (mesh.geometry?.getAttribute('color')) {
            detectedColorTexture = true;
          }
        });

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
        const computedVolumeCm3 = isGlb ? undefined : computeVolumeCm3InObject(group, faceCount);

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

        // Entorno de estudio PBR para que acabados Silk, metálicos y texturas GLB/STL se vean reales
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRenderTarget.texture;
        roomEnv.dispose();
        pmrem.dispose();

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

        applyFilamentColorRef.current = (swatchId: string, hexOverride?: string) => {
          if (cancelled) return;
          if (swatchId === 'original') {
            originalMaterials.forEach((origMat, mesh) => {
              mesh.material = origMat;
            });
            if (activeOverrideMaterial) {
              activeOverrideMaterial.dispose();
              activeOverrideMaterial = null;
            }
            renderOnce();
            return;
          }
          const preset = FILAMENT_PRESETS.find((p) => p.id === swatchId);
          const colorHex = hexOverride || preset?.hex || '#ff6a1f';
          const roughness = preset?.roughness ?? 0.42;
          const metalness = preset?.metalness ?? 0.08;
          const nextMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(colorHex),
            roughness,
            metalness,
          });
          originalMaterials.forEach((_origMat, mesh) => {
            mesh.material = nextMat;
          });
          if (activeOverrideMaterial) {
            activeOverrideMaterial.dispose();
          }
          activeOverrideMaterial = nextMat;
          renderOnce();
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
          setHasEmbeddedColor(detectedColorTexture);
          const nextMetrics: QuoteModelMetrics = {
            widthMm: initialDims.widthMm,
            depthMm: initialDims.depthMm,
            heightMm: initialDims.heightMm,
            faceCount,
            volumeCm3: computedVolumeCm3,
          };
          setMetrics(nextMetrics);
          onMetricsReadyRef.current?.(nextMetrics);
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
      applyFilamentColorRef.current = null;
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
      originalMaterials.forEach((origMat, mesh) => {
        mesh.material = origMat;
      });
      if (activeOverrideMaterial) {
        activeOverrideMaterial.dispose();
        activeOverrideMaterial = null;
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
  }, [file, fileUrl, resolvedSize, is3mf, isGlb, isLight, requiresManualLoad, userRequestedLoad]);

  if (status === 'awaiting_click') {
    return (
      <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 text-center space-y-3">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/20">
          <Box className="h-5 w-5 text-[var(--accent)]" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Modelo 3D de alta densidad {fileSizeLabel ? `(${fileSizeLabel})` : ''}
          </p>
          <p className="mx-auto max-w-sm text-[11px] leading-relaxed text-[var(--text-secondary)]">
            Para evitar que el navegador se congele al abrir archivos muy detallados, podés cotizar de inmediato o cargar la vista previa 3D cuando la necesités.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUserRequestedLoad(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 cursor-pointer"
        >
          <Move3d className="h-3.5 w-3.5" />
          <span>Cargar vista previa 3D</span>
        </button>
      </div>
    );
  }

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
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[var(--bg-surface)]/85 px-4 text-center text-xs font-medium text-[var(--text-secondary)]">
            <span>Cargando vista previa 3D...</span>
            {requiresManualLoad && (
              <span className="text-[11px] text-[var(--text-muted)]">
                Procesando malla de alta densidad, puede tomar unos segundos.
              </span>
            )}
          </div>
        )}

        {status === 'ready' && (
          <>
            <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)]/85 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-xs">
              <Move3d className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Girar y acercar</span>
            </div>
            {isConceptualDraft && (
              <div className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-black/70 px-2.5 py-1 text-[10px] font-semibold tracking-wide text-amber-200 backdrop-blur-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                <span>Borrador conceptual · Color a tu elección</span>
              </div>
            )}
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

      {status === 'ready' && (
        <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
              Simular color de filamento
            </span>
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {selectedSwatchId === 'original'
                ? hasEmbeddedColor && isGlb
                  ? 'Textura a color (IA)'
                  : 'Original del archivo'
                : selectedSwatchId === 'custom'
                ? `Color libre (${customHex.toUpperCase()})`
                : (() => {
                    const p = FILAMENT_PRESETS.find((x) => x.id === selectedSwatchId);
                    return p ? `${p.label} · ${p.finish}` : 'Original';
                  })()}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedSwatchId('original');
                applyFilamentColorRef.current?.('original');
                onColorChange?.(null);
              }}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                selectedSwatchId === 'original'
                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                  : 'border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60'
              }`}
            >
              {hasEmbeddedColor && isGlb ? 'Textura IA' : 'Original'}
            </button>
            {FILAMENT_PRESETS.map((preset) => {
              const active = selectedSwatchId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={`${preset.label} (${preset.finish})`}
                  aria-label={`Simular filamento ${preset.label} ${preset.finish}`}
                  onClick={() => {
                    setSelectedSwatchId(preset.id);
                    applyFilamentColorRef.current?.(preset.id);
                    onColorChange?.({
                      id: preset.id,
                      label: preset.label,
                      finish: preset.finish,
                      hex: preset.hex,
                    });
                  }}
                  className={`h-6 w-6 rounded-full border-2 transition cursor-pointer ${
                    active
                      ? 'scale-110 border-[var(--accent)] ring-2 ring-[var(--accent)]/40'
                      : 'border-[var(--hairline)] hover:scale-105 hover:border-[var(--text-secondary)]'
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              );
            })}
            <label
              title="Elegir otro color de filamento"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                selectedSwatchId === 'custom'
                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                  : 'border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60'
              }`}
            >
              <input
                type="color"
                aria-label="Elegir color personalizado de filamento"
                value={customHex}
                onChange={(e) => {
                  const nextHex = e.target.value;
                  setCustomHex(nextHex);
                  setSelectedSwatchId('custom');
                  applyFilamentColorRef.current?.('custom', nextHex);
                  onColorChange?.({
                    id: 'custom',
                    label: 'Color personalizado',
                    finish: nextHex.toUpperCase(),
                    hex: nextHex,
                  });
                }}
                className="h-4 w-4 cursor-pointer rounded-full border-0 bg-transparent p-0"
              />
              <span>Otro</span>
            </label>
          </div>
        </div>
      )}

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
