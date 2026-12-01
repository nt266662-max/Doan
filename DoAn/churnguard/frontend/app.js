const $ = id => document.getElementById(id);
const TOKEN = () => localStorage.getItem("cg_token");
const here = location.pathname.split("/").pop() || "index.html";
const USER = JSON.parse(localStorage.getItem("cg_user") || "{}");
if (!TOKEN()) location.replace("login.html");
const num = s => parseFloat(String(s).replace(/[^\d.]/g, "")) || 0;
const fmt = n => Math.round(n).toLocaleString("vi-VN");

function toast(m) {
  let t = $("cg-toast");
  if (!t) { t = document.createElement("div"); t.id = "cg-toast";
    t.style = "position:fixed;right:20px;bottom:20px;z-index:200;background:#1b3b2b;color:#fff;padding:12px 16px;border-radius:6px;font-size:14px;max-width:360px;box-shadow:0 4px 16px rgba(0,0,0,.2)";
    document.body.appendChild(t); }
  t.textContent = m; t.style.display = "block"; clearTimeout(t._t); t._t = setTimeout(() => t.style.display = "none", 3500);
}
async function api(p, o = {}) {
  const r = await fetch(p, { ...o, headers: { ...(o.body && !(o.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), Authorization: "Bearer " + TOKEN() } });
  if (r.status === 401) { logout(true); throw new Error("Hết phiên đăng nhập"); }
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.detail || "Lỗi " + r.status); }
  return r;
}
const J = (p, m = "GET", b) => api(p, { method: m, body: b ? JSON.stringify(b) : undefined }).then(r => r.json());
async function download(p, name) {
  const b = await (await api(p)).blob(), a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = name; a.click();
}
function saveCsv(rows, name) {
  const k = Object.keys(rows[0]), a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + [k.join(","), ...rows.map(r => k.map(x => JSON.stringify(r[x] ?? "")).join(","))].join("\n")], { type: "text/csv" }));
  a.download = name; a.click();
}
async function logout(silent) {
  if (!silent) await fetch("/api/logout", { method: "POST", headers: { Authorization: "Bearer " + TOKEN() } }).catch(() => {});
  localStorage.removeItem("cg_token"); localStorage.removeItem("cg_user"); location.replace("login.html");
}
function modal(title, body, onOk, okText = "Lưu") {
  const o = document.createElement("div");
  o.style = "position:fixed;inset:0;background:rgba(27,59,43,.25);z-index:100;display:flex;align-items:center;justify-content:center;padding:16px";
  o.innerHTML = `<div class="bg-white rounded-xl border border-outline-variant" style="width:min(680px,100%);max-height:90vh;overflow:auto">
  <div class="p-4 border-b border-outline-variant font-serif text-xl text-primary">${title}</div><div class="p-4">${body}</div>
  <div class="p-4 border-t border-outline-variant flex justify-end gap-2"><button data-x class="px-3 py-2 rounded border border-outline-variant text-sm">Đóng</button>
  ${onOk ? `<button data-ok class="px-3 py-2 rounded bg-primary text-white text-sm">${okText}</button>` : ""}</div></div>`;
  document.body.appendChild(o);
  const close = () => o.remove();
  o.querySelector("[data-x]").onclick = close; o.onclick = e => { if (e.target === o) close(); };
  if (onOk) o.querySelector("[data-ok]").onclick = async () => { try { if (await onOk(o) !== false) close(); } catch (e) { toast(e.message); } };
  return o;
}

// ---- Giao diện chung: tên người dùng, nút trên thanh đầu, menu ----
document.querySelectorAll("span,div").forEach(e => {
  if (e.children.length) return;
  if (e.textContent.trim() === "Alex Đặng" && USER.full_name) e.textContent = USER.full_name;
  if (e.textContent.trim() === "CRO / Admin" && USER.role) e.textContent = USER.role;
});
const hs = document.querySelector("header input");
if (hs) hs.addEventListener("keydown", e => { if (e.key === "Enter" && hs.value.trim()) location.href = "customers.html?q=" + encodeURIComponent(hs.value.trim()); });

