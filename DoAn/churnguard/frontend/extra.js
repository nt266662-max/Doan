// ===== Tiện ích =====
const clean = e => { const c = e.cloneNode(true); c.querySelectorAll(".material-symbols-outlined").forEach(x => x.remove()); return c.textContent.trim().replace(/\s+/g, " "); };
const btn = re => [...document.querySelectorAll("button,a")].filter(e => re.test(clean(e)));
const wire = (els, fn) => els.filter(Boolean).forEach(el => { el.dataset.h = 1; el.addEventListener("click", async e => { e.preventDefault(); try { await fn(e, el); } catch (x) { toast(x.message); } }); });
const tnodes = () => { const w = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT), a = []; while (w.nextNode()) a.push(w.currentNode); return a; };
const findAll = s => tnodes().filter(n => n.nodeValue.trim() === s);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function swap(map) {  // thay một lượt, tránh thay chồng nhau
  const ks = Object.keys(map).sort((a, b) => b.length - a.length), re = new RegExp("(?<![\\d.,])(" + ks.map(esc).join("|") + ")(?!\\d)", "g");
  tnodes().forEach(n => { if (re.test(n.nodeValue)) { re.lastIndex = 0; n.nodeValue = n.nodeValue.replace(re, m => map[m]); } re.lastIndex = 0; });
}
const pct = x => ((x || 0) * 100).toFixed(1) + "%";
const LC = { "Rất cao": "text-red-700", "Nguy cơ cao": "text-orange-700", "Trung bình": "text-amber-700", "An toàn": "text-emerald-700" };

// ===== Tổng quan =====
if ($("btn-scan")) (async () => {
  const d = await J("/api/dashboard"), m = await J("/api/metrics"), C = d.counts, T = d.total || 1, c = d.contract, p = d.payment, t = d.tenure;
  swap({ "14,496": fmt(d.total), "4.82%": pct(d.avg), "142": fmt(C["Rất cao"]), "₫286,5M": "₫" + (d.mrr / 1e6).toFixed(1).replace(".", ",") + "M", "84.6%": pct(1 - d.avg), "0.946": m.roc_auc.toFixed(3),
    "89 KH": C["Rất cao"] + " KH", "53 KH": C["Nguy cơ cao"] + " KH", "284 KH": C["Trung bình"] + " KH", "14,070 KH": fmt(C["An toàn"]) + " KH",
    "0.6%": pct(C["Rất cao"] / T), "0.4%": pct(C["Nguy cơ cao"] / T), "2.0%": pct(C["Trung bình"] / T), "97.0%": pct(C["An toàn"] / T),
    "42.7%": pct(c["Month-to-month"]), "11.2%": pct(c["One year"]), "2.8%": pct(c["Two year"]),
    "33.5%": pct(p["Electronic check"]), "15.2%": pct(p["Bank transfer (automatic)"]), "8.9%": pct(p["Credit card (automatic)"]),
    "53.0%": pct(t[0]), "28.4%": pct(t[1]), "18.6%": pct(t[2]) });
  const tb = [...document.querySelectorAll("tbody")].find(x => /VinaLogistics/.test(x.textContent));
  if (tb) tb.innerHTML = d.top.map(x => `<tr class="border-b border-outline-variant/30"><td class="p-3 font-mono text-secondary">${x.customerID}</td><td class="p-3">${x.Contract}</td><td class="p-3">${x.InternetService}</td><td class="p-3 font-mono">₫${fmt(x.MonthlyCharges)}</td><td class="p-3 font-mono ${LC[x.level]}">${(x.prob * 100).toFixed(1)}%</td><td class="p-3 text-xs">${x.PaymentMethod}</td></tr>`).join("");
  wire([$("btn-scan")], async () => { toast("Đang chấm điểm lại toàn bộ khách hàng..."); const r = await J("/api/rescore", "POST"); toast(`Đã quét ${fmt(r.n)} khách hàng.`); setTimeout(() => location.reload(), 1200); });
  wire(btn(/^Xuất Báo Cáo/), () => download("/api/export", "bao_cao_churn.csv"));
  wire(btn(/^(30 ngày qua|Quý này|Năm nay|Tùy chỉnh)$/), (e, el) => toast("Dữ liệu Telco không có mốc thời gian nên số liệu luôn tính trên toàn bộ khách hàng."));
  wire(btn(/Gán Kịch Bản/), async () => { const r = await J("/api/campaign", "POST", { level: "Rất cao", limit: 142, note: "Playbook Tier 1" }); toast(`Đã tạo ${r.n} phiếu chăm sóc cho nhóm rủi ro rất cao.`); });
})().catch(e => toast(e.message));

