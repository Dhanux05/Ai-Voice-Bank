/* index.js - splash -> language -> sign-in/register -> menu, all by tap or voice. */
(function () {
  const A = App, $ = A.$;
  const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } } };

  function show(name) {
    A.$$("[data-view]").forEach((s) => { s.hidden = s.dataset.view !== name; });
    A.ui.mountTopbar({ signout: true });
    window.scrollTo(0, 0);
  }
  const anyLang = (text, key) => A.LANGS.some((l) => A.Voice.matchAny(text, A.t(key, null, l)));

  function viewSplash() { show("splash"); }

  function viewLang() {
    show("lang");
    A.Voice.speak(A.t("lang.say"));
    A.Voice.listen((text) => {
      for (const l of A.LANGS) if (anyLang(text, "cmd.lang." + l)) return choose(l);
    });
  }
  function choose(l) {
    A.Voice.stopSpeaking();
    A.setLang(l);
    ss.set("avb_langok", "1");
    A.applyI18n();
    $(".chip-voice span") && ($(".chip-voice span").textContent = A.t("voice.tap"));
    A.Voice.prefetch(A.t("auth.say"));
    viewAuth();
  }

  function viewAuth() {
    show("auth");
    ss.set("avb_step", "auth");
    A.Voice.speak(A.t("auth.say"));
    A.Voice.listen((text) => {
      if (A.Voice.is(text, "cmd.register")) location.href = "register.html";
      else if (A.Voice.is(text, "cmd.login")) location.href = "login.html";
      else if (A.Voice.is(text, "cmd.back")) viewLang();
    });
  }

  const ROUTES = { deposit: "deposit.html", withdraw: "withdraw.html", balance: "balance.html", transfer: "transfer.html", savings: "savings.html", loan: "loan.html" };
  /* A spoken "deposit", "withdraw"... lights up that tile for a moment, then opens it. */
  let picking = false;
  function pick(k) {
    if (picking) return;
    picking = true;
    A.Voice.stopSpeaking();
    const tile = $('#v-menu .tile[data-go="' + k + '"]');
    if (!tile) { location.href = ROUTES[k]; return; }
    A.$$("#v-menu .tile").forEach((x) => x.classList.remove("tile--hl"));
    tile.classList.add("tile--hl");
    tile.scrollIntoView({ block: "center", behavior: "smooth" });
    setTimeout(() => { location.href = ROUTES[k]; }, 1200);
  }
  function viewMenu() {
    show("menu");
    const acc = A.session.account() || {};
    const first = String(acc.full_name || "").split(" ")[0];
    $("#hello").textContent = A.t("menu.hello", { name: first });
    A.Voice.speak(A.t("menu.hello", { name: first }) + ". " + A.t("menu.say"));
    // First sign-in without a registered face: offer to register it now (not asked at sign-up).
    if (A.Face && A.Face.required() && !acc.face_enrolled && !ss.get("avb_face_asked")) {
      ss.set("avb_face_asked", "1");
      setTimeout(() => A.Face.ensureEnrolled({ allowLater: true }), 1500);
    }
    A.Voice.listen((text) => {
      if (A.Voice.is(text, "cmd.signout")) return A.ui.signOut();
      // check the more specific words first (a Kannada "withdraw" contains no deposit word, etc.)
      for (const k of ["savings", "withdraw", "deposit", "balance", "transfer", "loan"]) if (A.Voice.is(text, "cmd." + k)) { pick(k); return; }
    });
  }

  function init() {
    A.applyI18n();
    A.ui.revealIfPending();
    const seal = $(".splash__seal"); if (seal) seal.innerHTML = A.ui.logoMark();
    A.ui.mountTopbar({ signout: true });
    A.ui.mountMic();
    $("#begin").addEventListener("click", () => { A.Voice.unlock(); ss.set("avb_started", "1"); viewLang(); });
    A.$$("#v-lang .choice").forEach((b) => b.addEventListener("click", () => { A.Voice.unlock(); choose(b.dataset.l); }));
    $("#go-register").addEventListener("click", () => { location.href = "register.html"; });
    $("#go-login").addEventListener("click", () => { location.href = "login.html"; });
    $("#back-lang").addEventListener("click", viewLang);
    A.$$("#v-menu .tile").forEach((t) => t.addEventListener("click", () => { location.href = ROUTES[t.dataset.go]; }));

    if (A.session.active()) {
      A.api.get("/api/auth/me", { noRedirect: true }).then((a) => { A.session.setAccount(a); }).catch(() => { A.session.clear(); viewSplash(); });
      viewMenu();
    } else if (ss.get("avb_step") === "auth" && ss.get("avb_langok")) viewAuth();
    else viewSplash();
    if (!A.Voice.supported()) setTimeout(() => A.ui.toast(A.t("voice.unsupported"), "info"), 900);
  }
  document.addEventListener("DOMContentLoaded", init);
})();
