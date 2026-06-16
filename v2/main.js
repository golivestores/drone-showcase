/* ============================================================
   ASTROLABE AERIAL WORKS — wireframe Three.js + GSAP sheets
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const INK = 0x1d3fbf;
const VERMILION = 0xe8442e;

const inkLine = () => new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.9 });

/* ============================================================
   THREE — shared helpers
   ============================================================ */
const views = []; // { renderer, camera, scene, canvas, visible, update }

function createView(canvasId, fov, pos, look) {
  const canvas = document.getElementById(canvasId);
  try {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
    camera.position.set(...pos);
    camera.lookAt(...look);
    const scene = new THREE.Scene();
    const view = {
      renderer, camera, scene, canvas, visible: true, update: null,
      resize() {
        const w = canvas.clientWidth || 1;
        const h = canvas.clientHeight || 1;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
    };
    view.resize();
    views.push(view);
    return view;
  } catch (e) {
    return null; // WebGL unavailable — the drawing frames still show grid + crosshair
  }
}

function wire(geom) {
  return new THREE.LineSegments(new THREE.EdgesGeometry(geom), inkLine());
}

function circleLine(r, segments, material) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  return new THREE.Line(geo, material || inkLine());
}

/* ============================================================
   Wireframe drone builder (shared by hero + exploded views)
   ============================================================ */
function buildWireDrone() {
  const group = new THREE.Group();

  // avionics core
  const core = new THREE.Group();
  core.add(wire(new THREE.BoxGeometry(1.0, 0.3, 1.3)));
  const battery = wire(new THREE.BoxGeometry(0.52, 0.16, 0.74));
  battery.position.y = -0.06;
  core.add(battery);
  group.add(core);

  // carbon top shell
  const shell = new THREE.Group();
  shell.add(wire(new THREE.BoxGeometry(1.22, 0.16, 1.62)));
  shell.position.y = 0.27;
  group.add(shell);

  // arms + motors + rotors
  const armAssemblies = [];
  const rotors = [];
  [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([sx, sz]) => {
    const assembly = new THREE.Group();

    const arm = wire(new THREE.BoxGeometry(1.3, 0.06, 0.12));
    arm.position.set(sx * 0.55, 0.06, sz * 0.55);
    arm.rotation.y = -sx * sz * Math.PI / 4;
    assembly.add(arm);

    const motor = wire(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 8));
    motor.position.set(sx * 0.98, 0.1, sz * 0.98);
    assembly.add(motor);

    const rotor = new THREE.Group();
    rotor.position.set(sx * 0.98, 0.22, sz * 0.98);
    const blade1 = wire(new THREE.BoxGeometry(0.92, 0.012, 0.08));
    const blade2 = blade1.clone();
    blade2.rotation.y = Math.PI / 2;
    const ring = circleLine(0.5, 32);
    rotor.add(blade1, blade2, ring);
    rotor.userData.dir = sx * sz > 0 ? 1 : -1;
    assembly.add(rotor);

    rotors.push(rotor);
    armAssemblies.push({ group: assembly, sx, sz });
    group.add(assembly);
  });

  // payload gimbal
  const gimbal = new THREE.Group();
  const ball = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.SphereGeometry(0.24, 8, 5)),
    inkLine()
  );
  gimbal.add(ball);
  const mount = wire(new THREE.BoxGeometry(0.18, 0.14, 0.18));
  mount.position.y = 0.22;
  gimbal.add(mount);
  gimbal.position.set(0, -0.33, 0.46);
  group.add(gimbal);

  // landing skids
  const skids = new THREE.Group();
  [-0.52, 0.52].forEach((x) => {
    const rail = wire(new THREE.BoxGeometry(0.07, 0.05, 1.5));
    rail.position.set(x, 0, 0);
    skids.add(rail);
    [-0.5, 0.5].forEach((z) => {
      const strut = wire(new THREE.BoxGeometry(0.05, 0.42, 0.05));
      strut.position.set(x, 0.23, z);
      skids.add(strut);
    });
  });
  skids.position.y = -0.62;
  group.add(skids);

  return { group, core, shell, gimbal, skids, rotors, armAssemblies };
}