// ===== Model ML =====
if ($("btn-retrain")) (async () => {
  const m = await J("/api/metrics"), N = {};
  [["tp", "1,248"], ["fn", "148"], ["fp", "210"], ["tn", "12,890"]].forEach(([k, s]) => { N[k] = findAll(s)[0]; if (N[k]) N[k].nodeValue = fmt(m[k]); });
  swap({ "0.946": m.roc_auc.toFixed(3), "91.8": (m.accuracy * 100).toFixed(1), "89.4": (m.recall * 100).toFixed(1), "87.2": (m.precision * 100).toFixed(1), "0.905": m.f1.toFixed(3), "0.182": m.log_loss.toFixed(3), "14,496": fmt(m.n_test), "14,496 hợp đồng": fmt(m.n_test) + " hợp đồng" });
  async function registry() {
    const v = await J("/api/models"), tb = [...document.querySelectorAll("tbody")].find(x => /churn-stk|model-v/.test(x.textContent)); if (!tb) return;
    tb.innerHTML = v.map(x => `<tr class="border-t border-outline-variant/40"><td class="p-3 font-mono">model-v${x.id}</td><td class="p-3">HistGradientBoosting</td><td class="p-3 font-mono">${fmt(x.metrics.n_train)}</td><td class="p-3 text-xs">${x.created} (${x.metrics.train_seconds}s)</td><td class="p-3 font-mono">${x.metrics.roc_auc.toFixed(3)}</td><td class="p-3 font-mono">${(x.metrics.recall * 100).toFixed(1)}%</td><td class="p-3">${x.status === "Live" ? "<b class='text-secondary'>Live</b>" : x.status}</td><td class="p-3">${x.status === "Live" ? "—" : `<button data-h="1" data-dep="${x.id}" class="px-2 py-1 border border-outline-variant rounded text-xs">${v[0].id === x.id ? "Deploy" : "Rollback"}</button>`}</td></tr>`).join("");
    tb.onclick = async e => { const b = e.target.closest("[data-dep]"); if (!b) return; try { await J(`/api/models/${b.dataset.dep}/deploy`, "POST"); toast("Đã chuyển sang phiên bản " + b.dataset.dep); setTimeout(() => location.reload(), 900); } catch (x) { toast(x.message); } };
  }
  registry();
  wire([$("btn-retrain")], async () => { toast("Đang huấn luyện lại, vui lòng chờ..."); const r = await J("/api/retrain", "POST"); toast(`Phiên bản v${r.version}: ROC-AUC ${r.roc_auc.toFixed(3)}, Recall ${(r.recall * 100).toFixed(1)}%`); setTimeout(() => location.reload(), 1500); });
  wire([$("download-dropdown")], () => download("/api/metrics", "model_metrics.json"));
  wire(btn(/^Model Registry/), () => document.querySelector("tbody:last-of-type")?.scrollIntoView({ behavior: "smooth" }));
  wire(btn(/^(ROC|PR-Curve)/), () => toast("Hiện chỉ hỗ trợ đường cong ROC."));
  wire(btn(/^(Trước|Sau)$/), () => toast("Chỉ có một trang."));
  const sl = $("threshold-slider"); let tm;
  if (sl) sl.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(async () => { let t = parseFloat(sl.value); if (t > 1) t /= 100; const r = await J("/api/confusion?t=" + t); ["tp", "fn", "fp", "tn"].forEach(k => N[k] && (N[k].nodeValue = fmt(r[k]))); }, 250); });
})().catch(e => toast(e.message));

// ===== Dự đoán đơn lẻ =====
if ($("btn-predict")) {
  const need = () => { if (!window.LAST) throw new Error("Hãy chạy dự đoán trước."); };
  const pick = (title, opts, okText, mk) => modal(title, `<select id="pk" class="w-full h-10 border border-outline-variant rounded px-2">${opts.map(o => `<option>${o}</option>`).join("")}</select>`, async o => {
    const t = await J("/api/tickets", "POST", { customerID: $("input-cid").value, prob: LAST.probability, ...mk(o.querySelector("#pk").value) }); toast(`Đã tạo ticket #TK-${t.id}.`); }, okText);
  wire(btn(/Phân công Trưởng nhóm/), async () => { need(); const us = await J("/api/users"); pick("Phân công xử lý", us.map(u => u.full_name), "Phân công", v => ({ assignee: v, note: "Gọi chăm sóc VIP 1-1" })); });
  wire(btn(/Tạo Gói Ưu Đãi/), () => { need(); pick("Chọn gói ưu đãi giữ chân", ["Giảm 10% cước khi ký 12 tháng", "Tặng 6 tháng bảo mật Cloud", "Nâng cấp tốc độ miễn phí 3 tháng"], "Tạo gói", v => ({ note: v })); });
}

