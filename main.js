/* ============================================================
   VESPER AERO — Three.js scene + GSAP choreography
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const MOBILE = window.innerWidth < 768;

/* ============================================================
   THREE — scene setup
   ============================================================ */
let renderer, scene, camera, starField, droneRig, rotors, strobe, nebulaGroup, fleetSprites;
const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
const clock = new THREE.Clock();
let webglOK = true;

try {
  const canvas = document.getElementById("scene");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MOBILE ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
} catch (e) {
  webglOK = false;
}

if (webglOK) {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x08070f, 0.016);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 300);
  camera.position.set(0, 0.6, 9);

  scene.add(new THREE.AmbientLight(0x565d8a, 1.5));
  const moon = new THREE.DirectionalLight(0x9bb8ff, 2.4);
  moon.position.set(5, 8, 3);
  scene.add(moon);
  const fill = new THREE.DirectionalLight(0xffae34, 0.5);
  fill.position.set(-4, -3, 6);
  scene.add(fill);

  starField = createStars(MOBILE ? 2600 : 5200);
  scene.add(starField);

  nebulaGroup = createNebula();
  scene.add(nebulaGroup);

  ({ rig: droneRig, rotors, strobe } = createDrone());
  scene.add(droneRig);

  fleetSprites = createDistantFleet();
  scene.add(fleetSprites);

  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", (e) => {
    mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.ty = (e.clientY / window.innerHeight) * 2 - 1;
  });

  renderer.setAnimationLoop(tick);
}

