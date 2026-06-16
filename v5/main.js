/* ============================================================
   KELVIN° — thermal terrain (Three.js) + scan choreography (GSAP)
   vertex-displaced fbm terrain · inferno colormap · scan sweep ·
   3D→2D anomaly tags projected onto the viewport
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const NARROW = window.innerWidth < 768;

/* anomalies: world position, tag anchor height, detection data.
   narrow viewports get a tighter spread so tags stay in frame */
const XS = window.innerWidth < 768 ? 0.42 : 1;
const ANOMALIES = [
  { x: -18 * XS, z: -20, y: 8.5 },
  { x: 14 * XS, z: -6, y: 8.0 },
  { x: -8 * XS, z: 8, y: 7.5 },
  { x: 20 * XS, z: 18, y: 7.0 },
];

let webglOK = true;
let uniforms = null;
let camera = null;
let scanActive = false;

/* ============================================================
   THREE — thermal terrain
   ============================================================ */
try {
  const canvas = document.getElementById("ir");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0x08080b, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, NARROW ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.position.set(0, 26, 52);

  const geo = new THREE.PlaneGeometry(180, 100, NARROW ? 130 : 210, NARROW ? 72 : 116);
  geo.rotateX(-Math.PI / 2); // bake: position.xz is world ground plane

  uniforms = {
    uTime: { value: 0 },
    uOffset: { value: new THREE.Vector2(0, 0) },
    uScan: { value: REDUCED ? 50 : -50 },
    uCamPos: { value: camera.position },
    uHot: { value: ANOMALIES.map((a) => new THREE.Vector4(a.x, a.z, 6.5, 0.5)) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform vec2 uOffset;
      uniform vec4 uHot[4];
      varying float vHeat;
      varying vec3 vWorld;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
        return v;
      }

      void main() {
        vec3 p = position;
        vec2 q = p.xz + uOffset;
        float h = fbm(q * 0.045) * 6.2;
        float heat = fbm(q * 0.075 + 31.7) * 0.52;

        for (int i = 0; i < 4; i++) {
          vec2 d = p.xz - uHot[i].xy;
          float g = exp(-dot(d, d) / (uHot[i].z * uHot[i].z));
          heat += g * uHot[i].w;
          h += g * 1.4;
        }

        p.y = h;
        vHeat = clamp(heat, 0.0, 1.0);
        vWorld = p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uScan;
      uniform float uTime;
      uniform vec3 uCamPos;
      varying float vHeat;
      varying vec3 vWorld;

      /* inferno colormap, polynomial fit (Zucker) */
      vec3 inferno(float t) {
        const vec3 c0 = vec3(0.00021894, 0.00165100, -0.01948090);
        const vec3 c1 = vec3(0.10651342, 0.56392837, 3.93271239);
        const vec3 c2 = vec3(11.60249192, -3.97283529, -15.94242397);
        const vec3 c3 = vec3(-41.70399613, 17.43639888, 44.35414520);
        const vec3 c4 = vec3(77.16293570, -33.40235894, -81.80730926);
        const vec3 c5 = vec3(-71.31942825, 32.62606426, 73.20951986);
        const vec3 c6 = vec3(25.13112622, -12.24266895, -23.07032500);
        return c0 + t * (c1 + t * (c2 + t * (c3 + t * (c4 + t * (c5 + t * c6)))));
      }

      void main() {
        float scanned = step(vWorld.z, uScan);
        vec3 col = inferno(vHeat);

        /* unscanned ground reads dim; the sweep brightens it to full */
        col *= mix(0.32, 1.0, scanned);

        /* white-hot sweep line */
        float line = exp(-pow((vWorld.z - uScan) * 1.1, 2.0));
        col += vec3(1.0, 0.98, 0.90) * line * 0.85;

        /* faint rolling shutter shimmer */
        col *= 0.975 + 0.025 * sin(vWorld.z * 3.0 - uTime * 3.0);

        /* fade at distance into the void */
        float fade = smoothstep(150.0, 55.0, distance(vWorld, uCamPos));
        col *= fade;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const terrain = new THREE.Mesh(geo, mat);
  scene.add(terrain);

  /* mouse parallax */
  const mouse = { x: 0, tx: 0 };
  if (!REDUCED) {
    window.addEventListener("pointermove", (e) => {
      mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
    });
  }

  /* tag projection */
  const tagEls = Array.from(document.querySelectorAll(".tag"));
  const proj = new THREE.Vector3();

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    uniforms.uTime.value += dt;

    /* terrain flows beneath the camera except while holding a scan */
    if (!REDUCED && !scanActive) uniforms.uOffset.value.y -= dt * 1.6;

    if (!REDUCED) {
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      camera.position.x = mouse.x * 2.2;
    }
    camera.lookAt(0, 1, -10);

    /* pin anomaly tags to their world positions */
    if (!REDUCED) {
      ANOMALIES.forEach((a, i) => {
        proj.set(a.x, a.y, a.z).project(camera);
        const el = tagEls[i];
        if (proj.z > 1) { el.style.transform = "translate(-200vw,0)"; return; }
        const sx = (proj.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-proj.y * 0.5 + 0.5) * window.innerHeight;
        el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      });
    }

    renderer.render(scene, camera);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
} catch (e) {
  webglOK = false; // solid near-black stands in
}

/* ============================================================
   GSAP — intro
   ============================================================ */
if (REDUCED) {
  gsap.set("[data-up], [data-h1]", { opacity: 1 });
} else {
  gsap.set("[data-h1]", { yPercent: 112 });
  gsap.set("[data-up]", { opacity: 0, y: 24 });

  gsap.timeline({ delay: 0.25, defaults: { ease: "power4.out" } })
    .to("[data-h1]", { yPercent: 0, duration: 1.1, stagger: 0.13 })
    .to(".hero [data-up]", { opacity: 1, y: 0, duration: 0.9, stagger: 0.1 }, "-=0.6");
}

/* ============================================================
   GSAP — the scan
   ============================================================ */
const faults = gsap.utils.toArray(".fault");
const tags = gsap.utils.toArray(".tag");
const sweepPct = document.getElementById("sweepPct");

/* detection thresholds along the sweep (z from -47 → 47) */
const THRESH = ANOMALIES.map((a) => (a.z + 49) / 94);

if (!REDUCED && webglOK) {
  const scan = { z: -50 };
  gsap.to(scan, {
    z: 50,
    ease: "none",
    scrollTrigger: {
      trigger: "#scan",
      pin: ".scan-pin",
      start: "top top",
      end: "+=260%",
      scrub: 0.8,
      onToggle: (self) => {
        scanActive = self.isActive;
        tags.forEach((t) => t.classList.toggle("is-viewable", self.isActive));
        if (!self.isActive) tags.forEach((t) => t.classList.remove("is-on"));
      },
      onUpdate: (self) => {
        if (sweepPct) sweepPct.textContent = String(Math.round(self.progress * 100)).padStart(3, "0");
        THRESH.forEach((th, i) => {
          const on = self.isActive && self.progress > th;
          faults[i].classList.toggle("is-on", on);
          tags[i].classList.toggle("is-on", on);
        });
      },
    },
    onUpdate: () => { if (uniforms) uniforms.uScan.value = scan.z; },
  });

  /* camera leans in while scanning */
  gsap.to(camera.position, {
    y: 19, z: 42, ease: "none",
    scrollTrigger: { trigger: "#scan", start: "top top", end: "+=260%", scrub: 0.8 },
  });

  /* the viewfinder dims for reading, reheats for dispatch */
  gsap.to("#ir", {
    opacity: 0.22, ease: "none",
    scrollTrigger: { trigger: "#reads", start: "top 75%", end: "top 25%", scrub: true },
  });
  gsap.to("#ir", {
    opacity: 0.8, ease: "none",
    scrollTrigger: { trigger: "#book", start: "top 85%", end: "top 35%", scrub: true },
  });
} else {
  /* reduced motion / no WebGL: scan complete, findings on the record */
  faults.forEach((f) => f.classList.add("is-on"));
  if (sweepPct) sweepPct.textContent = "100";
}

/* ---------- post-scan reveals ---------- */
if (!REDUCED) {
  gsap.utils.toArray("#scan [data-up], .block [data-up]").forEach((el) => {
    gsap.to(el, {
      opacity: 1, y: 0, duration: 0.9, ease: "power3.out",
      scrollTrigger: { trigger: el, start: "top 85%" },
    });
  });

  gsap.utils.toArray("[data-bar]").forEach((el) => {
    gsap.from(el, {
      scaleX: 0, duration: 1.3, ease: "power4.inOut",
      scrollTrigger: { trigger: el, start: "top 88%" },
    });
  });
}

/* ============================================================
   Viewfinder life: REC timer + spot temperature
   ============================================================ */
const recTime = document.getElementById("recTime");
const t0 = Date.now();
setInterval(() => {
  if (!recTime) return;
  const s = Math.floor((Date.now() - t0) / 1000);
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  recTime.textContent = `${hh}:${mm}:${ss}`;
}, 1000);

const spotTemp = document.getElementById("spotTemp");
if (spotTemp && !REDUCED) {
  window.addEventListener("pointermove", (e) => {
    const x = e.clientX / window.innerWidth;
    const y = e.clientY / window.innerHeight;
    const t = 21 + 9 * Math.sin(x * 3.1) * Math.cos(y * 2.3) + 4 * Math.sin(x * 9.7 + y * 5.1);
    spotTemp.textContent = t.toFixed(1);
  });
}
