import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const VERTEX_SHADER = `
  uniform float uTime;
  uniform float uLayer;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec2 vUv;
  varying float vFold;

  float waveHeight(vec2 p, float t, float seed) {
    float y = 0.0;
    y += sin(p.x * 0.42 + t * 0.45 + seed) * 0.85;
    y += sin(p.x * 0.78 - t * 0.32 + p.y * 1.4 + seed * 1.7) * 0.48;
    y += cos(p.x * 1.25 + p.y * 2.1 + t * 0.52 + seed * 2.3) * 0.24;
    y += sin(p.x * 2.10 - p.y * 1.8 - t * 0.38 + seed * 3.1) * 0.11;
    return y;
  }

  void main() {
    vUv = uv;
    vec3 pos = position;

    float seed = uLayer * 2.15;
    float t = uTime * 0.55;
    float arch = -cos(uv.x * 3.14159265 * 0.95 - 0.15) * 0.55;
    float h = waveHeight(pos.xy, t, seed);
    float zWave = sin(pos.x * 0.55 + t * 0.4 + seed) * 0.9 + cos(pos.y * 2.2 - t * 0.35 + seed) * 0.45;

    float eps = 0.06;
    float hx = waveHeight(pos.xy + vec2(eps, 0.0), t, seed);
    float hy = waveHeight(pos.xy + vec2(0.0, eps), t, seed);

    vec3 tangentX = normalize(vec3(eps, (hx - h) * 0.65, 0.04));
    vec3 tangentY = normalize(vec3(0.0, eps * 0.8, (hy - h) * 0.95));
    vec3 computedNormal = normalize(cross(tangentX, tangentY));

    float ribbonSpread = 0.72 + 0.55 * pow(abs(uv.x - 0.5) * 2.0, 1.4);

    pos.y = pos.y * ribbonSpread + h * 0.58 + arch + (uLayer - 1.5) * 0.18;
    pos.z += zWave;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPosition.xyz;
    vNormal = normalize(normalMatrix * computedNormal);
    vFold = clamp(abs(hx - h) * 8.5 + abs(hy - h) * 6.0, 0.0, 1.5);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  uniform vec3 uColorPrimary;
  uniform vec3 uColorEdge;
  uniform float uOpacity;
  uniform float uLightMode;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec2 vUv;
  varying float vFold;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewPos);

    float ndotv = abs(dot(N, V));
    float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), mix(2.15, 1.45, uLightMode));

    float edgeDist = abs(vUv.y - 0.5) * 2.0;
    float softRibbonMask = smoothstep(1.0, 0.15, edgeDist);
    float silkCrest = smoothstep(0.55, 0.95, edgeDist) * smoothstep(1.0, 0.86, edgeDist);
    float internalFold = pow(clamp(vFold, 0.0, 1.0), 1.35) * mix(0.65, 1.05, uLightMode);
    float bodyFill = mix(0.0, 0.28, uLightMode) * softRibbonMask;

    float intensity = (bodyFill + fresnel * 0.95 + silkCrest * 1.25 + internalFold * 0.85) * softRibbonMask;
    float horizFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);

    vec3 col = mix(uColorPrimary, uColorEdge, clamp(fresnel * 0.72 + silkCrest * 0.88, 0.0, 1.0));
    float alpha = clamp(intensity * uOpacity * horizFade, 0.0, 0.94);

    gl_FragColor = vec4(col, alpha);
  }
`;

interface Ps3HeroWaveProps {
  reducedMotion?: boolean;
  lightMode?: boolean;
  intensity?: number;
  lowPower?: boolean;
}