// ===== Dự đoán hàng loạt =====
if ($("batch-file-input")) {
  const S = { q: "", lv: "", page: 1 }, LVS = ["", "Rất cao", "Nguy cơ cao", "Trung bình", "An toàn"];
  const pg = btn(/^125$/)[0]?.parentElement, lvb = btn(/Tất cả mức độ/)[0], qi = document.querySelector('input[placeholder^="Tìm theo Mã KH"]');
  let K = null;
  window.renderBatch = fresh => {
    if (fresh) S.page = 1;
    const B = window.BCOUNT;
    if (B) { K = K || { t: findAll("1,250"), vh: findAll("182"), h: findAll("245"), m: findAll("318"), s: findAll("505") };
      const set = (a, v) => a.forEach(n => n.nodeValue = fmt(v)); set(K.t, B.total); set(K.vh, B["Rất cao"]); set(K.h, B["Nguy cơ cao"]); set(K.m, B["Trung bình"]); set(K.s, B["An toàn"]); }
    const f = (window.BATCH || []).filter(o => (!S.lv || o.level === S.lv) && o.id.toLowerCase().includes(S.q)), pages = Math.max(1, Math.ceil(f.length / 10));
    S.page = Math.min(S.page, pages);
    document.querySelector("tbody").innerHTML = f.slice((S.page - 1) * 10, S.page * 10).map(o => `<tr class="border-b border-outline-variant/30"><td class="p-3"><input type="checkbox"></td><td class="p-3 font-mono text-secondary">${o.id}</td><td class="p-3">—</td><td class="p-3">—</td><td class="p-3">${o.contract}</td><td class="p-3 font-mono">$${o.monthly.toFixed(2)}</td><td class="p-3 font-mono">${(o.probability * 100).toFixed(0)}%</td><td class="p-3 ${LC[o.level]}">${o.level}</td><td class="p-3">—</td></tr>`).join("") || `<tr><td colspan="9" class="p-6 text-center text-outline">Chưa có dữ liệu. Hãy tải file lên.</td></tr>`;
    if (pg) pg.innerHTML = `<button data-h="1" id="bp" class="px-3 py-1 border border-outline-variant rounded text-sm">Trước</button><span class="px-3 self-center text-sm">${S.page} / ${pages} (${f.length} dòng)</span><button data-h="1" id="bn" class="px-3 py-1 border border-outline-variant rounded text-sm">Sau</button>`;
    $("bp")?.addEventListener("click", () => { S.page = Math.max(1, S.page - 1); renderBatch(); });
    $("bn")?.addEventListener("click", () => { S.page++; renderBatch(); });
  };
  if (qi) qi.addEventListener("input", () => { S.q = qi.value.trim().toLowerCase(); S.page = 1; renderBatch(); });
  wire([lvb], (e, el) => { S.lv = LVS[(LVS.indexOf(S.lv) + 1) % LVS.length]; S.page = 1; const sp = [...el.querySelectorAll("span")].find(x => !x.classList.contains("material-symbols-outlined")); if (sp) sp.textContent = S.lv || "Tất cả mức độ"; renderBatch(); });
  const th = document.querySelector("thead input[type=checkbox]"); th?.addEventListener("change", () => document.querySelectorAll("tbody input[type=checkbox]").forEach(c => c.checked = th.checked));
  wire(btn(/Kích Hoạt Giữ Chân Hàng Loạt/), async () => {
    const rows = (window.BATCH || []).filter(o => o.level === "Rất cao" || o.level === "Nguy cơ cao"); if (!rows.length) throw new Error("Chưa có khách rủi ro cao. Hãy tải file lên trước.");
    const r = await J("/api/tickets/bulk", "POST", { items: rows.map(o => ({ customerID: o.id, prob: o.probability })), note: "Giữ chân hàng loạt" }); toast(`Đã tạo ${r.n} phiếu chăm sóc.`); });
  renderBatch();
}