/* ============================================================
   View 01 — hero: rotating general-arrangement drawing
   ============================================================ */
const azReadout = document.getElementById("azReadout");
const heroView = createView("heroCanvas", 38, [2.7, 1.9, 3.5], [0, -0.1, 0]);

if (heroView) {
  const drone = buildWireDrone();
  drone.group.scale.setScalar(1.25);
  heroView.scene.add(drone.group);

  // ground reference circle, like a drawing's datum
  const datum = circleLine(1.55, 48);
  datum.material.opacity = 0.35;
  datum.position.y = -1.05;
  heroView.scene.add(datum);

  let mouseTilt = 0;
  if (!REDUCED) {
    window.addEventListener("pointermove", (e) => {
      mouseTilt = (e.clientY / window.innerHeight - 0.5) * 0.3;
    });
  }

  heroView.update = (t, dt) => {
    drone.group.rotation.y += (REDUCED ? 0.05 : 0.35) * dt;
    drone.group.rotation.x += (mouseTilt - drone.group.rotation.x) * 0.05;
    drone.rotors.forEach((r) => { r.rotation.y += (REDUCED ? 0.6 : 6) * dt * r.userData.dir; });
    if (azReadout) {
      const az = ((drone.group.rotation.y * 180) / Math.PI) % 360;
      azReadout.textContent = az.toFixed(1).padStart(5, "0");
    }
  };
}

/* ============================================================
   View 02 — exploded projection (scroll-driven)
   ============================================================ */
const NARROW = window.innerWidth < 768;
const explodedView = createView(
  "explodedCanvas", 34,
  NARROW ? [4.3, 2.9, 5.6] : [3.4, 2.3, 4.4],
  [0, -0.05, 0]
);
let explodedDrone = null;

if (explodedView) {
  explodedDrone = buildWireDrone();
  explodedDrone.group.scale.setScalar(1.1);
  explodedDrone.group.rotation.y = 0.6;
  explodedView.scene.add(explodedDrone.group);

  explodedView.update = (t, dt) => {
    explodedDrone.rotors.forEach((r) => { r.rotation.y += (REDUCED ? 0.4 : 2.5) * dt * r.userData.dir; });
  };
}

/* one timeline describes the explosion; scrubbed or played depending on context */
function buildExplodeTimeline(extra = {}) {
  const d = explodedDrone;
  const tl = gsap.timeline({ defaults: { ease: "none" }, ...extra });
  if (!d) return tl;
  tl.to(d.shell.position, { y: 1.5 }, 0)
    .to(d.gimbal.position, { y: -1.45 }, 0)
    .to(d.skids.position, { y: -1.9 }, 0)
    .to(d.group.rotation, { y: 2.4 }, 0);
  d.rotors.forEach((r) => tl.to(r.position, { y: 1.05 }, 0));
  d.armAssemblies.forEach((a) => tl.to(a.group.position, { x: a.sx * 0.42, z: a.sz * 0.42 }, 0));
  // callouts surface one by one across the scrub
  gsap.utils.toArray("[data-callout]").forEach((c, i) => {
    tl.fromTo(c, { autoAlpha: 0, x: -14 }, { autoAlpha: 1, x: 0, duration: 0.14 }, 0.12 + i * 0.16);
  });
  return tl;
}

/* ============================================================
   View 05 — globe with corridors
   ============================================================ */
const globeView = createView("globeCanvas", 36, [0, 0.6, 5.2], [0, 0, 0]);

