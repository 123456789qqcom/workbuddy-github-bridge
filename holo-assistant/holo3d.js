/* HOLO 3D — Three.js 全息数字人：VRM 动漫形象 / 口型同步 / 眨眼 / 肢体手势 */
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

  scene.add(new THREE.AmbientLight(0x6aa8cf, 0.82));
  const key = new THREE.DirectionalLight(0xe4f7ff, 1.35);
  key.position.set(1.4, 2.6, 2.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x1a9bff, 1.55);
  rim.position.set(-1.8, 1.8, -2.0);
  scene.add(rim);
  const fill = new THREE.PointLight(0x36d6ff, 0.5, 6);
  fill.position.set(0, 0.4, 1.6);
  scene.add(fill);

  const uTime = { value: 0 };
  function holoMaterial(orig, face) {
    const edgeK = face ? 0.12 : 0.62;
    const scanK = face ? 0.012 : 0.042;
    const m = new THREE.MeshStandardMaterial({
      color: face ? 0xffffff : 0x8cd8f5,
      map: orig && orig.map ? orig.map : null,
      normalMap: orig && orig.normalMap ? orig.normalMap : null,
      roughness: 0.48,
      metalness: 0.06,
      emissive: new THREE.Color(face ? 0x123e56 : 0x0b456f),
      emissiveIntensity: face ? 0.14 : 0.24,
      transparent: true,
      opacity: face ? 0.99 : 0.94,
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
           float scan = 1.0 - ${scanK} * (0.5 + 0.5 * sin(gl_FragCoord.y * 1.35 + uTime * 3.2));
           vec3 edge = vec3(0.20, 0.86, 1.0) * fres * ${edgeK};
           gl_FragColor.rgb = gl_FragColor.rgb * scan + edge;
           gl_FragColor.a *= (0.80 + 0.20 * fres);`
        );
    };
    return m;
  }

  const N = 260;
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
  let mouth = null, model = null, vrm = null, loaded = false;
  let useVRM = false;
  let action = "idle", emotion = "平静";
  let speaking = false, speakLevel = 0, simPhase = 0, vowelPhase = 0;
  let blinkT = 1.8, blinkPhase = 0;
  let actx = null, analyser = null, buf = null;

  const BASE_Q = {};
  const _e = new THREE.Euler(), _dq = new THREE.Quaternion();
  function snapBase() {
    Object.keys(bones).forEach((k) => { BASE_Q[k] = bones[k].quaternion.clone(); });
    if (!useVRM) {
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

  const BONE_MAP = {
    Spine1: "spine", Spine2: "chest", Neck: "neck", Head: "head",
    LeftShoulder: "leftShoulder", RightShoulder: "rightShoulder",
    LeftArm: "leftUpperArm", RightArm: "rightUpperArm",
    LeftForeArm: "leftLowerArm", RightForeArm: "rightLowerArm",
    LeftHand: "leftHand", RightHand: "rightHand",
  };
  function expr(name, v) {
    if (!vrm || !vrm.expressionManager) return;
    try { vrm.expressionManager.setValue(name, v); } catch (_) {}
  }

  function setupVRM(gltf) {
    vrm = gltf.userData.vrm;
    if (!vrm) throw new Error("VRM extension missing");
    model = vrm.scene;
    scene.add(model);
    if (window.VRMUtils) {
      VRMUtils.removeUnnecessaryVertices(model);
      VRMUtils.combineSkeletons(model);
      VRMUtils.rotateVRM0(vrm);
    }
    model.updateMatrixWorld(true);

    model.traverse((o) => {
      if (!o.isMesh) return;
      const n = (o.name || "").toLowerCase();
      const mname = o.material && !Array.isArray(o.material) && o.material.name
        ? o.material.name.toLowerCase() : "";
      const face = /face|head|eye|mouth|brow|hair|skin/.test(n + " " + mname);
      if (o.material) o.material = holoMaterial(Array.isArray(o.material) ? o.material[0] : o.material, face);
    });

    // Drive raw bones directly so VRM node constraints (aim/roll/twist) cannot override gestures
    vrm.humanoid.autoUpdateHumanBones = false;
    if (vrm.nodeConstraintManager) vrm.nodeConstraintManager.constraints.clear();
    Object.keys(BONE_MAP).forEach((alias) => {
      const b = vrm.humanoid.getRawBoneNode(BONE_MAP[alias]);
      if (b) bones[alias] = b;
    });
    // Relax T-pose into a natural downward A-pose (world Z axis)
    const Z = new THREE.Vector3(0, 0, 1);
    if (bones.LeftArm) bones.LeftArm.rotateOnWorldAxis(Z, -1.38);
    if (bones.RightArm) bones.RightArm.rotateOnWorldAxis(Z, 1.38);
    if (bones.LeftForeArm) bones.LeftForeArm.rotateOnWorldAxis(Z, -0.08);
    if (bones.RightForeArm) bones.RightForeArm.rotateOnWorldAxis(Z, 0.08);
    // Aim bones drive the oversized sleeve panels on this VRM; rotate them to match
    model.traverse((o) => {
      if (!o.isBone) return;
      if (/J_Aim_L_(Shoulder|TopsUpperArm)/.test(o.name)) o.rotateOnWorldAxis(Z, -1.38);
      if (/J_Aim_R_(Shoulder|TopsUpperArm)/.test(o.name)) o.rotateOnWorldAxis(Z, 1.38);
    });
    model.updateMatrixWorld(true);
    if (vrm.springBoneManager) vrm.springBoneManager.reset();
    vrm.update(0);
    snapBase();
    useVRM = true;
    loaded = true;
    wrap.parentElement.classList.add("ready");
  }

  function setupGLB(gltf) {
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
    if (bones.LeftArm) bones.LeftArm.rotation.x = 1.30;
    if (bones.RightArm) bones.RightArm.rotation.x = 1.30;
    if (bones.LeftForeArm) bones.LeftForeArm.rotation.x = 0.16;
    if (bones.RightForeArm) bones.RightForeArm.rotation.x = 0.16;
    snapBase();
    loaded = true;
    wrap.parentElement.classList.add("ready");
  }

  function loadModel() {
    const loader = new GLTFLoader();
    if (window.VRMLoaderPlugin) loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.load("assets/avatar.vrm", setupVRM, undefined, (err) => {
      console.warn("VRM load failed, falling back to GLB", err);
      loader.load("assets/avatar.glb", setupGLB, undefined, (e2) => {
        wrap.parentElement.classList.add("failed");
        console.warn("HOLO 3D load failed", e2);
      });
    });
  }
  loadModel();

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
        vowelPhase += dt * 5.2;
        const sim = (0.32 + 0.28 * Math.sin(simPhase) * Math.sin(simPhase * 0.43)) * (audioLvl > 0.02 ? 0.2 : 1);
        speakLevel += (Math.max(audioLvl, sim) - speakLevel) * Math.min(1, dt * 18);
      } else {
        speakLevel += (0 - speakLevel) * Math.min(1, dt * 12);
      }

      // Natural blink every 2.2-5.5s
      blinkT -= dt;
      if (blinkT <= 0 && blinkPhase === 0) blinkPhase = 0.001;
      let blink = 0;
      if (blinkPhase > 0) {
        blinkPhase += dt;
        if (blinkPhase < 0.075) blink = blinkPhase / 0.075;
        else if (blinkPhase < 0.185) blink = 1 - (blinkPhase - 0.075) / 0.11;
        else { blinkPhase = 0; blinkT = 2.2 + Math.random() * 3.3; }
      }

      if (useVRM) {
        expr("blink", blink);
        expr("blinkLeft", blink);
        expr("blinkRight", blink);
        const mood = emotion === "高兴" || action === "smile" ? 0.28 : 0;
        expr("happy", mood);
        expr("surprised", emotion === "惊讶" ? 0.65 : 0);
        expr("angry", emotion === "愤怒" ? 0.5 : 0);
        expr("relaxed", emotion === "平静" ? 0.15 : 0);
        const aa = Math.min(1, speakLevel * 1.35);
        const v = Math.sin(vowelPhase);
        expr("aa", aa * (0.55 + 0.45 * Math.max(0, v)));
        expr("ih", aa * 0.42 * Math.max(0, -v));
        expr("ou", aa * 0.35 * Math.max(0, Math.sin(vowelPhase * 0.7 + 1.2)));
      } else {
        eyes.forEach((o) => scaleAroundCenter(o, 1, 1 - 0.92 * blink));
        const mood = emotion === "高兴" || action === "smile" ? 0.12 : 0;
        if (mouth) scaleAroundCenter(mouth, 1 - 0.06 * speakLevel, 0.22 + 2.1 * speakLevel + mood);
        brows.forEach((o) => scaleAroundCenter(o, 1, 1 + (emotion === "惊讶" ? 0.55 : 0)));
      }

      // Idle breathing + head + speaking gestures
      const breath = Math.sin(t * 1.45);
      rot("Spine1", breath * 0.018, 0, 0);
      rot("Spine2", breath * 0.022 + speakLevel * 0.03, 0, 0);
      rot("Neck", Math.sin(t * 0.55) * 0.03, Math.sin(t * 0.38) * 0.05, 0);
      rot("Head", -speakLevel * 0.05 + Math.sin(t * 3.2) * speakLevel * 0.04,
        Math.sin(t * 0.42) * 0.07 + Math.sin(t * 1.9) * speakLevel * 0.05,
        Math.sin(t * 0.3) * 0.025);

      // Gestures
      const g = speakLevel;
      const armZ = useVRM ? 0.18 : -0.18;
      rot("RightShoulder", 0, 0, useVRM ? -0.05 * g : 0.05 * g);
      rot("RightArm", -0.85 * g - Math.sin(t * 2.6) * 0.22 * g, 0, armZ * 1.6 * g);
      rot("RightForeArm", -0.65 * g - Math.sin(t * 4.1) * 0.25 * g, 0, 0);
      rot("RightHand", 0, Math.sin(t * 3.3) * 0.25 * g, 0);
      rot("LeftShoulder", 0, 0, useVRM ? 0.03 * g : -0.03 * g);
      rot("LeftArm", -0.35 * g - Math.sin(t * 1.7) * 0.08 * g, 0, -armZ * 0.9 * g);
      rot("LeftForeArm", -0.30 * g, 0, 0);

      if (action === "wave") {
        rot("RightArm", -1.85 + Math.sin(t * 8) * 0.14, 0, armZ * 1.8);
        rot("RightForeArm", -0.55 + Math.sin(t * 8) * 0.3, 0, 0);
      } else if (action === "shake") {
        rot("RightArm", -0.85, 0, armZ * 1.5);
        rot("RightForeArm", -0.55, 0, 0);
        rot("RightHand", 0, Math.sin(t * 9) * 0.28, 0);
      } else if (action === "serious") {
        rot("Head", 0.06, 0, 0);
        rot("LeftArm", 0, 0, armZ * -0.45);
        rot("RightArm", 0, 0, armZ * 0.45);
      } else if (action === "surprise") {
        rot("Head", -0.08, 0, 0);
        rot("RightArm", -0.95, 0, armZ * 1.8);
        rot("LeftArm", -0.95, 0, -armZ * 1.8);
      } else if (action === "turn") {
        model.rotation.y = Math.sin(t * 1.6) * 0.45;
      } else {
        model.rotation.y += (0 - model.rotation.y) * Math.min(1, dt * 3);
      }
      model.position.y = Math.sin(t * 1.3) * 0.008;
      if (vrm) vrm.update(dt);
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  window.HOLO3D = {
    ready: () => loaded,
    isVRM: () => useVRM,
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
