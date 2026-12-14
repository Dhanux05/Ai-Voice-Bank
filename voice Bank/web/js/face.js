/* face.js - face registration and the live face check.
   Credit and debit need the PIN plus a matching face. The camera picture never leaves the browser:
   face-api turns it into 128 numbers and only those numbers are sent to the server. */
(function () {
  const App = (window.App = window.App || {});
  const E = App.esc;
  const VENDOR = "vendor/face-api/";
  const fail = (code) => new App.api.ApiError(code, 0, {});

  /* ---------- library + models (loaded only when a face is needed) ---------- */
  let libPromise = null;
  function loadLib() {
    if (!libPromise) {
      libPromise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = VENDOR + "face-api.js";
        s.onload = async () => {
          try {
            const f = window.faceapi;
            await Promise.all([
              f.nets.tinyFaceDetector.loadFromUri(VENDOR + "models"),
              f.nets.faceLandmark68TinyNet.loadFromUri(VENDOR + "models"),
              f.nets.faceRecognitionNet.loadFromUri(VENDOR + "models"),
            ]);
            resolve(f);
          } catch (e) { reject(e); }
        };
        s.onerror = () => reject(new Error("face-api.js not found"));
        document.head.appendChild(s);
      }).catch(() => { libPromise = null; throw fail("FACE_LIB"); });
    }
    return libPromise;
  }

  /* ---------- camera ---------- */
  async function startCamera(video) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw fail("CAMERA_UNAVAILABLE");   // plain http, or no camera API
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 480 } }, audio: false });
    } catch (e) {
      throw fail(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "CAMERA_DENIED" : "CAMERA_UNAVAILABLE");
    }
    video.srcObject = stream;
    video.muted = true;
    try { await video.play(); } catch (e) { /* autoplay is allowed for a muted camera stream */ }
    if (video.readyState < 2) await new Promise((res) => { video.addEventListener("loadeddata", res, { once: true }); setTimeout(res, 3000); });
    return stream;
  }

  /** Markup for the round camera preview. Put it inside a sheet, then call attach(sheet.el). */
  function blockHtml() {
    return '<div class="facebox" hidden><div class="facebox__frame"><video playsinline muted></video></div><p class="facebox__status" role="status" aria-live="polite"></p></div>';
  }

  /** Controller for the preview inside `root`: start() opens the camera, capture() returns 128 numbers, stop() closes it. */
  function attach(root) {
    const box = root.querySelector(".facebox"), video = box.querySelector("video"), status = box.querySelector(".facebox__status");
    let stream = null, starting = null;
    const say = (key, kind) => { status.textContent = key ? App.t(key) : ""; status.dataset.kind = kind || ""; };

    function stop() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      video.srcObject = null;
    }
    function start() {
      if (stream) return Promise.resolve();
      if (!starting) {
        starting = (async () => {
          box.hidden = false;
          say("face.loading", "busy");
          const lib = loadLib();                     // models load while the camera opens
          try { stream = await startCamera(video); await lib; say("face.look"); }
          catch (e) { stop(); box.hidden = true; throw e; }
        })().finally(() => { starting = null; });
      }
      return starting;
    }
    async function capture() {
      await start();
      const f = await loadLib();
      const opts = new f.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
      say("face.scanning", "busy");
      for (let i = 0; i < 12; i++) {                 // about 3 seconds of tries
        const r = await f.detectSingleFace(video, opts).withFaceLandmarks(true).withFaceDescriptor();
        if (r && r.detection.score >= 0.7) {
          say("face.captured", "ok");
          return Array.from(r.descriptor, (x) => Math.round(x * 1e6) / 1e6);
        }
        await new Promise((res) => setTimeout(res, 250));
      }
      say("face.look");
      throw fail("FACE_NOT_FOUND");
    }
    return { start, capture, stop };
  }

  /* ---------- who has a face registered ---------- */
  const enrolled = () => { const a = App.session.account(); return !!(a && a.face_enrolled); };
  const required = () => { const a = App.session.account(); return !(a && a.face_required === false); };   // server switch FACE_REQUIRED
  function markEnrolled() { const a = App.session.account() || {}; a.face_enrolled = true; App.session.setAccount(a); }

  /** Make sure the signed-in user has a registered face. Resolves true when they do, false if they leave it for later. */
  function ensureEnrolled(opts) {
    opts = opts || {};
    if (!required() || enrolled()) return Promise.resolve(true);
    return new Promise((resolve) => {
      let registered = false, ctl = null;
      const sheet = App.ui.sheet(
        '<h2 class="sheet__title">' + E(App.t("face.enroll.title")) + "</h2>" +
        '<p class="sheet__sub">' + E(App.t("face.enroll.sub")) + "</p>" +
        blockHtml() +
        '<span class="field__error" id="fe-err" role="alert"></span>' +
        '<div class="actions actions--row"><button class="btn btn--ghost" id="fe-later" type="button">' + E(App.t(opts.allowLater ? "face.enroll.later" : "cancel")) + '</button>' +
        '<button class="btn btn--primary" id="fe-go" type="button">' + E(App.t("face.enroll.now")) + "</button></div>",
        { escape: true, onClose: () => { if (ctl) ctl.stop(); App.Voice.stopSpeaking(); resolve(registered); } }
      );
      const el = sheet.el, go = el.querySelector("#fe-go"), er = el.querySelector("#fe-err");
      ctl = attach(el);
      el.querySelector("#fe-later").addEventListener("click", () => sheet.close());
      go.addEventListener("click", () => App.ui.busy(go, async () => {
        er.textContent = "";
        try {
          const vec = await ctl.capture();
          await App.api.post("/api/face/enroll", { face: vec });
          markEnrolled(); registered = true;
          sheet.close();
          App.ui.toast(App.t("face.enroll.ok"), "ok");
          App.Voice.speak(App.t("face.say.enroll.ok"));
        } catch (e) {
          if (e.code === "FACE_ALREADY_ENROLLED") { markEnrolled(); registered = true; sheet.close(); return; }
          er.textContent = App.ui.errMsg(e);
          go.textContent = App.t("face.enroll.retry");
          App.Voice.speak(App.ui.errMsg(e));
        }
      }));
      App.Voice.speak(App.t("face.say.enroll"));
    });
  }

  App.Face = { required, enrolled, ensureEnrolled, blockHtml, attach, loadLib };
})();
