/* ============================================================
   ATELIER VOL — dark gallery
   PMREM environment reflections · mirror floor · spotlight rooms ·
   drag-with-momentum turntable (the visitor turns the piece)
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const NARROW = window.innerWidth < 768;

let webglOK = true;

try {
  const canvas = document.getElementById("gallery");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, NARROW ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x121110);
  scene.fog = new THREE.Fog(0x121110, 16, 42);

  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);

  /* ---------- environment: a tiny lit room, baked to PMREM ---------- */
  {
    const envScene = new THREE.Scene();
    const grad = new THREE.Mesh(
      new THREE.SphereGeometry(30, 16, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `
          varying vec3 vP;
          void main(){
            float h = normalize(vP).y * 0.5 + 0.5;
            vec3 lo = vec3(0.030, 0.026, 0.022);
            vec3 mi = vec3(0.110, 0.095, 0.075);
            vec3 hi = vec3(0.020, 0.018, 0.016);
            vec3 c = mix(lo, mi, smoothstep(0.15, 0.5, h));
            c = mix(c, hi, smoothstep(0.6, 0.95, h));
            gl_FragColor = vec4(c, 1.0);
          }`,
      })
    );
    envScene.add(grad);
    const strip = (x, y, z, w, h, ry, color, glow) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
      );
      m.material.color.multiplyScalar(glow);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      envScene.add(m);
    };
    strip(-9, 7, 0, 1.2, 9, Math.PI / 2, new THREE.Color(1, 0.97, 0.9), 8);   // tall cool strip
    strip(8, 5, -4, 7, 0.9, -Math.PI / 2.4, new THREE.Color(1, 0.85, 0.6), 6); // warm strip
    strip(0, 9.5, 6, 5, 0.7, 0, new THREE.Color(1, 1, 1), 4);                  // ceiling slit
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.05).texture;
    pmrem.dispose();
  }

  /* ---------- lights ---------- */
  scene.add(new THREE.AmbientLight(0xfff4e2, 0.16));

  const spot = new THREE.SpotLight(0xffdcae, 3.0, 60, 0.5, 0.55, 1.2);
  spot.position.set(2.5, 9, 4);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0004;
  scene.add(spot);
  spot.target.position.set(0, 1.6, 0);
  scene.add(spot.target);

  /* visible beam */
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(2.7, 9, 36, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffe6c2, transparent: true, opacity: 0.05,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })
  );
  scene.add(cone);

  /* ---------- floor, plinth, dock ---------- */
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(60, 48),
    new THREE.MeshStandardMaterial({
      color: 0x171614, roughness: 0.32, metalness: 0.55,
      transparent: true, opacity: 0.88,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const stone = new THREE.MeshStandardMaterial({ color: 0x232120, roughness: 0.4, metalness: 0.15 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xc9a96a, roughness: 0.22, metalness: 1.0 });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.62, 1.5, 48), stone);
  plinth.position.y = 0.75;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  scene.add(plinth);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.018, 12, 64), goldMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 1.49;
  scene.add(trim);

  /* the dock — exhibit III, waiting at stage right */
  {
    const walnut = new THREE.MeshStandardMaterial({ color: 0x4a3120, roughness: 0.55, metalness: 0.05 });
    const alu = new THREE.MeshStandardMaterial({ color: 0x8e8b86, roughness: 0.3, metalness: 0.85 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 1.7), walnut);
    base.position.set(3.6, 0.25, -0.4);
    base.castShadow = true;
    scene.add(base);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.07, 36), alu);
    pad.position.set(3.6, 0.54, -0.4);
    pad.castShadow = true;
    scene.add(pad);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.013, 10, 48), goldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(3.6, 0.58, -0.4);
    scene.add(ring);
  }

  /* ---------- the aircraft (premium quad, ducted fans) ---------- */
  function buildAircraft(ghost) {
    const titanium = new THREE.MeshStandardMaterial({ color: 0x35363c, roughness: 0.24, metalness: 0.92 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.42, metalness: 0.6 });
    const brass = goldMat.clone();
    const glass = new THREE.MeshStandardMaterial({ color: 0x0c1018, roughness: 0.06, metalness: 0.95 });
    const mats = [titanium, carbon, brass, glass];
    if (ghost) {
      mats.forEach((m) => { m.transparent = true; m.opacity = 0.26; m.depthWrite = false; });
    }

    const g = new THREE.Group();
    const rotors = [];
    const sh = (m) => { if (!ghost) m.castShadow = true; return m; };

    const body = sh(new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.35, 8, 20), carbon));
    body.rotation.x = Math.PI / 2;
    g.add(body);

    const band = sh(new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.015, 10, 40), brass));
    band.rotation.x = 0;
    band.position.z = 0.25;
    g.add(band);

    const canopy = sh(new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass));
    canopy.position.set(0, 0.22, 0.55);
    g.add(canopy);

    /* gimbal: brass cage + sapphire eye */
    const cage1 = sh(new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.013, 8, 32), brass));
    cage1.position.set(0, -0.42, 0.78);
    g.add(cage1);
    const cage2 = cage1.clone();
    cage2.rotation.y = Math.PI / 2;
    g.add(cage2);
    const eye = sh(new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), glass));
    eye.position.set(0, -0.42, 0.78);
    g.add(eye);

    [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([sx, sz], i) => {
      const a = Math.atan2(sz, sx);
      const arm = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.55, 10), titanium));
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = -a;
      arm.position.set(sx * 0.82, 0.05, sz * 0.82);
      g.add(arm);

      const duct = sh(new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.065, 14, 48), titanium));
      duct.rotation.x = Math.PI / 2;
      duct.position.set(sx * 1.62, 0.05, sz * 1.62);
      g.add(duct);

      const lip = sh(new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.012, 8, 48), brass));
      lip.rotation.x = Math.PI / 2;
      lip.position.set(sx * 1.62, 0.13, sz * 1.62);
      g.add(lip);

      const bell = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.2, 14), brass));
      bell.position.set(sx * 1.62, 0.0, sz * 1.62);
      g.add(bell);

      const rotor = new THREE.Group();
      rotor.position.set(sx * 1.62, 0.07, sz * 1.62);
      const b1 = sh(new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.014, 0.085), carbon));
      const b2 = b1.clone();
      b2.rotation.y = Math.PI / 2;
      rotor.add(b1, b2);
      rotor.userData.dir = i % 2 ? 1 : -1;
      rotors.push(rotor);
      g.add(rotor);
    });

    return { group: g, rotors };
  }

  const piece = buildAircraft(false);
  piece.group.position.y = 2.25;
  scene.add(piece.group);

  const ghost = buildAircraft(true); // the reflection in the floor
  ghost.group.scale.y = -1;
  scene.add(ghost.group);

  /* ---------- dust in the beam ---------- */
  const dust = (() => {
    const n = 150;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(Math.random()) * 2.4;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * 8;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffe9c8, size: 0.035, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    scene.add(p);
    return p;
  })();

  /* ---------- rooms: camera + light per exhibit ---------- */
  const VIEWS = {
    entry: { theta: 0.6, phi: 1.22, dist: NARROW ? 13 : 9.5, tx: NARROW ? 0 : -1.9, ty: 1.9 },
    ex1:   { theta: 1.15, phi: 1.12, dist: NARROW ? 10.5 : 7.6, tx: NARROW ? 0 : 2.3, ty: 2.0 },
    ex2:   { theta: -0.55, phi: 1.42, dist: NARROW ? 8.5 : 6.2, tx: NARROW ? 0 : -1.7, ty: 1.5 },
    ex3:   { theta: 0.32, phi: 1.18, dist: NARROW ? 15 : 11, tx: NARROW ? 0 : 2.6, ty: 1.4 },
    viewing: { theta: 0.5, phi: 1.3, dist: NARROW ? 20 : 17, tx: 0, ty: 4.6 },
  };
  const LIGHTS = {
    entry: { color: 0xffdcae, intensity: 3.0, angle: 0.5, x: 2.5, y: 9, z: 4 },
    ex1:   { color: 0xfff6ea, intensity: 3.5, angle: 0.42, x: -6.5, y: 6.5, z: 2.5 },
    ex2:   { color: 0xdfe7ff, intensity: 2.7, angle: 0.34, x: 1.5, y: 5, z: 6 },
    ex3:   { color: 0xffd9a0, intensity: 2.9, angle: 0.62, x: 4.5, y: 8.5, z: 4 },
    viewing: { color: 0xffdcae, intensity: 2.6, angle: 0.5, x: 2.5, y: 9, z: 4 },
  };

  const view = { ...VIEWS.entry };

  function roomCut(name) {
    gsap.to(view, { ...VIEWS[name], duration: 1.5, ease: "power2.inOut", overwrite: "auto" });
    const L = LIGHTS[name];
    const c = new THREE.Color(L.color);
    gsap.to(spot.color, { r: c.r, g: c.g, b: c.b, duration: 1.5, ease: "power2.inOut" });
    gsap.to(spot, { intensity: L.intensity, angle: L.angle, duration: 1.5, ease: "power2.inOut" });
    gsap.to(spot.position, { x: L.x, y: L.y, z: L.z, duration: 1.5, ease: "power2.inOut" });
  }

  if (!REDUCED) {
    [[".entry", "entry"], ["#ex1", "ex1"], ["#ex2", "ex2"], ["#ex3", "ex3"], ["#viewing", "viewing"]].forEach(([sel, name]) => {
      ScrollTrigger.create({
        trigger: sel,
        start: "top 55%",
        end: "bottom 55%",
        onEnter: () => roomCut(name),
        onEnterBack: () => roomCut(name),
      });
    });
  }

  /* ---------- drag to turn the piece ---------- */
  let rotY = 0.5;
  let vel = 0;
  let dragging = false;
  let lastX = 0;
  let lastTouch = 0;

  if (!REDUCED) {
    canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      lastX = e.clientX;
      canvas.classList.add("dragging");
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      rotY += dx * 0.007;
      vel = dx * 0.007;
      lastTouch = performance.now();
    });
    const release = (e) => {
      dragging = false;
      canvas.classList.remove("dragging");
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
  }

  /* ---------- loop ---------- */
  const clock = new THREE.Clock();
  const beamTarget = new THREE.Vector3(0, 1.6, 0);
  const dir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    /* momentum + idle turn */
    if (!dragging) {
      rotY += vel;
      vel *= 0.94;
      if (!REDUCED && performance.now() - lastTouch > 3000) rotY += dt * 0.12;
    }

    piece.group.rotation.y = rotY;
    piece.group.position.y = 2.25 + (REDUCED ? 0 : Math.sin(t * 0.9) * 0.07);
    piece.rotors.forEach((r) => { r.rotation.y += (REDUCED ? 0.5 : 3.2) * dt * r.userData.dir; });

    /* mirror image */
    ghost.group.rotation.y = rotY;
    ghost.group.position.y = -piece.group.position.y;
    ghost.rotors.forEach((r, i) => { r.rotation.y = -piece.rotors[i].rotation.y; });

    /* beam follows the light */
    dir.copy(beamTarget).sub(spot.position).normalize();
    cone.position.copy(spot.position).addScaledVector(dir, 4.5);
    cone.quaternion.setFromUnitVectors(up, dir.clone().negate());

    /* dust rises */
    if (!REDUCED) {
      const p = dust.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) + dt * 0.12;
        if (y > 8) y = 0;
        p.setY(i, y);
      }
      p.needsUpdate = true;
    }

    /* camera */
    camera.position.set(
      view.tx + view.dist * Math.sin(view.phi) * Math.sin(view.theta),
      view.ty + view.dist * Math.cos(view.phi),
      view.dist * Math.sin(view.phi) * Math.cos(view.theta)
    );
    camera.lookAt(view.tx, view.ty, 0);

    renderer.render(scene, camera);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
} catch (e) {
  webglOK = false;
}

/* ============================================================
   GSAP — gallery reveals
   ============================================================ */
if (REDUCED) {
  gsap.set("[data-veil], #entryTitle", { opacity: 1 });
} else {
  gsap.set("[data-veil]", { opacity: 0, y: 18 });

  gsap.timeline({ delay: 0.3 })
    .fromTo("#entryTitle",
      { letterSpacing: "0.26em", opacity: 0 },
      { letterSpacing: "0.02em", opacity: 1, duration: 2.0, ease: "power2.out" })
    .to(".entry [data-veil]", { opacity: 1, y: 0, duration: 1.3, ease: "power2.out", stagger: 0.18 }, "-=1.4");

  gsap.utils.toArray("#ex1 [data-veil], #ex2 [data-veil], #ex3 [data-veil], .provenance [data-veil], .viewing [data-veil]")
    .forEach((el) => {
      gsap.to(el, {
        opacity: 1, y: 0, duration: 1.4, ease: "power2.out",
        scrollTrigger: { trigger: el, start: "top 84%" },
      });
    });
}
