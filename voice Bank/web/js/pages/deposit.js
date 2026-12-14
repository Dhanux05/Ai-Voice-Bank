(function () {
  const A = App, $ = A.$;
  function amountVal() { const v = parseFloat($("#f-amount").value); return isFinite(v) ? v : NaN; }
  async function submit(ev) {
    ev.preventDefault();
    const amt = amountVal();
    $("#e-amount").textContent = "";
    if (!(amt > 0) || !/^\d+(\.\d{1,2})?$/.test($("#f-amount").value.trim())) { $("#e-amount").textContent = A.t("err.INVALID_AMOUNT"); return; }
    if (A.Face && !(await A.Face.ensureEnrolled())) return;                 // a face must be registered first
    const r = await A.ui.pinSheet({ title: "tx.enterpin", pageHandler: onVoice, face: true, run: (pin, face) => A.api.post("/api/deposit", { amount: amt, face }, { pin }) });
    if (r) { $("#f-amount").value = ""; pending(r); }
  }
  /** A deposit is only a request: it is credited after an admin approves it. */
  function pending(r) {
    const E = A.esc;
    const sheet = A.ui.sheet(
      '<div class="seal seal--wait">' + A.icon("clock") + '</div><h2 class="sheet__title">' + E(A.t("dep.pending.title")) + "</h2>" +
      '<div class="sheet__big num">' + E(A.ui.money(r.amount)) + "</div>" +
      '<p class="muted">' + E(A.t("dep.pending.sub")) + "</p>" +
      '<dl class="kv"><dt>' + E(A.t("tx.status")) + '</dt><dd><span class="badge badge--warn">' + E(A.t("dep.st.Pending")) + "</span></dd>" +
      "<dt>" + E(A.t("tx.ref")) + '</dt><dd class="num small">' + E(r.request_id) + "</dd></dl>" +
      '<div class="actions"><button class="btn btn--ghost" id="dp-dl" type="button">' + A.icon("download") + E(A.t("download")) + '</button><button class="btn btn--primary" id="dp-done" type="button">' + E(A.t("done")) + "</button></div>",
      { escape: true, onClose: () => { A.Voice.stopSpeaking(); A.Voice.listen(onVoice, false); } });
    sheet.el.querySelector("#dp-done").addEventListener("click", () => sheet.close());
    sheet.el.querySelector("#dp-dl").addEventListener("click", () => A.ui.downloadReceipt(r));
    A.Voice.speak(A.t("dep.pending.say", { amount: A.Words.money(r.amount) }));
  }
  function onVoice(t) {
    if (A.Voice.is(t, "cmd.back")) { location.href = "index.html"; return; }
    const n = A.Words.spokenAmount(t, A.getLang());
    if (n) { $("#f-amount").value = String(n); }
    else if (A.Voice.is(t, "yes")) $("#form").requestSubmit();
  }
  document.addEventListener("DOMContentLoaded", () => {
    if (!A.ui.boot({ auth: true, title: "dep.title" })) return;
    $("#form").addEventListener("submit", submit);
    A.Voice.listen(onVoice);
    A.Voice.speak(A.t("dep.say"));
  });
})();