export default function Ps3HeroWave({
  reducedMotion = false,
  lightMode = false,
  intensity = 1,
  lowPower = false,
}: Ps3HeroWaveProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || reducedMotion) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    camera.position.set(0, 0.1, 6.2);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1.25 : 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const ribbonGeo = new THREE.PlaneGeometry(
      18,
      1.85,
      lowPower ? 120 : 240,
      lowPower ? 32 : 64
    );

    const layersConfig = lightMode
      ? [
          { layer: 0.0, primary: new THREE.Color('#e55812'), edge: new THREE.Color('#ffb38a'), opacity: 0.62 },
          { layer: 1.1, primary: new THREE.Color('#f0641b'), edge: new THREE.Color('#ff8847'), opacity: 0.78 },
          { layer: 2.3, primary: new THREE.Color('#c94c0e'), edge: new THREE.Color('#ff6a1f'), opacity: 0.66 },
          { layer: 3.4, primary: new THREE.Color('#a94d24'), edge: new THREE.Color('#f6a77b'), opacity: 0.42 },
        ]
      : [
          { layer: 0.0, primary: new THREE.Color('#ff6a1f'), edge: new THREE.Color('#ffd0b0'), opacity: 0.78 },
          { layer: 1.1, primary: new THREE.Color('#e05510'), edge: new THREE.Color('#fff2e6'), opacity: 0.62 },
          { layer: 2.3, primary: new THREE.Color('#ff7b36'), edge: new THREE.Color('#ffffff'), opacity: 0.52 },
          { layer: 3.4, primary: new THREE.Color('#9e8c82'), edge: new THREE.Color('#fff8f2'), opacity: 0.36 },
        ];

    const materials: THREE.ShaderMaterial[] = [];
    layersConfig.forEach((cfg) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: lightMode ? THREE.NormalBlending : THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uLayer: { value: cfg.layer },
          uColorPrimary: { value: cfg.primary },
          uColorEdge: { value: cfg.edge },
          uOpacity: { value: cfg.opacity * intensity },
          uLightMode: { value: lightMode ? 1.0 : 0.0 },
        },
      });
      scene.add(new THREE.Mesh(ribbonGeo, mat));
      materials.push(mat);
    });

    const particleCount = lowPower ? 16 : 42;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSpeeds: number[] = [];

    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3] = (Math.random() - 0.5) * 10;
      particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 2.4;
      particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 1.5;
      particleSpeeds.push(0.15 + Math.random() * 0.35);
    }

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));

    const particleMat = new THREE.PointsMaterial({
      color: lightMode ? 0xe55812 : 0xffb38a,
      size: 0.045,
      transparent: true,
      opacity: 0.55 * intensity,
      blending: lightMode ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
    });

    scene.add(new THREE.Points(particleGeo, particleMat));

    const resize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth || window.innerWidth, 320);
      const h = Math.max(container.clientHeight || 520, 260);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };

    resize();
    window.addEventListener('resize', resize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    resizeObserver?.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      const elapsed = clock.getElapsedTime();

      for (const mat of materials) {
        mat.uniforms.uTime.value = elapsed;
      }

      const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let x = posAttr.getX(i) + 0.0025 * particleSpeeds[i];
        if (x > 5.2) x = -5.2;
        const y = posAttr.getY(i) + Math.sin(elapsed * 0.8 + i) * 0.0008;
        posAttr.setXY(i, x, y);
      }
      posAttr.needsUpdate = true;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      resizeObserver?.disconnect();
      ribbonGeo.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [reducedMotion, lightMode, intensity, lowPower]);

  const bgGradient =
    intensity < 0.99
      ? 'transparent'
      : lightMode
      ? 'radial-gradient(ellipse 85% 70% at 72% 40%, rgba(229, 88, 18, 0.12) 0%, rgba(229, 88, 18, 0.04) 42%, transparent 72%)'
      : 'radial-gradient(ellipse 85% 65% at 68% 46%, rgba(255, 106, 31, 0.14) 0%, rgba(32, 22, 18, 0.45) 48%, var(--bg-canvas) 100%)';

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden"
      style={{
        background: bgGradient,
        maskImage: 'linear-gradient(to bottom, black 0%, black 72%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(to bottom, black 0%, black 72%, transparent 100%)',
      }}
    />
  );
}
