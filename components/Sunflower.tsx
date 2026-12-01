"use client";
import { useEffect, useRef } from "react";
import * as T from "three";

/** Sculpted 3D sunflower, locked facing forward, spinning clockwise (v2.6 behaviour). */
export default function Sunflower() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wrap = ref.current; if (!wrap) return;
    let renderer: T.WebGLRenderer;
    try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" }); }
    catch { wrap.classList.add("nogl"); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(280, 280);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    wrap.appendChild(renderer.domElement);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1, 0.1, 50); camera.position.set(0, 0, 10.6);
    scene.add(new T.HemisphereLight(0xfffaf0, 0xb07a20, 0.8 * Math.PI));
    const key = new T.DirectionalLight(0xffffff, 1.1 * Math.PI); key.position.set(-4, 5, 7); scene.add(key);
    const rim = new T.DirectionalLight(0xffd27a, 0.7 * Math.PI); rim.position.set(4, -2, -3); scene.add(rim);
    const flower = new T.Group(); scene.add(flower);

    const L = 2.15, W = 0.74, sh = new T.Shape();
    sh.moveTo(0, 0);
    sh.bezierCurveTo(W * 0.30, L * 0.10, W * 0.62, L * 0.55, W * 0.46, L * 0.86);
    sh.bezierCurveTo(W * 0.34, L * 1.04, -W * 0.34, L * 1.04, -W * 0.46, L * 0.86);
    sh.bezierCurveTo(-W * 0.62, L * 0.55, -W * 0.30, L * 0.10, 0, 0);
    const petalGeo = new T.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 8, curveSegments: 40 });
    petalGeo.translate(0, 0.05, -0.025); petalGeo.computeVertexNormals();
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, shade = 0.5 + 0.5 * Math.sin(a + 0.6);
      const mat = new T.MeshPhysicalMaterial({ color: new T.Color().setHSL(0.118 - shade * 0.016, 0.95, 0.56 - shade * 0.07, T.SRGBColorSpace), roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.5 });
      const holder = new T.Group(); holder.rotation.z = a; holder.position.z = i * 0.012;
      const m = new T.Mesh(petalGeo, mat); m.rotation.set(-0.10, 0.78, -0.22);
      holder.add(m); flower.add(holder);
    }
    const zTop = N * 0.012 + 0.04, RD = 0.68, prof: T.Vector2[] = [];
    for (let k = 0; k <= 24; k++) { const t = k / 24, c = Math.cos(t * Math.PI / 2); prof.push(new T.Vector2(Math.max(RD * Math.sin(t * Math.PI / 2), 0.0001), 0.20 * c + 0.06 * c ** 6)); }
    prof.push(new T.Vector2(RD, -0.02));
    const base = new T.Mesh(new T.LatheGeometry(prof, 72).rotateX(Math.PI / 2), new T.MeshPhysicalMaterial({ color: new T.Color(0x3a1d09), roughness: 0.62, clearcoat: 0.2, side: T.DoubleSide }));
    base.position.z = zTop; flower.add(base);
    const ring = new T.Mesh(new T.TorusGeometry(RD, 0.085, 24, 96), new T.MeshPhysicalMaterial({ color: new T.Color(0xB5620C), roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.35 }));
    ring.position.z = zTop; flower.add(ring);
    const NS = 190, gold = Math.PI * (3 - Math.sqrt(5)), RS = RD * 0.86;
    const seeds = new T.InstancedMesh(new T.SphereGeometry(1, 20, 14), new T.MeshPhysicalMaterial({ roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.45 }), NS);
    const dm = new T.Object3D(), cA = new T.Color(0x9a6a1e), cB = new T.Color(0x6a3810), cC = new T.Color(0x4a240b);
    for (let i = 0; i < NS; i++) {
      const r = Math.sqrt((i + 0.5) / NS) * RS, ang = i * gold, x = Math.cos(ang) * r, y = Math.sin(ang) * r, tt = r / RD;
      const cc = Math.sqrt(Math.max(0, 1 - tt * tt)), zz = zTop + 0.20 * cc + 0.06 * cc ** 6 + 0.008, sz = 0.036 + tt * 0.022;
      dm.position.set(x, y, zz); dm.scale.set(sz, sz, sz * 0.7); dm.lookAt(x * 1.6, y * 1.6, zz + 1.2); dm.updateMatrix();
      seeds.setMatrixAt(i, dm.matrix);
      const t2 = r / RS; seeds.setColorAt(i, t2 < 0.35 ? cA.clone().lerp(cB, t2 / 0.35) : cB.clone().lerp(cC, (t2 - 0.35) / 0.65));
    }
    flower.add(seeds);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0; const t0 = performance.now();
    const frame = () => { if (!reduce) flower.rotation.z = -((performance.now() - t0) / 1000) * 0.35; renderer.render(scene, camera); if (!reduce) raf = requestAnimationFrame(frame); };
    frame();
    return () => { cancelAnimationFrame(raf); renderer.dispose(); renderer.domElement.remove(); };
  }, []);
  return <div className="sunwrap" aria-hidden="true" ref={ref} />;
}