/* ---------- stars (twinkling shader points) ---------- */
function createStars(count) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  const col = new Float32Array(count * 3);

  const palette = [
    new THREE.Color(0xcfd8ff), // cool white (most)
    new THREE.Color(0xcfd8ff),
    new THREE.Color(0xcfd8ff),
    new THREE.Color(0x9be8ff), // cyan
    new THREE.Color(0xffd9a0), // amber
  ];

  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 180;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 120;
    pos[i * 3 + 2] = -Math.random() * 140 + 15;
    size[i] = 0.6 + Math.random() * 1.8;
    phase[i] = Math.random() * Math.PI * 2;
    const c = palette[Math.floor(Math.random() * palette.length)];
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }

  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.65 + 0.35 * sin(uTime * 1.6 + aPhase);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (110.0 / -mv.z) * vTwinkle;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float a = smoothstep(0.5, 0.05, d);
        a += smoothstep(0.12, 0.0, d) * 0.6;
        gl_FragColor = vec4(vColor, a * vTwinkle);
      }
    `,
  });

  return new THREE.Points(geo, mat);
}

/* ---------- soft glow texture for sprites ---------- */
function makeGlowTexture(hex) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, hex);
  g.addColorStop(0.35, hex.replace("1)", "0.35)"));
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/* ---------- nebula washes ---------- */
function createNebula() {
  const group = new THREE.Group();
  const defs = [
    { color: "rgba(109,91,208,1)", scale: 90, pos: [-35, 12, -90], op: 0.16 },
    { color: "rgba(42,140,201,1)", scale: 70, pos: [40, -10, -100], op: 0.12 },
    { color: "rgba(201,122,42,1)", scale: 55, pos: [10, 25, -110], op: 0.08 },
  ];
  defs.forEach((d) => {
    const mat = new THREE.SpriteMaterial({
      map: makeGlowTexture(d.color),
      transparent: true,
      opacity: d.op,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(d.scale);
    s.position.set(...d.pos);
    group.add(s);
  });
  return group;
}

/* ---------- the ship: procedural quadcopter ---------- */
function createDrone() {
  const rig = new THREE.Group();
  const ship = new THREE.Group();
  rig.add(ship);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a2f4d, metalness: 0.65, roughness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c2036, metalness: 0.55, roughness: 0.5 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0c0f1a, metalness: 0.95, roughness: 0.1 });

  // fuselage
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.3, 1.5), bodyMat);
  ship.add(body);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 1.7), darkMat);
  spine.position.y = 0.21;
  ship.add(spine);

  // sensor gimbal under the nose
  const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), glassMat);
  gimbal.position.set(0, -0.24, 0.62);
  ship.add(gimbal);

  // arms + rotors
  const rotorsArr = [];
  const corners = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
  ];
  corners.forEach(([sx, sz], i) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 0.13), darkMat);
    arm.position.set(sx * 0.62, 0.02, sz * 0.62);
    arm.rotation.y = -sx * sz * Math.PI / 4;
    ship.add(arm);

    const tip = new THREE.Vector3(sx * 1.15, 0.1, sz * 1.15);

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 16), bodyMat);
    motor.position.copy(tip);
    ship.add(motor);

    const rotor = new THREE.Group();
    rotor.position.copy(tip).add(new THREE.Vector3(0, 0.11, 0));
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.015, 0.09), darkMat);
    const blade2 = blade1.clone();
    blade2.rotation.y = Math.PI / 2;
    rotor.add(blade1, blade2);
    const blur = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 32),
      new THREE.MeshBasicMaterial({ color: 0x9bb4ff, transparent: true, opacity: 0.07, side: THREE.DoubleSide })
    );
    blur.rotation.x = -Math.PI / 2;
    rotor.add(blur);
    rotor.userData.dir = i % 2 === 0 ? 1 : -1;
    ship.add(rotor);
    rotorsArr.push(rotor);
  });

  // navigation lights: port red / starboard green / tail strobe
  const navLight = (hex, x, z) => {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 12, 8),
      new THREE.MeshBasicMaterial({ color: hex })
    );
    dot.position.set(x, 0.02, z);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(`rgba(${hex >> 16 & 255},${hex >> 8 & 255},${hex & 255},1)`),
      transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(0.7);
    glow.position.copy(dot.position);
    ship.add(dot, glow);
    return dot;
  };
  navLight(0xff3d5a, -1.15, 1.15);  // port (left, front)
  navLight(0x36e08a, 1.15, 1.15);   // starboard (right, front)

  const strobeDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  strobeDot.position.set(0, 0.1, -0.85);
  const strobeGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture("rgba(255,255,255,1)"),
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  strobeGlow.scale.setScalar(1.2);
  strobeGlow.position.copy(strobeDot.position);
  ship.add(strobeDot, strobeGlow);

  // amber beacon light washing the hull
  const beacon = new THREE.PointLight(0xffae34, 2.2, 7);
  beacon.position.set(0, -0.5, 0);
  ship.add(beacon);

  rig.position.set(MOBILE ? 0.8 : 3.4, MOBILE ? 3.3 : 1.1, MOBILE ? -2.5 : 0);
  rig.scale.setScalar(MOBILE ? 0.7 : 1);
  rig.rotation.y = -0.5;

  return { rig, rotors: rotorsArr, strobe: { dot: strobeDot, glow: strobeGlow } };
}

/* ---------- distant fleet: sister ships on the horizon ---------- */
function createDistantFleet() {
  const group = new THREE.Group();
  const tex = makeGlowTexture("rgba(255,174,52,1)");
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0.5 + Math.random() * 0.3,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    s.scale.setScalar(0.6 + Math.random() * 0.7);
    s.position.set((Math.random() - 0.5) * 55, 2 + Math.random() * 8, -20 - Math.random() * 30);
    s.userData.speed = 0.4 + Math.random() * 0.7;
    group.add(s);
  }
  return group;
}

/* ---------- render loop ---------- */
function tick() {
  const t = clock.getElapsedTime();
  const dt = Math.min(clock.getDelta(), 0.05) || 0.016;

  starField.material.uniforms.uTime.value = t;

  // rotors + hover bob
  rotors.forEach((r) => { r.rotation.y += (REDUCED ? 4 : 38) * dt * r.userData.dir; });
  if (!REDUCED) {
    droneRig.children[0].position.y = Math.sin(t * 1.5) * 0.12;
    droneRig.children[0].rotation.z = Math.sin(t * 0.9) * 0.04;
    droneRig.children[0].rotation.x = Math.cos(t * 1.2) * 0.03;
  }

  // tail strobe: double-blink every 1.6 s
  const phase = t % 1.6;
  const on = phase < 0.07 || (phase > 0.18 && phase < 0.25);
  strobe.glow.material.opacity = on ? 0.9 : 0;
  strobe.dot.material.color.setHex(on ? 0xffffff : 0x555566);

  // distant fleet drifts across the sky
  fleetSprites.children.forEach((s) => {
    s.position.x += s.userData.speed * dt;
    if (s.position.x > 32) s.position.x = -32;
  });

  // mouse parallax
  if (!REDUCED) {
    mouse.x += (mouse.tx - mouse.x) * 0.04;
    mouse.y += (mouse.ty - mouse.y) * 0.04;
    camera.position.x += (mouse.x * 0.6 - camera.position.x) * 0.05;
    droneRig.rotation.y += ((-0.5 + mouse.x * 0.25) - droneRig.rotation.y) * 0.04;
  }
  camera.lookAt(0, 0.4, 0);

  renderer.render(scene, camera);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  starField.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio, 2);
}

/* ============================================================
   GSAP — intro, scroll flight, reveals
   ============================================================ */

/* ---------- intro ---------- */
if (REDUCED) {
  gsap.set("[data-intro], [data-intro-line]", { opacity: 1 });
} else {
  gsap.set("[data-intro]", { opacity: 0, y: 24 });
  gsap.set("[data-intro-line]", { yPercent: 110 });

  const intro = gsap.timeline({ delay: 0.25, defaults: { ease: "power4.out" } });
  intro
    .to("[data-intro-line]", { yPercent: 0, duration: 1.2, stagger: 0.14 })
    .to("[data-intro]", { opacity: 1, y: 0, duration: 0.9, stagger: 0.08 }, "-=0.7");
}

/* ---------- scroll = ascent: camera climbs through the stars ---------- */
const altValue = document.getElementById("altValue");
const altDot = document.getElementById("altDot");

function setAltitude(p) {
  if (altValue) altValue.textContent = String(Math.round(p * 4500)).padStart(4, "0");
  if (altDot) altDot.style.top = `${100 - p * 100}%`;
}
setAltitude(0);

if (webglOK && !REDUCED) {
  gsap.timeline({
    scrollTrigger: {
      trigger: document.body,
      start: "top top",
      end: "bottom bottom",
      scrub: 1.2,
      onUpdate: (self) => setAltitude(self.progress),
    },
    defaults: { ease: "none" },
  })
    .to(droneRig.position, { x: MOBILE ? -1 : -2.4, y: -3.6, z: -7 }, 0)
    .to(droneRig.rotation, { z: 0.22, x: -0.3 }, 0)
    .to(starField.rotation, { x: -0.5, z: 0.16 }, 0)
    .to(nebulaGroup.position, { y: -14 }, 0)
    .to(camera.position, { y: 2.6 }, 0);
} else if (!webglOK || REDUCED) {
  // still tie the altimeter to scroll — it's cheap and informative
  ScrollTrigger.create({
    trigger: document.body,
    start: "top top",
    end: "bottom bottom",
    onUpdate: (self) => setAltitude(self.progress),
  });
}

/* ---------- section reveals ---------- */
gsap.utils.toArray("[data-reveal]").forEach((el) => {
  if (REDUCED) return;
  gsap.from(el, {
    opacity: 0,
    y: 42,
    duration: 0.95,
    ease: "power3.out",
    scrollTrigger: { trigger: el, start: "top 86%" },
  });
});

/* ---------- counters ---------- */
gsap.utils.toArray("[data-count]").forEach((el) => {
  const to = parseFloat(el.dataset.to);
  const decimals = parseInt(el.dataset.decimals || "0", 10);
  if (REDUCED) {
    el.textContent = to.toFixed(decimals);
    return;
  }
  const obj = { v: 0 };
  gsap.to(obj, {
    v: to,
    duration: 2,
    ease: "power2.out",
    scrollTrigger: { trigger: el, start: "top 88%" },
    onUpdate: () => { el.textContent = obj.v.toFixed(decimals); },
  });
});

/* ---------- marquee ---------- */
if (!REDUCED) {
  gsap.to("#marqueeTrack", { xPercent: -50, repeat: -1, duration: 28, ease: "none" });
}

/* ---------- constellation draws itself ---------- */
gsap.utils.toArray("[data-draw]").forEach((path, i) => {
  const len = path.getTotalLength();
  path.style.strokeDasharray = len;
  if (REDUCED) return;
  gsap.fromTo(path,
    { strokeDashoffset: len },
    {
      strokeDashoffset: 0,
      duration: 1.2,
      delay: i * 0.12,
      ease: "power2.inOut",
      scrollTrigger: { trigger: ".constellation-wrap", start: "top 75%" },
    }
  );
});

/* ============================================================
   Mobile menu
   ============================================================ */
const navToggle = document.getElementById("navToggle");
const mobileMenu = document.getElementById("mobileMenu");

function closeMenu() {
  document.body.classList.remove("menu-open");
  navToggle.setAttribute("aria-expanded", "false");
  mobileMenu.setAttribute("aria-hidden", "true");
}

navToggle.addEventListener("click", () => {
  const open = document.body.classList.toggle("menu-open");
  navToggle.setAttribute("aria-expanded", String(open));
  mobileMenu.setAttribute("aria-hidden", String(!open));
});

mobileMenu.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeMenu));
