/* ============================================================
   MAGPIE WORKS — 1-bit ordered-dither render pipeline
   scene → low-res RenderTarget → Bayer threshold quad (2 colours)
   camera HARD-CUTS between catalogue plates on scroll
   ============================================================ */
const THREE = window.THREE;
const gsap = window.gsap;
const ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

const STATIC = new URLSearchParams(location.search).has("static");
const REDUCED = STATIC || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const NARROW = window.innerWidth < 768;
const PIXEL = NARROW ? 2 : 3; // chunk size of the dither grid

const PAPER = new THREE.Color("#f2f2ee");
const INK = new THREE.Color("#141414");

let webglOK = true;
let dither = null; // post uniforms
let view = null;   // animatable camera params

try {
  const canvas = document.getElementById("halftone");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(1); // the dither grid IS the resolution
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  /* ---------- the real scene ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc9c9c9);
  scene.fog = new THREE.Fog(0xc9c9c9, 18, 60);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 200);

  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(7, 12, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -10;
  key.shadow.camera.right = 10;
  key.shadow.camera.top = 10;
  key.shadow.camera.bottom = -10;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.4);
  rim.position.set(-8, 4, -6);
  scene.add(rim);

  /* studio floor */
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(40, 48),
    new THREE.MeshStandardMaterial({ color: 0x8d8d8d, roughness: 0.95 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.7;
  floor.receiveShadow = true;
  scene.add(floor);

  /* ---------- M-6 "PICA" industrial hexacopter ---------- */
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xd6d6d6, roughness: 0.55, metalness: 0.1 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2c2c2c, roughness: 0.5, metalness: 0.3 });
  const midMat = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.6, metalness: 0.2 });

  const drone = new THREE.Group();
  const rotors = [];

  const shadowed = (mesh) => { mesh.castShadow = true; return mesh; };

  /* body: two stacked slabs */
  const bodyTop = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.34, 6), lightMat));
  bodyTop.position.y = 0.18;
  const bodyBot = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.9, 0.3, 6), darkMat));
  bodyBot.position.y = -0.14;
  drone.add(bodyTop, bodyBot);

  /* payload bay slung under the belly */
  const bay = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.62, 0.72), midMat));
  bay.position.y = -0.72;
  drone.add(bay);
  const bayDoor = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.64), darkMat));
  bayDoor.position.y = -1.06;
  drone.add(bayDoor);

  /* six arms, six rotors */
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));

    const arm = shadowed(new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.09, 0.16), darkMat));
    arm.position.copy(dir).multiplyScalar(1.55);
    arm.position.y = 0.12;
    arm.rotation.y = -a;
    drone.add(arm);

    const motor = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.22, 10), lightMat));
    motor.position.copy(dir).multiplyScalar(2.45);
    motor.position.y = 0.18;
    drone.add(motor);

    const rotor = new THREE.Group();
    rotor.position.copy(dir).multiplyScalar(2.45);
    rotor.position.y = 0.32;
    const b1 = shadowed(new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.02, 0.11), darkMat));
    const b2 = b1.clone();
    b2.rotation.y = Math.PI / 2;
    rotor.add(b1, b2);
    rotor.userData.dir = i % 2 ? 1 : -1;
    rotors.push(rotor);
    drone.add(rotor);

    /* skids on alternating arms */
    if (i % 2 === 0) {
      const leg = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.95, 0.07), midMat));
      leg.position.copy(dir).multiplyScalar(1.4);
      leg.position.y = -0.75;
      drone.add(leg);
      const foot = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.18), midMat));
      foot.position.copy(dir).multiplyScalar(1.4);
      foot.position.y = -1.25;
      foot.rotation.y = -a;
      drone.add(foot);
    }
  }
  scene.add(drone);

  /* ---------- post: low-res target + Bayer dither quad ---------- */
  const rtW = () => Math.max(2, Math.floor(window.innerWidth / PIXEL));
  const rtH = () => Math.max(2, Math.floor(window.innerHeight / PIXEL));
  const target = new THREE.WebGLRenderTarget(rtW(), rtH(), {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });

  dither = {
    tDiffuse: { value: target.texture },
    uRes: { value: new THREE.Vector2(rtW(), rtH()) },
    uBias: { value: 0 },
    uPaper: { value: PAPER },
    uInk: { value: INK },
  };

  const postScene = new THREE.Scene();
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  postScene.add(new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: dither,
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform vec2 uRes;
        uniform float uBias;
        uniform vec3 uPaper;
        uniform vec3 uInk;

        float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }

        void main() {
          vec2 px = floor(vUv * uRes);
          float threshold = bayer2(px * 0.5) * 0.25 + bayer2(px); /* 4x4 Bayer */
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          float v = step(threshold * 0.92 + 0.04 + uBias, lum);
          gl_FragColor = vec4(mix(uInk, uPaper, v), 1.0);
        }
      `,
    })
  ));

  /* ---------- catalogue views (hard cuts) ---------- */
  const VIEWS = {
    hero:   { theta: 0.55, phi: 1.12, dist: NARROW ? 14 : 11.5, tx: NARROW ? 0 : -2.0, ty: 0.1 },
    plate1: { theta: 1.05, phi: 1.05, dist: NARROW ? 11 : 8.5,  tx: NARROW ? 0 : -2.4, ty: 0.0 },
    plate2: { theta: 1.6,  phi: 0.55, dist: NARROW ? 15 : 13,   tx: NARROW ? 0 : 2.2,  ty: 0.0 },
    plate3: { theta: 2.5,  phi: 1.42, dist: NARROW ? 8 : 5.8,   tx: NARROW ? 0 : -1.7, ty: -0.7 },
  };

  view = { ...VIEWS.hero };

  function applyCamera() {
    camera.position.set(
      view.tx + view.dist * Math.sin(view.phi) * Math.sin(view.theta),
      view.ty + view.dist * Math.cos(view.phi),
      view.dist * Math.sin(view.phi) * Math.cos(view.theta)
    );
    camera.lookAt(view.tx, view.ty, 0);
  }

  /* ---------- loop ---------- */
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    drone.rotation.y += (REDUCED ? 0.04 : 0.22) * dt;
    if (!REDUCED) drone.position.y = Math.sin(clock.elapsedTime * 1.1) * 0.12;
    rotors.forEach((r) => { r.rotation.y += (REDUCED ? 2 : 26) * dt * r.userData.dir; });

    applyCamera();

    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    target.setSize(rtW(), rtH());
    dither.uRes.value.set(rtW(), rtH());
  });

  /* ---------- hard cuts on scroll ---------- */
  if (!REDUCED) {
    const cutTo = (name) => {
      gsap.to(view, { ...VIEWS[name], duration: 0.55, ease: "power3.inOut", overwrite: "auto" });
      /* exposure blink, like a plate being re-inked */
      gsap.fromTo(dither.uBias, { value: 0.5 }, { value: 0, duration: 0.4, ease: "steps(5)", overwrite: "auto" });
    };

    [["#plate1", "plate1"], ["#plate2", "plate2"], ["#plate3", "plate3"]].forEach(([sel, name]) => {
      ScrollTrigger.create({
        trigger: sel,
        start: "top 55%",
        end: "bottom 55%",
        onEnter: () => cutTo(name),
        onEnterBack: () => cutTo(name),
      });
    });
    ScrollTrigger.create({
      trigger: ".hero",
      start: "top 55%",
      end: "bottom 55%",
      onEnter: () => cutTo("hero"),
      onEnterBack: () => cutTo("hero"),
    });
  }
} catch (e) {
  webglOK = false; // paper page stands alone
}

/* ============================================================
   GSAP — print-style reveals (stepped, no easing softness)
   ============================================================ */
if (REDUCED) {
  gsap.set("[data-print]", { opacity: 1 });
} else {
  gsap.utils.toArray("[data-print]").forEach((el, i) => {
    gsap.fromTo(el,
      { opacity: 0, y: 26 },
      {
        opacity: 1, y: 0,
        duration: 0.45,
        ease: "steps(4)",
        scrollTrigger: { trigger: el, start: "top 88%" },
      }
    );
  });

  /* spec rows stamp in one by one */
  gsap.utils.toArray(".spec-table tr").forEach((tr, i) => {
    gsap.fromTo(tr,
      { opacity: 0 },
      {
        opacity: 1,
        duration: 0.3,
        ease: "steps(3)",
        delay: (i % 9) * 0.06,
        scrollTrigger: { trigger: ".spec-table", start: "top 85%" },
      }
    );
  });
}