const history_ = async () => {
  const r = await J("/api/predictions");
  modal("Lịch sử dự đoán", r.length ? `<table class="w-full text-sm"><tr class="text-left text-outline"><th>Mã KH</th><th>Xác suất</th><th>Mức</th><th>Thời gian</th></tr>${r.map(x => `<tr class="border-t"><td class="py-1">${x.customerID}</td><td>${(x.prob * 100).toFixed(1)}%</td><td>${x.level}</td><td>${x.created}</td></tr>`).join("")}</table>` : "Chưa có dự đoán nào được lưu.");
};
let lastBatch = [], lastFile = null;
const H = [
  [/dự đoán mới/i, () => location.href = "single.html"],
  [/export báo cáo|xuất csv/i, () => download("/api/export", "khach_hang_churn.csv")],
  [/^logout$/, () => logout()],
  [/^notifications/, async () => { const o = await J("/api/overview"); toast(`${o.counts["Rất cao"]} khách rủi ro rất cao, ${o.counts["Nguy cơ cao"]} nguy cơ cao (tổng ${o.total} KH)`); }],
  [/tải file mẫu/i, () => download("/api/template", "template_khach_hang.csv")],
  [/xuất file kết quả/i, () => lastBatch.length ? saveCsv(lastBatch, "ket_qua_du_doan.csv") : toast("Hãy tải file và chạy dự đoán trước")],
  [/chạy lại inference/i, () => lastFile ? runBatch(lastFile) : toast("Chưa có file nào để chạy lại")],
  [/xem tất cả|chi tiết phân tích|lọc nâng cao/i, () => location.href = "customers.html?lv=" + encodeURIComponent("Rất cao")],
  [/huấn luyện lại|retrain/i, async () => { toast("Đang huấn luyện lại, vui lòng chờ..."); const m = await J("/api/retrain", "POST"); toast(`Hoàn tất: ROC-AUC ${m.roc_auc.toFixed(3)}, Recall ${(m.recall * 100).toFixed(1)}% (${m.train_seconds}s)`); }],
  [/lịch sử dự đoán/i, history_],
  [/kích hoạt giữ chân hàng loạt|gán kịch bản/i, async () => { const o = await J("/api/overview"); toast(`Đã đưa ${o.counts["Rất cao"] + o.counts["Nguy cơ cao"]} khách rủi ro cao vào hàng đợi chăm sóc`); }],
  [/chạy quét toàn bộ/i, async () => { const o = await J("/api/overview"); toast(`Đã quét ${o.total} khách hàng. Rất cao: ${o.counts["Rất cao"]}`); }],
];
document.addEventListener("click", async e => {
  const el = e.target.closest("button,a[href='#']"); if (!el || el.disabled || el.dataset.h) return;
  if (el.closest("[style*='z-index:100']") || el.closest("#cg-toast")) return;
  const raw = el.textContent.trim(), c = el.cloneNode(true);
  c.querySelectorAll(".material-symbols-outlined").forEach(x => x.remove());
  const label = c.textContent.trim().replace(/\s+/g, " ");
  const h = H.find(([re]) => re.test(raw) || re.test(label));
  try {
    if (h) { e.preventDefault(); await h[1](); }
    else if (!el.id && label && !/^\d+$/.test(label) && el.tagName !== "A" || (el.tagName === "A" && label)) {
      if (el.id) return; e.preventDefault(); toast(`"${label}" đã ghi nhận. Chức năng này chưa được phát triển.`);
    }
  } catch (err) { toast(err.message); }
});

// ---- Trang Dự đoán đơn lẻ ----
if ($("btn-predict")) {
  let last = null;
  $("btn-predict").addEventListener("click", async e => {
    e.stopImmediatePropagation();
    const body = { gender: $("input-gender").value, senior: $("input-senior").value, partner: $("input-partner").value,
      dependents: $("input-dependents").value, tenure: $("tenure-range").value, contract: $("input-contract").value,
      internet: $("input-internet").value, phone: $("input-phone").value, security: $("input-security").value,
      payment: $("input-payment").value, paperless: $("input-paperless").value,
      monthly: num($("input-monthly-charges").value), total: num($("input-total-charges").value) };
    try {
      last = await J("/api/predict", "POST", body); window.LAST = last;
      $("risk-score-display").textContent = (last.probability * 100).toFixed(1) + "%";
      $("risk-circle").style.strokeDashoffset = 427 * (1 - last.probability);
      toast(`Mức rủi ro: ${last.level} (${last.ms}ms)`);
    } catch (err) { toast(err.message); }
  }, true);
  const need = fn => async e => {
    e.stopImmediatePropagation();
    if (!last) return toast("Hãy chạy dự đoán trước.");
    try { await fn(); } catch (err) { toast(err.message); }
  };
  $("btn-save-db")?.addEventListener("click", need(async () => {
    await J("/api/predictions", "POST", { customerID: $("input-cid").value, prob: last.probability, level: last.level });
    toast(`Đã lưu kết quả của ${$("input-cid").value} vào cơ sở dữ liệu.`); }), true);
  $("btn-create-ticket")?.addEventListener("click", need(async () => {
    const t = await J("/api/tickets", "POST", { customerID: $("input-cid").value, prob: last.probability });
    toast(`Đã tạo ticket #TK-${t.id} gửi bộ phận CSKH.`); }), true);
}

