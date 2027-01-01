/* HOLO 3D — Three.js 全息数字人：口型同步 / 眨眼 / 肢体手势 */
(function () {
  const wrap = document.getElementById("holo3d");
  if (!wrap || !window.THREE || !window.GLTFLoader) return;
  const THREE = window.THREE;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  camera.position.set(0, 1.02, 3.55);
  camera.lookAt(0, 0.92, 0);

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  wrap.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0x3d8fc4, 0.55));
  const key = new THREE.DirectionalLight(0x9be9ff, 0.95);
  key.position.set(1.4, 2.6, 2.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x1a9bff, 1.5);
  rim.position.set(-1.8, 1.8, -2.0);
  scene.add(rim);
  const fill = new THREE.PointLight(0x36d6ff, 0.45, 6);
  fill.position.set(0, 0.4, 1.6);
  scene.add(fill);

  const uTime = { value: 0 };
  function holoMaterial(orig, face) {
    const edgeK = face ? 0.18 : 0.72;
    const m = new THREE.MeshStandardMaterial({
      color: face ? 0xc2eaff : 0x5bbce8,
      map: orig && orig.map ? orig.map : null,
      normalMap: orig && orig.normalMap ? orig.normalMap : null,
      roughness: 0.5,
      metalness: 0.08,
      emissive: new THREE.Color(face ? 0x032238 : 0x063a66),
      emissiveIntensity: face ? 0.06 : 0.26,
      transparent: true,
      opacity: face ? 0.98 : 0.9,
      side: THREE.DoubleSide,
    });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vHoloN;\nvarying vec3 vHoloV;")
        .replace(
          "#include <beginnormal_vertex>",
          "#include <beginnormal_vertex>\nvHoloN = normalize(normalMatrix * objectNormal);"
        )
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nvHoloV = normalize(-mvPosition.xyz);"
        );
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec3 vHoloN;\nvarying vec3 vHoloV;")
        .replace(
          "#include <dithering_fragment>",
          `#include <dithering_fragment>
           float fres = pow(1.0 - abs(dot(normalize(vHoloN), normalize(vHoloV))), 2.0);
           float scan = 0.94 + 0.06 * sin(gl_FragCoord.y * 1.35 + uTime * 3.2);
           vec3 edge = vec3(0.20, 0.86, 1.0) * fres * ${edgeK};
           gl_FragColor.rgb = gl_FragColor.rgb * scan + edge;
           gl_FragColor.a *= (0.78 + 0.22 * fres);`
        );
    };
    return m;
  }

  // Floating holo motes
  const N = 240;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 2.0;
    pos[i * 3 + 1] = Math.random() * 2.1;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 1.2;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const motes = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({ color: 0x6ce2ff, size: 0.014, transparent: true, opacity: 0.62, depthWrite: false })
  );
  scene.add(motes);

  const bones = {}, eyes = [], brows = [];
  let mouth = null, model = null, loaded = false;
  let action = "idle", emotion = "平静";
  let speaking = false, speakLevel = 0, simPhase = 0;
  let blinkT = 1.8, blinkPhase = 0; // next blink in seconds
  let actx = null, analyser = null, buf = null;

  const BASE_Q = {};
  const _e = new THREE.Euler(), _dq = new THREE.Quaternion();
  function snapBase() {
    Object.keys(bones).forEach((k) => { BASE_Q[k] = bones[k].quaternion.clone(); });
    [mouth, ...eyes, ...brows].filter(Boolean).forEach((o) => {
      o.userData.base = {
        x: o.position.x, y: o.position.y, z: o.position.z,
        sx: o.scale.x, sy: o.scale.y, sz: o.scale.z,
      };
      o.geometry.computeBoundingBox();
      const c = o.geometry.boundingBox.getCenter(new THREE.Vector3());
      o.userData.cy = c.y;
    });
  }
  function scaleAroundCenter(o, sx, sy) {
    const b = o.userData.base;
    if (!b) return;
    o.scale.x = b.sx * sx;
    o.scale.y = b.sy * sy;
    o.position.y = b.y + o.userData.cy * (1 - sy);
    o.position.x = b.x;
  }
  function rot(name, x, y, z) {
    const b = bones[name], q = BASE_Q[name];
    if (!b || !q) return;
    _e.set(x, y, z);
    _dq.setFromEuler(_e);
    b.quaternion.copy(q).multiply(_dq);
  }

  new GLTFLoader().load("assets/avatar.glb", (gltf) => {
    model = gltf.scene;
    scene.add(model);
    model.traverse((o) => {
      if (o.isBone) bones[o.name.replace(/^mixamorig:?/, "")] = o;
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      const facePart = /eye|mouth|brow/.test(n);
      if (o.material) o.material = holoMaterial(Array.isArray(o.material) ? o.material[0] : o.material, facePart);
      if (n.includes("eye")) eyes.push(o);
      else if (n.includes("mouth")) mouth = o;
      else if (n.includes("brow")) brows.push(o);
    });
    // Convert T-pose to relaxed A-pose (arm local X is the down-rotation axis)
    if (bones.LeftArm) bones.LeftArm.rotation.x = 1.30;
    if (bones.RightArm) bones.RightArm.rotation.x = 1.30;
    if (bones.LeftForeArm) bones.LeftForeArm.rotation.x = 0.16;
    if (bones.RightForeArm) bones.RightForeArm.rotation.x = 0.16;
    snapBase();
    loaded = true;
    wrap.parentElement.classList.add("ready");
  }, undefined, (err) => {
    wrap.parentElement.classList.add("failed");
    console.warn("HOLO 3D load failed", err);
  });

  function resize() {
    const w = wrap.clientWidth || 360, h = wrap.clientHeight || 600;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  addEventListener("resize", resize);
  resize();

  function levelFromAudio() {
    if (!analyser || !speaking) return 0;
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / buf.length) * 6.5);
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    uTime.value = t;
    motes.rotation.y = t * 0.06;

    if (loaded) {
      const audioLvl = levelFromAudio();
      if (speaking) {
        simPhase += dt * 11;
        const sim = (0.32 + 0.28 * Math.sin(simPhase) * Math.sin(simPhase * 0.43)) * (audioLvl > 0.02 ? 0.2 : 1);
        speakLevel += (Math.max(audioLvl, sim) - speakLevel) * Math.min(1, dt * 18);
      } else {
        speakLevel += (0 - speakLevel) * Math.min(1, dt * 12);
      }

      // Blink every 2.2-5.5s, 130ms close / 110ms open
      blinkT -= dt;
      if (blinkT <= 0 && blinkPhase === 0) blinkPhase = 0.001;
      let blink = 0;
      if (blinkPhase > 0) {
        blinkPhase += dt;
        if (blinkPhase < 0.075) blink = blinkPhase / 0.075;
        else if (blinkPhase < 0.185) blink = 1 - (blinkPhase - 0.075) / 0.11;
        else { blinkPhase = 0; blinkT = 2.2 + Math.random() * 3.3; }
      }
      eyes.forEach((o) => scaleAroundCenter(o, 1, 1 - 0.92 * blink));

      // Mouth lip-sync: closed line at rest, opens with voice amplitude
      const mood = emotion === "高兴" || action === "smile" ? 0.12 : 0;
      if (mouth) scaleAroundCenter(mouth, 1 - 0.06 * speakLevel, 0.22 + 2.1 * speakLevel + mood);

      // Idle breathing + head + speaking gestures
      const breath = Math.sin(t * 1.45);
      rot("Spine1", breath * 0.018, 0, 0);
      rot("Spine2", breath * 0.022 + speakLevel * 0.03, 0, 0);
      rot("Neck", Math.sin(t * 0.55) * 0.03, Math.sin(t * 0.38) * 0.05, 0);
      rot("Head", -speakLevel * 0.05 + Math.sin(t * 3.2) * speakLevel * 0.04,
        Math.sin(t * 0.42) * 0.07 + Math.sin(t * 1.9) * speakLevel * 0.05,
        Math.sin(t * 0.3) * 0.025);

      // Gestures: arm local X swings up/down, local Z opens outward
      const g = speakLevel;
      rot("RightShoulder", 0, 0, 0.04 * g);
      rot("RightArm", -0.42 * g - Math.sin(t * 2.6) * 0.14 * g, 0, -0.18 * g);
      rot("RightForeArm", -0.45 * g - Math.sin(t * 4.1) * 0.18 * g, 0, 0);
      rot("RightHand", 0, Math.sin(t * 3.3) * 0.2 * g, 0);
      rot("LeftShoulder", 0, 0, -0.02 * g);
      rot("LeftArm", -0.16 * g - Math.sin(t * 1.7) * 0.05 * g, 0, 0.1 * g);
      rot("LeftForeArm", -0.16 * g, 0, 0);

      // Named actions override arms
      if (action === "wave") {
        rot("RightArm", -1.85 + Math.sin(t * 8) * 0.14, 0, -0.35);
        rot("RightForeArm", -0.55 + Math.sin(t * 8) * 0.3, 0, 0);
      } else if (action === "shake") {
        rot("RightArm", -0.85, 0, -0.3);
        rot("RightForeArm", -0.55, 0, 0);
        rot("RightHand", 0, Math.sin(t * 9) * 0.28, 0);
      } else if (action === "serious") {
        rot("Head", 0.06, 0, 0);
        rot("LeftArm", 0, 0, 0.08);
        rot("RightArm", 0, 0, -0.08);
      } else if (action === "surprise") {
        rot("Head", -0.08, 0, 0);
        rot("RightArm", -0.95, 0, -0.35);
        rot("LeftArm", -0.95, 0, 0.35);
      } else if (action === "turn") {
        model.rotation.y = Math.sin(t * 1.6) * 0.45;
      } else {
        model.rotation.y += (0 - model.rotation.y) * Math.min(1, dt * 3);
      }
      brows.forEach((o) => scaleAroundCenter(o, 1, 1 + (emotion === "惊讶" ? 0.55 : 0)));
      model.position.y = Math.sin(t * 1.3) * 0.008;
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  window.HOLO3D = {
    ready: () => loaded,
    setAction(a) { action = a; },
    setEmotion(e) { emotion = e; },
    setSpeaking(v) { speaking = !!v; if (!speaking) speakLevel = 0; },
    bindAudio(el) {
      try {
        if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
        if (actx.state === "suspended") actx.resume();
        const src = actx.createMediaElementSource(el);
        analyser = actx.createAnalyser();
        analyser.fftSize = 512;
        buf = new Uint8Array(analyser.fftSize);
        src.connect(analyser);
        analyser.connect(actx.destination);
      } catch (e) { analyser = null; }
    },
  };
})();
