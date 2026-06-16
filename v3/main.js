/* ============================================================
   MURMUR & CO. — particle murmuration (Three.js) + GSAP chapters
   Shapes: 0 firefly field → 1 flock wave → 2 drone → 3 atlas
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const NARROW = window.innerWidth < 768;
const COUNT = NARROW ? 7000 : 14000;

/* ============================================================
   Shape generators — each returns Float32Array(COUNT * 3)
   ============================================================ */
function shapeField(n) {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = (Math.random() - 0.5) * 26;
    a[i * 3 + 1] = (Math.random() - 0.5) * 14;
    a[i * 3 + 2] = -Math.random() * 7 + 1.5; // keep fireflies off the lens
  }
  return a;
}

/* a swooping band of birds — three overlapping sine waves */
function shapeFlock(n) {
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = Math.random();
    const band = Math.floor(Math.random() * 3);
    const x = (t - 0.5) * 19;
    const y =
      Math.sin(t * Math.PI * 2.1 + band * 1.7) * 2.2 +
      Math.sin(t * 9.0 + band) * 0.6 +
      (band - 1) * 1.4;
    // gaussian-ish thickness
    const th = (Math.random() + Math.random() + Math.random() - 1.5) * 0.9;
    a[i * 3] = x;
    a[i * 3 + 1] = y + th;
    a[i * 3 + 2] = (Math.random() - 0.5) * 3.2 + Math.sin(t * 5 + band) * 0.8;
  }
  return a;
}

/* drone silhouette: body slab, four arms, four rotor rings, gimbal */
function shapeDrone(n) {
  const a = new Float32Array(n * 3);
  const S = 1.22; // overall scale
  const inBox = (i, cx, cy, cz, w, h, d) => {
    a[i * 3] = (cx + (Math.random() - 0.5) * w) * S;
    a[i * 3 + 1] = (cy + (Math.random() - 0.5) * h) * S;
    a[i * 3 + 2] = (cz + (Math.random() - 0.5) * d) * S;
  };
  const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let i = 0; i < n; i++) {
    const r = Math.random();
    if (r < 0.22) {
      // body
      inBox(i, 0, 0, 0, 2.0, 0.55, 2.7);
    } else if (r < 0.30) {
      // gimbal ball under the nose
      const v = new THREE.Vector3().randomDirection().multiplyScalar(0.42 * Math.cbrt(Math.random()));
      a[i * 3] = v.x * S;
      a[i * 3 + 1] = (v.y * 0.9 - 0.55) * S;
      a[i * 3 + 2] = (v.z + 1.1) * S;
    } else if (r < 0.55) {
      // arms: line from body corner to tip + jitter
      const [sx, sz] = corners[Math.floor(Math.random() * 4)];
      const t = Math.random();
      a[i * 3] = (sx * (0.9 + t * 1.45) + (Math.random() - 0.5) * 0.22) * S;
      a[i * 3 + 1] = (0.12 + (Math.random() - 0.5) * 0.2) * S;
      a[i * 3 + 2] = (sz * (0.9 + t * 1.45) + (Math.random() - 0.5) * 0.22) * S;
    } else {
      // rotor rings at the four tips
      const [sx, sz] = corners[Math.floor(Math.random() * 4)];
      const ang = Math.random() * Math.PI * 2;
      const rad = 1.05 + (Math.random() - 0.5) * 0.16;
      a[i * 3] = (sx * 2.35 + Math.cos(ang) * rad) * S;
      a[i * 3 + 1] = (0.3 + (Math.random() - 0.5) * 0.12) * S;
      a[i * 3 + 2] = (sz * 2.35 + Math.sin(ang) * rad) * S;
    }
  }
  return a;
}