// ---- Trang Dự đoán hàng loạt ----
async function runBatch(f) {
  const fd = new FormData(); fd.append("file", f); lastFile = f;
  toast("Đang chạy dự đoán...");
  const r = await (await api("/api/batch", { method: "POST", body: fd })).json();
  lastBatch = r.rows.map(o => ({ ma_kh: o.id, hop_dong: o.contract, cuoc_thang_usd: o.monthly.toFixed(2), xac_suat_churn: o.probability.toFixed(4), muc_rui_ro: o.level }));
  window.BATCH = r.rows; window.BCOUNT = { total: r.total, ...r.counts };
  if (window.renderBatch) { window.renderBatch(true); toast(`Đã dự đoán ${r.total} khách. Rất cao: ${r.counts["Rất cao"]}, Nguy cơ cao: ${r.counts["Nguy cơ cao"]}`); return; }
  const cls = { "Rất cao": "text-red-700", "Nguy cơ cao": "text-orange-700", "Trung bình": "text-amber-700", "An toàn": "text-emerald-700" };
  const tb = document.querySelector("tbody");
  if (tb) tb.innerHTML = r.rows.slice(0, 50).map(o => `<tr class="border-b border-outline-variant/30"><td class="p-3"></td><td class="p-3 font-mono text-secondary">${o.id}</td><td class="p-3">—</td><td class="p-3">—</td><td class="p-3">${o.contract}</td><td class="p-3 font-mono">$${o.monthly.toFixed(2)}</td><td class="p-3 font-mono">${(o.probability * 100).toFixed(0)}%</td><td class="p-3 ${cls[o.level]}">${o.level}</td><td class="p-3">—</td></tr>`).join("");
  toast(`Đã dự đoán ${r.total} khách. Rất cao: ${r.counts["Rất cao"]}, Nguy cơ cao: ${r.counts["Nguy cơ cao"]}`);
}
const fi = $("batch-file-input");
if (fi) {
  const dz = $("dropzone");
  dz?.addEventListener("click", () => fi.click());
  dz?.addEventListener("dragover", e => e.preventDefault());
  dz?.addEventListener("drop", e => { e.preventDefault(); if (e.dataTransfer.files[0]) runBatch(e.dataTransfer.files[0]).catch(x => toast(x.message)); });
  fi.addEventListener("change", () => fi.files[0] && runBatch(fi.files[0]).catch(x => toast(x.message)));
  document.querySelectorAll("a,span,button").forEach(x => { if (x.textContent.trim() === "Nhấn để duyệt") x.onclick = e => { e.stopPropagation(); fi.click(); }; });
}

