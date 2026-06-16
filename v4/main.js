/* ============================================================
   ALTO AERIAL — one continuous flight
   sky-dome shader · procedural clouds · CatmullRom camera path
   · InstancedMesh fleet formation, all scrubbed by scroll
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const NARROW = window.innerWidth < 768;

const INK = 0x0c2740;
const ORANGE = 0xff5a1f;

const flight = { p: REDUCED ? 0.55 : 0 }; // 0 = dock, 1 = destination
let webglOK = true;

/* ============================================================
   THREE scene
   ============================================================ */
let renderer, scene, camera, fleet, clouds;
const clock = new THREE.Clock();
const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

/* the flight path */
const path = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 3, 14),
  new THREE.Vector3(3, 7, -22),
  new THREE.Vector3(-4, 15, -55),
  new THREE.Vector3(2, 30, -95),
  new THREE.Vector3(0, 28, -130),
  new THREE.Vector3(-2, 12, -170),
]);

try {
  const canvas = document.getElementById("sky");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, NARROW ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xdceefc, 30, 160);

  camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 900);

  /* ---------- sky dome: gradient + sun, in one fragment shader ---------- */
  const sunDir = new THREE.Vector3(0.35, 0.45, -0.82).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { uSunDir: { value: sunDir } },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSunDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 horizon = vec3(0.93, 0.97, 1.00);
        vec3 mid     = vec3(0.55, 0.78, 0.97);
        vec3 zenith  = vec3(0.13, 0.42, 0.84);
        vec3 col = mix(horizon, mid, smoothstep(0.42, 0.62, h));
        col = mix(col, zenith, smoothstep(0.62, 0.97, h));
        float s = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.97, 0.88) * pow(s, 900.0) * 1.6; // disc
        col += vec3(1.0, 0.92, 0.78) * pow(s, 9.0) * 0.20;  // halo
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(640, 32, 18), skyMat);
  scene.add(skyDome);

  /* light for the fleet */
  scene.add(new THREE.AmbientLight(0xcfe4ff, 1.1));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.2);
  sun.position.copy(sunDir).multiplyScalar(100);
  scene.add(sun);

  /* ---------- procedural cloud sprites ---------- */
  function cloudTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const ctx = c.getContext("2d");
    for (let i = 0; i < 14; i++) {
      const x = 50 + Math.random() * 156;
      const y = 90 + Math.random() * 80;
      const r = 26 + Math.random() * 44;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.65, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    return new THREE.CanvasTexture(c);
  }

  clouds = new THREE.Group();
  const texA = cloudTexture();
  const texB = cloudTexture();
  const COUNT = NARROW ? 42 : 70;
  for (let i = 0; i < COUNT; i++) {
    const mat = new THREE.SpriteMaterial({
      map: Math.random() < 0.5 ? texA : texB,
      transparent: true,
      depthWrite: false,
      opacity: 0.55 + Math.random() * 0.4,
    });
    const s = new THREE.Sprite(mat);
    const high = Math.random() < 0.16;
    s.position.set(
      (Math.random() - 0.5) * 95,
      high ? 24 + Math.random() * 9 : 9 + Math.random() * 11,
      18 - Math.random() * 210
    );
    const sc = high ? 10 + Math.random() * 8 : 16 + Math.random() * 22;
    s.scale.set(sc * (1.3 + Math.random() * 0.5), sc, 1);
    s.userData.drift = (Math.random() - 0.5) * 0.18;
    clouds.add(s);
  }
  scene.add(clouds);

  /* ---------- the fleet: 3 InstancedMeshes sharing matrices ---------- */
  const FLEET = NARROW ? 14 : 22;
  const hullMat = new THREE.MeshStandardMaterial({ color: INK, metalness: 0.2, roughness: 0.6 });
  const podMat = new THREE.MeshStandardMaterial({ color: ORANGE, metalness: 0.1, roughness: 0.5 });

  const bodyGeo = new THREE.BoxGeometry(0.55, 0.17, 0.55);
  const armAGeo = new THREE.BoxGeometry(1.8, 0.05, 0.13);
  armAGeo.rotateY(Math.PI / 4);
  const armBGeo = new THREE.BoxGeometry(1.8, 0.05, 0.13);
  armBGeo.rotateY(-Math.PI / 4);
  const podGeo = new THREE.BoxGeometry(0.34, 0.16, 0.34);
  podGeo.translate(0, -0.17, 0);

  const parts = [
    new THREE.InstancedMesh(bodyGeo, hullMat, FLEET),
    new THREE.InstancedMesh(armAGeo, hullMat, FLEET),
    new THREE.InstancedMesh(armBGeo, hullMat, FLEET),
    new THREE.InstancedMesh(podGeo, podMat, FLEET),
  ];
  parts.forEach((m) => scene.add(m));

  /* echelon formation offsets + per-ship phase */
  const formation = [];
  for (let i = 0; i < FLEET; i++) {
    const row = Math.floor(i / 2) + 1;
    const side = i % 2 === 0 ? 1 : -1;
    formation.push({
      dx: side * row * 1.5 + (Math.random() - 0.5) * 0.5,
      dy: (Math.random() - 0.5) * 1.4,
      dz: -row * 1.35 + (Math.random() - 0.5) * 0.6,
      phase: Math.random() * Math.PI * 2,
    });
  }

  const dummy = new THREE.Object3D();
  const lookTarget = new THREE.Vector3();

  fleet = { parts, formation, dummy, lookTarget };

  /* ---------- interaction + loop ---------- */
  if (!REDUCED) {
    window.addEventListener("pointermove", (e) => {
      mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.ty = (e.clientY / window.innerHeight) * 2 - 1;
    });
  }

  const camPos = new THREE.Vector3();
  const camAim = new THREE.Vector3();
  const leadPos = new THREE.Vector3();
  const leadAim = new THREE.Vector3();

  renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime();
    const p = flight.p;

    /* camera rides the path */
    path.getPointAt(p, camPos);
    path.getPointAt(Math.min(p + 0.05, 1), camAim);
    if (!REDUCED) {
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
    }
    camera.position.set(camPos.x + mouse.x * 1.2, camPos.y + 0.4 - mouse.y * 0.8, camPos.z);
    camera.lookAt(camAim);
    skyDome.position.copy(camera.position);

    /* the formation flies just ahead */
    const lp = Math.min(p + 0.055, 0.995);
    path.getPointAt(lp, leadPos);
    path.getPointAt(Math.min(lp + 0.02, 1), leadAim);
    const heading = leadAim.clone().sub(leadPos).normalize();

    /* on final approach the formation breaks and sinks to its own pads */
    const breakUp = THREE.MathUtils.smoothstep(p, 0.78, 1);
    const spread = 1 + breakUp * 3.4;
    const sink = breakUp * 5;

    fleet.formation.forEach((f, i) => {
      const bob = REDUCED ? 0 : Math.sin(t * 1.4 + f.phase) * 0.3;
      dummy.position.set(
        leadPos.x + f.dx * spread,
        leadPos.y + f.dy + bob - sink + (NARROW ? 2.4 : 0),
        leadPos.z + f.dz * spread
      );
      lookTarget.copy(dummy.position).add(heading);
      dummy.lookAt(lookTarget);
      dummy.rotation.z = REDUCED ? 0 : Math.sin(t * 0.9 + f.phase) * 0.08;
      dummy.updateMatrix();
      fleet.parts.forEach((m) => m.setMatrixAt(i, dummy.matrix));
    });
    fleet.parts.forEach((m) => { m.instanceMatrix.needsUpdate = true; });

    /* slow cloud drift */
    if (!REDUCED) {
      clouds.children.forEach((c) => { c.position.x += c.userData.drift * 0.016; });
    }

    renderer.render(scene, camera);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
} catch (e) {
  webglOK = false; // CSS sky gradient takes over
}