/* atlas: globe surface + one tilted orbital ring */
function shapeAtlas(n) {
  const a = new Float32Array(n * 3);
  const R = 3.4;
  const tilt = 0.55;
  for (let i = 0; i < n; i++) {
    if (Math.random() < 0.78) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(R);
      a[i * 3] = v.x;
      a[i * 3 + 1] = v.y;
      a[i * 3 + 2] = v.z;
    } else {
      const ang = Math.random() * Math.PI * 2;
      const rad = 5.1 + (Math.random() - 0.5) * 0.22;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      const y = (Math.random() - 0.5) * 0.1;
      a[i * 3] = x;
      a[i * 3 + 1] = y * Math.cos(tilt) - z * Math.sin(tilt) * 0.4;
      a[i * 3 + 2] = z;
    }
  }
  return a;
}

/* ============================================================
   THREE scene
   ============================================================ */
let uniforms = null;
let swarm = null;
let camera = null;
let webglOK = true;

try {
  const canvas = document.getElementById("dusk");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, NARROW ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, NARROW ? 15 : 12);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(shapeField(COUNT), 3)); // shape 0
  geo.setAttribute("aPos1", new THREE.BufferAttribute(shapeFlock(COUNT), 3));
  geo.setAttribute("aPos2", new THREE.BufferAttribute(shapeDrone(COUNT), 3));
  geo.setAttribute("aPos3", new THREE.BufferAttribute(shapeAtlas(COUNT), 3));

  const seeds = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) seeds[i] = Math.random();
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

  uniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },          // 0..3 across the chapters
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
  };

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: `
      attribute vec3 aPos1;
      attribute vec3 aPos2;
      attribute vec3 aPos3;
      attribute float aSeed;
      uniform float uTime;
      uniform float uProgress;
      uniform float uPixelRatio;
      varying float vSeed;
      varying float vGlow;

      void main() {
        vSeed = aSeed;
        float p = uProgress;
        vec3 pos =
          p < 1.0 ? mix(position, aPos1, smoothstep(0.0, 1.0, p)) :
          p < 2.0 ? mix(aPos1, aPos2, smoothstep(0.0, 1.0, p - 1.0)) :
                    mix(aPos2, aPos3, smoothstep(0.0, 1.0, p - 2.0));

        // firefly wander, stronger in the loose field state
        float wander = mix(0.42, 0.12, clamp(p, 0.0, 1.0));
        pos += vec3(
          sin(uTime * 0.55 + aSeed * 61.0),
          cos(uTime * 0.45 + aSeed * 47.0),
          sin(uTime * 0.65 + aSeed * 83.0)
        ) * wander;

        // in the loose field, only the brighter half of the swarm is lit;
        // the rest arrive as the shapes form
        vGlow = (0.66 + 0.34 * sin(uTime * 1.7 + aSeed * 90.0))
              * mix(step(0.55, aSeed), 1.0, clamp(p, 0.0, 1.0));

        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = (1.0 + aSeed * 1.8) * uPixelRatio * (30.0 / -mv.z)
                     * (0.66 + 0.34 * vGlow);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying float vSeed;
      varying float vGlow;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float alpha = smoothstep(0.5, 0.08, d);
        // copper to rose, a few pale embers
        vec3 copper = vec3(0.878, 0.576, 0.416);
        vec3 rose   = vec3(0.910, 0.486, 0.373);
        vec3 pale   = vec3(0.953, 0.913, 0.866);
        vec3 col = mix(copper, rose, vSeed);
        if (vSeed > 0.92) col = pale;
        gl_FragColor = vec4(col, alpha * 0.5 * vGlow);
      }
    `,
  });

  swarm = new THREE.Points(geo, mat);
  swarm.frustumCulled = false;
  scene.add(swarm);

  /* render loop */
  const clock = new THREE.Clock();
  const mouse = { x: 0, tx: 0 };
  if (!REDUCED) {
    window.addEventListener("pointermove", (e) => {
      mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
    });
  }

  renderer.setAnimationLoop(() => {
    uniforms.uTime.value = clock.getElapsedTime() * (REDUCED ? 0.25 : 1);
    if (!REDUCED) {
      mouse.x += (mouse.tx - mouse.x) * 0.03;
      swarm.rotation.y += ((mouse.x * 0.12) - swarm.rotation.y) * 0.03;
    }
    // the atlas turns slowly once formed
    if (uniforms.uProgress.value > 2.6) swarm.rotation.y += 0.0006;
    renderer.render(scene, camera);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
  });
} catch (e) {
  webglOK = false; // dusk gradient + ember glow still carry the page
}

