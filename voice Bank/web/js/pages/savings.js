/* savings.js - one locked savings goal. Money put in here cannot be spent; it can be taken out once the goal is full. */
(function () {
  const A = App, $ = A.$;
  let PIN = null, GOAL = null;

  const amountOk = (raw) => /^\d+(\.\d{1,2})?$/.test(raw) && parseFloat(raw) > 0;

  function render(goal) {
    GOAL = goal;
    $("#new-form").hidden = !!goal;
    $("#goal").hidden = !goal;
    if (!goal) return;
    const pct = Math.min(100, goal.target > 0 ? Math.floor((goal.saved / goal.target) * 100) : 0);
    $("#g-name").textContent = goal.name;
    $("#g-saved").textContent = A.ui.money(goal.saved);
    $("#g-of").textContent = A.t("sv.of", { target: A.ui.money(goal.target) });
    $("#g-fill").style.width = pct + "%";
    $("#g-bar").setAttribute("aria-valuenow", String(pct));
    const badge = $("#g-badge");
    badge.textContent = A.t(goal.full ? "sv.st.full" : "sv.st.locked");
    badge.className = "badge " + (goal.full ? "badge--ok" : "badge--warn");
    $("#g-note").textContent = goal.full ? A.t("sv.full") : A.t("sv.left", { amount: A.ui.money(goal.remaining) }) + " " + A.t("sv.locked");
    $("#add-form").hidden = goal.full;
    $("#take").hidden = !goal.full;
    $("#remove").hidden = goal.saved > 0;
  }

  async function load() {
    const d = await A.api.get("/api/savings", { pin: PIN });
    render(d.goal);
    return d.goal;
  }

  function onVoice(t) {
    if (A.Voice.is(t, "cmd.back")) { location.href = "index.html"; return; }
    const n = A.Words.spokenAmount(t, A.getLang());
    if (n && GOAL && !GOAL.full) { $("#f-amount").value = String(n); $("#add-form").requestSubmit(); }
  }

  async function createGoal(ev) {
    ev.preventDefault();
    const name = $("#f-name").value.trim() || A.t("sv.name.default"), raw = $("#f-target").value.trim();
    $("#e-target").textContent = ""; $("#e-name").textContent = "";
    if (!amountOk(raw)) { $("#e-target").textContent = A.t("err.INVALID_AMOUNT"); return; }
    await A.ui.busy($("#create"), async () => {
      try {
        const r = await A.api.post("/api/savings/goal", { name, target: parseFloat(raw) }, { pin: PIN });
        render(r.goal);
        A.ui.toast(A.t("sv.created"), "ok");
        A.Voice.speak(A.t("sv.say.goal", { saved: A.Words.money(0), target: A.Words.money(r.goal.target) }));
      } catch (e) { $("#e-target").textContent = A.ui.errMsg(e); A.Voice.speak(A.ui.errMsg(e)); }
    });
  }

  async function addMoney(ev) {
    ev.preventDefault();
    const raw = $("#f-amount").value.trim();
    $("#e-amount").textContent = "";
    if (!amountOk(raw)) { $("#e-amount").textContent = A.t("err.INVALID_AMOUNT"); return; }
    await A.ui.busy($("#add"), async () => {
      try {
        await A.TxFlow.run({ kind: "savings_add", payload: { amount: parseFloat(raw) }, pageHandler: onVoice, successKey: "sv.add.ok",
          onDone: (r) => { if (r) { $("#f-amount").value = ""; load().catch(() => {}); } } });
      } catch (e) { $("#e-amount").textContent = A.ui.errMsg(e); A.Voice.speak(A.ui.errMsg(e)); }
    });
  }

  async function takeOut() {
    await A.ui.busy($("#take"), async () => {
      try {
        await A.TxFlow.run({ kind: "savings_withdraw", payload: {}, pageHandler: onVoice, successKey: "sv.take.ok",
          onDone: (r) => { if (r) load().catch(() => {}); } });
      } catch (e) { A.ui.toast(A.ui.errMsg(e), "error"); }
    });
  }

  async function removeGoal() {
    await A.ui.busy($("#remove"), async () => {
      try { await A.api.del("/api/savings/goal", { pin: PIN }); render(null); A.ui.toast(A.t("sv.removed"), "ok"); }
      catch (e) { A.ui.toast(A.ui.errMsg(e), "error"); }
    });
  }

  async function init() {
    if (!A.ui.boot({ auth: true, title: "sv.title" })) return;
    // the PIN is asked every time this page opens; nothing is shown before it is correct
    const got = await A.ui.pinSheet({ title: "pin.view.sv", run: async (pin) => ({ pin, goal: (await A.api.get("/api/savings", { pin })).goal }) });
    if (!got) { location.href = "index.html"; return; }
    PIN = got.pin;
    $("#new-form").addEventListener("submit", createGoal);
    $("#add-form").addEventListener("submit", addMoney);
    $("#take").addEventListener("click", takeOut);
    $("#remove").addEventListener("click", removeGoal);
    render(got.goal);
    A.Voice.listen(onVoice);
    A.Voice.speak(got.goal ? A.t(got.goal.full ? "sv.say.full" : "sv.say.goal", { saved: A.Words.money(got.goal.saved), target: A.Words.money(got.goal.target) }) : A.t("sv.say.none"));
  }
  document.addEventListener("DOMContentLoaded", init);
})();