/* ============================================================
   GSAP — scroll IS the flight
   ============================================================ */
const ribbonPlane = document.getElementById("ribbonPlane");

if (!REDUCED && webglOK) {
  gsap.to(flight, {
    p: 1,
    ease: "none",
    scrollTrigger: {
      trigger: document.body,
      start: "top top",
      end: "bottom bottom",
      scrub: 1.1,
      onUpdate: (self) => {
        ribbonPlane.style.left = `${(self.progress * 100).toFixed(2)}%`;
      },
    },
  });
} else {
  ScrollTrigger.create({
    trigger: document.body,
    start: "top top",
    end: "bottom bottom",
    onUpdate: (self) => {
      ribbonPlane.style.left = `${(self.progress * 100).toFixed(2)}%`;
    },
  });
}

/* ---------- intro ---------- */
if (REDUCED) {
  gsap.set("[data-rise], [data-line]", { opacity: 1 });
} else {
  gsap.set("[data-line]", { yPercent: 112 });
  gsap.set("[data-rise]", { opacity: 0, y: 26 });

  gsap.timeline({ delay: 0.2, defaults: { ease: "power4.out" } })
    .to("[data-line]", { yPercent: 0, duration: 1.1, stagger: 0.13 })
    .to(".takeoff [data-rise]", { opacity: 1, y: 0, duration: 0.9, stagger: 0.1 }, "-=0.6");

  /* boarding passes + arrival copy rise in on approach */
  gsap.utils.toArray(".wp [data-rise], .arrival [data-rise]").forEach((el) => {
    gsap.to(el, {
      opacity: 1, y: 0, duration: 1.0, ease: "power3.out",
      scrollTrigger: { trigger: el, start: "top 82%" },
    });
  });

  /* counters */
  gsap.utils.toArray("[data-count]").forEach((el) => {
    const to = parseInt(el.dataset.to, 10);
    const obj = { v: 0 };
    gsap.to(obj, {
      v: to,
      duration: 1.8,
      ease: "power2.out",
      scrollTrigger: { trigger: el, start: "top 85%" },
      onUpdate: () => { el.textContent = Math.round(obj.v).toLocaleString("en-US"); },
    });
  });
}

if (REDUCED) {
  gsap.utils.toArray("[data-count]").forEach((el) => {
    el.textContent = parseInt(el.dataset.to, 10).toLocaleString("en-US");
  });
}