// ===== Chiến lược giữ chân =====
if ($("s-cards")) {
  const ST = [["Rất cao", "Khẩn cấp: gọi chăm sóc VIP 1-1", "Trưởng nhóm CSKH liên hệ trong 4 giờ, xử lý dứt điểm khiếu nại tồn đọng và đề xuất ưu đãi cam kết dài hạn."],
    ["Nguy cơ cao", "Ưu đãi giữ chân theo hợp đồng", "Đề xuất chuyển hợp đồng 1 năm kèm giảm cước, tặng dịch vụ bảo mật hoặc sao lưu đám mây."],
    ["Trung bình", "Chăm sóc chủ động", "Gửi khảo sát hài lòng, nhắc nhở thanh toán tự động và giới thiệu gói dịch vụ phù hợp."],
    ["An toàn", "Duy trì trải nghiệm", "Chương trình tri ân, mời tham gia giới thiệu bạn bè và kiểm tra CSAT định kỳ."]];
  const loadT = async () => { const t = await J("/api/tickets"); $("s-tickets").innerHTML = t.length ? t.map(x => `<tr class="border-b border-outline-variant/30"><td class="p-3 font-mono">#TK-${x.id}</td><td class="p-3 font-mono text-secondary">${x.customerID}</td><td class="p-3 font-mono">${(x.prob * 100).toFixed(1)}%</td><td class="p-3">${x.assignee || "—"}</td><td class="p-3">${x.note || "—"}</td><td class="p-3"><select data-t="${x.id}" class="h-8 px-2 rounded border border-outline-variant text-xs">${["Mới", "Đang xử lý", "Hoàn tất"].map(s => `<option ${s === x.status ? "selected" : ""}>${s}</option>`).join("")}</select></td></tr>`).join("") : `<tr><td colspan="6" class="p-6 text-center text-outline">Chưa có phiếu nào.</td></tr>`; };
  (async () => {
    const o = await J("/api/overview");
    $("s-cards").innerHTML = ST.map(([lv, t, d]) => `<div class="bg-surface-container-lowest border border-outline-variant/60 rounded-lg p-4"><div class="flex justify-between"><span class="font-label-sm uppercase ${LC[lv]}">${lv}</span><span class="font-mono text-sm">${fmt(o.counts[lv])} KH</span></div><div class="font-serif text-xl text-primary mt-1">${t}</div><p class="text-body-sm text-on-surface-variant my-2">${d}</p><button data-h="1" data-lv="${lv}" class="px-4 h-10 rounded bg-primary text-on-primary text-body-sm">Áp dụng cho nhóm này</button></div>`).join("");
    $("s-cards").onclick = e => { const b = e.target.closest("[data-lv]"); if (!b) return;
      modal("Áp dụng cho nhóm " + b.dataset.lv, `<label class="text-xs text-outline">Số khách tối đa (rủi ro cao nhất trước)<input id="lim" type="number" value="50" min="1" max="500" class="mt-1 w-full h-10 px-3 rounded border border-outline-variant"></label>`,
        async m => { const r = await J("/api/campaign", "POST", { level: b.dataset.lv, limit: +m.querySelector("#lim").value, note: ST.find(s => s[0] === b.dataset.lv)[1] }); toast(`Đã tạo ${r.n} phiếu chăm sóc.`); await loadT(); }, "Áp dụng"); };
    await loadT();
  })().catch(e => toast(e.message));
  $("s-tickets").onchange = async e => { const s = e.target.closest("[data-t]"); if (s) { await J("/api/tickets/" + s.dataset.t, "PUT", { status: s.value }); toast("Đã cập nhật trạng thái phiếu."); } };
}

// ===== Cài đặt =====
if ($("set-name")) {
  $("set-name").textContent = USER.full_name || ""; $("set-role").textContent = USER.role || "";
  const th = async () => { const s = await J("/api/settings"); $("thr-vh").value = s.vh; $("thr-h").value = s.h; $("thr-m").value = s.m; };
  const us = async () => { const u = await J("/api/users"); $("u-table").innerHTML = u.map(x => `<tr class="border-b border-outline-variant/30"><td class="p-3 font-mono">${x.username}</td><td class="p-3">${x.full_name}</td><td class="p-3">${x.role}</td><td class="p-3 text-right">${x.username === "admin" || x.username === USER.username ? "" : `<button data-h="1" data-u="${x.username}" class="px-2 py-1 text-red-700">Xóa</button>`}</td></tr>`).join(""); };
  th(); us();
  $("u-table").onclick = async e => { const b = e.target.closest("[data-u]"); if (b && confirm("Xóa tài khoản " + b.dataset.u + "?")) { try { await J("/api/users/" + b.dataset.u, "DELETE"); toast("Đã xóa tài khoản."); us(); } catch (x) { toast(x.message); } } };
  wire([$("thr-save")], async () => { await J("/api/settings", "PUT", { vh: $("thr-vh").value, h: $("thr-h").value, m: $("thr-m").value }); toast("Đã lưu ngưỡng. Các trang sẽ phân loại theo ngưỡng mới."); });
  wire([$("thr-reset")], async () => { await J("/api/settings", "PUT", { vh: .8, h: .6, m: .3 }); await th(); toast("Đã về ngưỡng mặc định."); });
  wire([$("pw-save")], async () => { if ($("pw-new").value !== $("pw-new2").value) throw new Error("Mật khẩu nhập lại không khớp."); await J("/api/password", "POST", { old: $("pw-old").value, new: $("pw-new").value }); ["pw-old", "pw-new", "pw-new2"].forEach(i => $(i).value = ""); toast("Đã đổi mật khẩu."); });
}