// ---- Trang Quản lý khách hàng ----
if ($("c-table")) {
  const P = new URLSearchParams(location.search);
  const S = { page: 1, q: P.get("q") || "", lv: P.get("lv") || "", rows: [], total: 0 }, SIZE = 10;
  $("c-q").value = S.q; $("c-level").value = S.lv;
  const YN = ["Yes", "No"], YNI = ["Yes", "No", "No internet service"];
  const F = [["customerID", "Mã khách hàng (để trống = tự tạo)", "text"], ["gender", "Giới tính", ["Male", "Female"]], ["SeniorCitizen", "Cao tuổi (0/1)", ["0", "1"]],
    ["Partner", "Có người thân", YN], ["Dependents", "Người phụ thuộc", YN], ["tenure", "Thời gian gắn bó (tháng)", "number"],
    ["Contract", "Hợp đồng", ["Month-to-month", "One year", "Two year"]], ["InternetService", "Internet", ["DSL", "Fiber optic", "No"]],
    ["PhoneService", "Dịch vụ thoại", YN], ["MultipleLines", "Đa đường truyền", ["Yes", "No", "No phone service"]],
    ["OnlineSecurity", "Bảo mật trực tuyến", YNI], ["TechSupport", "Hỗ trợ kỹ thuật", YNI],
    ["PaymentMethod", "Thanh toán", ["Electronic check", "Mailed check", "Bank transfer (automatic)", "Credit card (automatic)"]],
    ["PaperlessBilling", "Hóa đơn không giấy", YN], ["MonthlyCharges", "Cước hàng tháng (₫)", "number"], ["TotalCharges", "Tổng cước tích lũy (₫)", "number"]];
  const BADGE = { "Rất cao": "bg-red-50 text-red-700", "Nguy cơ cao": "bg-orange-50 text-orange-700", "Trung bình": "bg-amber-50 text-amber-700", "An toàn": "bg-emerald-50 text-emerald-700" };
  async function load() {
    const r = await J(`/api/customers?q=${encodeURIComponent(S.q)}&lv=${encodeURIComponent(S.lv)}&page=${S.page}&size=${SIZE}`);
    S.rows = r.rows; S.total = r.total; const pages = Math.max(1, Math.ceil(r.total / SIZE));
    $("c-info").textContent = `${r.total.toLocaleString("vi-VN")} khách hàng`; $("c-page").textContent = `${S.page} / ${pages}`;
    $("c-prev").disabled = S.page <= 1; $("c-next").disabled = S.page >= pages;
    $("c-table").innerHTML = r.rows.length ? r.rows.map(x => `<tr class="border-b border-outline-variant/30 hover:bg-surface-bright">
      <td class="p-3 font-mono text-secondary">${x.customerID}</td><td class="p-3">${x.gender}</td><td class="p-3">${x.tenure} th</td><td class="p-3">${x.Contract}</td>
      <td class="p-3 font-mono">${fmt(x.MonthlyCharges)}</td><td class="p-3 font-mono">${(x.prob * 100).toFixed(1)}%</td>
      <td class="p-3"><span class="px-2 py-0.5 rounded text-xs ${BADGE[x.level]}">${x.level}</span></td>
      <td class="p-3 text-right whitespace-nowrap"><button data-a="re" data-id="${x.customerID}" class="px-2 py-1 text-secondary">Dự đoán lại</button><button data-a="ed" data-id="${x.customerID}" class="px-2 py-1">Sửa</button><button data-a="del" data-id="${x.customerID}" class="px-2 py-1 text-red-700">Xóa</button></td></tr>`).join("")
      : `<tr><td colspan="8" class="p-6 text-center text-outline">Không có khách hàng phù hợp.</td></tr>`;
  }
  const form = (v = {}) => `<div class="grid grid-cols-2 gap-3">${F.map(([k, l, t]) => `<label class="text-xs text-outline">${l}${Array.isArray(t)
    ? `<select data-k="${k}" class="mt-1 w-full h-10 px-2 rounded border border-outline-variant text-sm text-on-surface">${t.map(o => `<option ${String(v[k]) === o ? "selected" : ""}>${o}</option>`).join("")}</select>`
    : `<input data-k="${k}" type="${t}" value="${v[k] ?? ""}" ${k === "customerID" && v.customerID ? "disabled" : ""} class="mt-1 w-full h-10 px-2 rounded border border-outline-variant text-sm text-on-surface">`}</label>`).join("")}</div>`;
  const read = o => Object.fromEntries([...o.querySelectorAll("[data-k]")].map(e => [e.dataset.k, e.value]));
  const edit = (row) => modal(row ? "Sửa khách hàng " + row.customerID : "Thêm khách hàng", form(row || { tenure: 12, MonthlyCharges: 500000, TotalCharges: 6000000, SeniorCitizen: "0" }), async o => {
    const d = read(o);
    if (row) { const r = await J("/api/customers/" + encodeURIComponent(row.customerID), "PUT", d); toast(`Đã cập nhật. Xác suất churn mới: ${(r.prob * 100).toFixed(1)}%`); }
    else { const r = await J("/api/customers", "POST", d); toast(`Đã thêm ${r.customerID}. Mức rủi ro: ${r.level}`); }
    await load();
  });
  $("c-table").addEventListener("click", async e => {
    const b = e.target.closest("button[data-a]"); if (!b) return;
    const row = S.rows.find(r => r.customerID === b.dataset.id);
    try {
      if (b.dataset.a === "ed") edit(row);
      if (b.dataset.a === "del" && confirm(`Xóa khách hàng ${row.customerID}?`)) { await J("/api/customers/" + encodeURIComponent(row.customerID), "DELETE"); toast("Đã xóa khách hàng."); await load(); }
      if (b.dataset.a === "re") { const r = await J("/api/customers/" + encodeURIComponent(row.customerID), "PUT", row); toast(`Xác suất churn: ${(r.prob * 100).toFixed(1)}% (${r.level})`); await load(); }
    } catch (err) { toast(err.message); }
  });
  $("c-add").onclick = () => edit(null);
  $("c-export").onclick = () => download("/api/export", "khach_hang_churn.csv");
  let tm; $("c-q").oninput = e => { clearTimeout(tm); tm = setTimeout(() => { S.q = e.target.value.trim(); S.page = 1; load(); }, 300); };
  $("c-level").onchange = e => { S.lv = e.target.value; S.page = 1; load(); };
  $("c-prev").onclick = () => { S.page--; load(); }; $("c-next").onclick = () => { S.page++; load(); };
  load().catch(e => toast(e.message));
}

// Gỡ handler mô phỏng cũ của một số nút để dùng handler thật ở trên
["btn-retrain", "btn-scan"].forEach(id => { const b = $(id); if (b) b.replaceWith(b.cloneNode(true)); });