function llToVec(lat, lon, r) {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

if (globeView) {
  const R = 1.7;
  const globe = new THREE.Group();
  globe.rotation.z = 0.2;
  globeView.scene.add(globe);

  // latitude rings
  for (let i = -3; i <= 3; i++) {
    const lat = (i * Math.PI) / 8;
    const ring = circleLine(Math.cos(lat) * R, 64);
    ring.material.opacity = i === 0 ? 0.55 : 0.28;
    ring.position.y = Math.sin(lat) * R;
    globe.add(ring);
  }
  // longitude rings
  for (let i = 0; i < 6; i++) {
    const ring = circleLine(R, 64);
    ring.material.opacity = 0.28;
    ring.rotation.z = Math.PI / 2;
    ring.rotation.y = (i * Math.PI) / 6;
    globe.add(ring);
  }

  // corridors between stations
  const stations = {
    london: [51.5, -0.1], rotterdam: [51.9, 4.5], oslo: [59.9, 10.7],
    dubai: [25.2, 55.3], singapore: [1.35, 103.8], nairobi: [-1.3, 36.8],
    houston: [29.7, -95.4], santiago: [-33.4, -70.6],
  };
  const corridors = [
    ["london", "dubai"], ["rotterdam", "nairobi"], ["oslo", "london"],
    ["dubai", "singapore"], ["houston", "santiago"], ["london", "houston"],
  ];

  const dotMat = new THREE.MeshBasicMaterial({ color: VERMILION });
  const ships = [];

  corridors.forEach(([a, b], i) => {
    const va = llToVec(...stations[a], R).normalize();
    const vb = llToVec(...stations[b], R).normalize();
    const pts = [];
    for (let s = 0; s <= 40; s++) {
      const t = s / 40;
      const v = new THREE.Vector3().copy(va).lerp(vb, t).normalize();
      v.multiplyScalar(R * (1 + Math.sin(Math.PI * t) * 0.22));
      pts.push(v);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(64));
    const line = new THREE.Line(geo, new THREE.LineDashedMaterial({
      color: INK, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.85,
    }));
    line.computeLineDistances();
    globe.add(line);

    [va, vb].forEach((v) => {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), dotMat);
      dot.position.copy(v).multiplyScalar(R);
      globe.add(dot);
    });

    const ship = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), dotMat);
    ship.userData = { curve, offset: i / corridors.length };
    globe.add(ship);
    ships.push(ship);
  });

  globeView.update = (t, dt) => {
    globe.rotation.y += (REDUCED ? 0.02 : 0.12) * dt;
    ships.forEach((s) => {
      const p = (t * 0.045 + s.userData.offset) % 1;
      s.position.copy(s.userData.curve.getPointAt(p));
    });
  };
}

/* ============================================================
   Render loop — only draw views that are on screen
   ============================================================ */
if (views.length) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const v = views.find((x) => x.canvas === en.target);
      if (v) v.visible = en.isIntersecting;
    });
  }, { rootMargin: "120px" });
  views.forEach((v) => io.observe(v.canvas));

  const clock = new THREE.Clock();
  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    views.forEach((v) => {
      if (!v.visible) return;
      if (v.update) v.update(t, dt);
      v.renderer.render(v.scene, v.camera);
    });
    requestAnimationFrame(frame);
  }
  frame();

  window.addEventListener("resize", () => views.forEach((v) => v.resize()));
}

/* ============================================================
   GSAP — headline character split
   ============================================================ */
const heroTitle = document.getElementById("heroTitle");
if (heroTitle) {
  const text = heroTitle.textContent;
  heroTitle.textContent = "";
  const holder = document.createElement("span");
  holder.setAttribute("aria-hidden", "true");
  text.split(" ").forEach((word, wi, arr) => {
    const w = document.createElement("span");
    w.className = "word";
    [...word].forEach((ch) => {
      const s = document.createElement("span");
      s.className = "char";
      s.textContent = ch;
      w.appendChild(s);
    });
    holder.appendChild(w);
    if (wi < arr.length - 1) holder.appendChild(document.createTextNode(" "));
  });
  heroTitle.appendChild(holder);

  if (!REDUCED) {
    gsap.from(".char", {
      y: "1.1em",
      opacity: 0,
      duration: 0.65,
      ease: "back.out(1.7)",
      stagger: 0.035,
      delay: 0.15,
    });
    gsap.from(".dim-line, .hero-sub, .hero-ctas", {
      opacity: 0, y: 18, duration: 0.8, ease: "power3.out", delay: 0.7, stagger: 0.1,
    });
  }
}

/* ============================================================
   GSAP — responsive scroll choreography
   ============================================================ */
const hpanels = document.getElementById("hpanels");
const mm = gsap.matchMedia();