/* ============================================================
   GSAP — overture intro
   ============================================================ */
if (REDUCED) {
  gsap.set("[data-fade]", { opacity: 1 });
} else {
  gsap.set("[data-fade]", { opacity: 0, y: 26 });
  gsap.to(".overture [data-fade]", {
    opacity: 1, y: 0, duration: 1.3, ease: "power3.out", stagger: 0.16, delay: 0.3,
  });
}

/* ============================================================
   GSAP — pinned chapter morph with snap
   ============================================================ */
const stage = document.getElementById("chapterStage");
const chapters = gsap.utils.toArray(".chapter");

if (!REDUCED && webglOK) {
  stage.classList.add("is-pinned");
  gsap.set(chapters, { autoAlpha: 0 });

  const tl = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: {
      trigger: "#chapters",
      start: "top top",
      end: "+=340%",
      pin: true,
      scrub: 1,
      snap: {
        snapTo: [0.233, 0.566, 0.9],
        duration: { min: 0.25, max: 0.7 },
        ease: "power1.inOut",
        delay: 0.1,
        directional: false,
        inertia: false,
      },
    },
  });

  chapters.forEach((ch, i) => {
    // morph to shape i+1 during the first half of each chapter-third
    tl.to(uniforms.uProgress, { value: i + 1, duration: 0.5 }, i);
    // text rises after the shape settles, leaves before the next morph
    tl.fromTo(ch,
      { autoAlpha: 0, y: 34 },
      { autoAlpha: 1, y: 0, duration: 0.18, ease: "power2.out" }, i + 0.5);
    if (i < chapters.length - 1) {
      tl.to(ch, { autoAlpha: 0, y: -30, duration: 0.14, ease: "power2.in" }, i + 0.86);
    } else {
      tl.to(ch, { autoAlpha: 0, y: -30, duration: 0.14, ease: "power2.in" }, i + 0.9);
    }
  });

  // slight camera approach over the whole movement
  tl.to(camera.position, { z: NARROW ? 13 : 10.4, duration: 3 }, 0);
  // tip the swarm toward the lens while the drone is formed (it lies in
  // the XZ plane and reads as a line when seen edge-on), level out for the atlas
  tl.to(swarm.rotation, { x: -0.62, duration: 0.5 }, 1)
    .to(swarm.rotation, { x: 0, duration: 0.5 }, 2);
} else {
  // stacked chapters, fully visible; atlas formed if WebGL is up
  gsap.set(chapters, { autoAlpha: 1 });
  if (webglOK) uniforms.uProgress.value = STATIC ? 0 : 3;
}

/* ============================================================
   GSAP — editorial reveals
   ============================================================ */
if (!REDUCED) {
  gsap.utils.toArray(".folio [data-fade], .coda [data-fade]").forEach((el) => {
    gsap.to(el, {
      opacity: 1, y: 0, duration: 1.1, ease: "power3.out",
      scrollTrigger: { trigger: el, start: "top 86%" },
    });
  });

  // numerals wipe in from behind a clip edge
  gsap.utils.toArray("[data-wipe]").forEach((el) => {
    gsap.from(el, {
      clipPath: "inset(0 100% 0 0)",
      duration: 1.2,
      ease: "power4.inOut",
      scrollTrigger: { trigger: el, start: "top 85%" },
    });
  });

  // the canvas dims while reading the editorial pages, returns for the coda
  if (webglOK) {
    gsap.to("#dusk", {
      opacity: 0.38, ease: "none",
      scrollTrigger: { trigger: "#services", start: "top 70%", end: "top 20%", scrub: true },
    });
    gsap.to("#dusk", {
      opacity: 1, ease: "none",
      scrollTrigger: { trigger: "#contact", start: "top 80%", end: "top 30%", scrub: true },
    });
  }
}