if (STATIC) {
  // screenshot/verification mode: final states, no pinning
  buildExplodeTimeline({ paused: true }).progress(1);
  gsap.set("[data-callout]", { autoAlpha: 1 });
} else {
  /* desktop with motion: pinned exploded scrub + horizontal fleet */
  mm.add("(min-width: 900px) and (prefers-reduced-motion: no-preference)", () => {
    gsap.set("[data-callout]", { autoAlpha: 0 });

    buildExplodeTimeline({
      scrollTrigger: {
        trigger: "#airframe",
        pin: ".exploded-pin",
        start: "top top",
        end: "+=160%",
        scrub: 1,
      },
    });

    hpanels.classList.add("is-horizontal");
    gsap.to(hpanels, {
      x: () => -(hpanels.scrollWidth - window.innerWidth),
      ease: "none",
      scrollTrigger: {
        trigger: "#fleet",
        start: "top top",
        end: () => "+=" + (hpanels.scrollWidth - window.innerWidth),
        scrub: 1,
        pin: true,
        invalidateOnRefresh: true,
      },
    });
    ScrollTrigger.refresh();

    return () => hpanels.classList.remove("is-horizontal");
  });

  /* mobile or reduced motion: play explosion on enter, panels stay stacked */
  mm.add("(max-width: 899px), (prefers-reduced-motion: reduce)", () => {
    if (REDUCED) {
      buildExplodeTimeline({ paused: true }).progress(1);
      gsap.set("[data-callout]", { autoAlpha: 1 });
      return;
    }
    gsap.set("[data-callout]", { autoAlpha: 0 });
    const tl = buildExplodeTimeline({ paused: true, defaults: { ease: "power2.inOut" } });
    tl.duration(1.8);
    ScrollTrigger.create({
      trigger: ".exploded-stage",
      start: "top 70%",
      onEnter: () => tl.play(),
      onLeaveBack: () => tl.reverse(),
    });
  });
}

/* ---------- smaller scroll moments ---------- */
if (!REDUCED) {
  gsap.from(".ops-row", {
    opacity: 0, x: -28, duration: 0.7, ease: "power3.out", stagger: 0.09,
    scrollTrigger: { trigger: ".ops-table", start: "top 80%" },
  });
  // facts stamp themselves onto the sheet
  gsap.from(".fact-block", {
    opacity: 0, scale: 1.18, duration: 0.5, ease: "back.out(2)", stagger: 0.12,
    scrollTrigger: { trigger: ".routes-facts", start: "top 80%" },
  });
  gsap.from(".stamp-btn-invert", {
    opacity: 0, scale: 1.6, rotate: 8, duration: 0.55, ease: "back.out(2.5)",
    scrollTrigger: { trigger: "#contact", start: "top 60%" },
  });
}

/* ---------- fixed sheet indicator ---------- */
const sheetNo = document.getElementById("sheetNo");
const sheetName = document.getElementById("sheetName");

gsap.utils.toArray("[data-sheet]").forEach((sec) => {
  const set = () => {
    sheetNo.textContent = sec.dataset.sheet;
    sheetName.textContent = sec.dataset.sheetName;
  };
  ScrollTrigger.create({
    trigger: sec,
    start: "top 55%",
    end: "bottom 55%",
    onEnter: set,
    onEnterBack: set,
  });
});

/* hide the indicator while the title block is on screen */
ScrollTrigger.create({
  trigger: ".title-block",
  start: "top 96%",
  onEnter: () => gsap.set(".sheet-indicator", { autoAlpha: 0 }),
  onLeaveBack: () => gsap.set(".sheet-indicator", { autoAlpha: 1 }),
});

/* ============================================================
   Mobile menu
   ============================================================ */
const navToggle = document.getElementById("navToggle");
const mobileMenu = document.getElementById("mobileMenu");

navToggle.addEventListener("click", () => {
  const open = document.body.classList.toggle("menu-open");
  navToggle.textContent = open ? "CLOSE" : "MENU";
  navToggle.setAttribute("aria-expanded", String(open));
  mobileMenu.setAttribute("aria-hidden", String(!open));
});

mobileMenu.querySelectorAll("a").forEach((a) =>
  a.addEventListener("click", () => {
    document.body.classList.remove("menu-open");
    navToggle.textContent = "MENU";
    navToggle.setAttribute("aria-expanded", "false");
    mobileMenu.setAttribute("aria-hidden", "true");
  })
);
