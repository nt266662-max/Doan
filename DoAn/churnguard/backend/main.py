"""ChurnGuard AI - API. Chạy: python -m uvicorn main:app --reload  (trong thư mục backend)"""
import io, json, time, sqlite3, hashlib, secrets
from pathlib import Path
import joblib, pandas as pd
from fastapi import FastAPI, UploadFile, File, Depends, Header, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import (accuracy_score, f1_score, log_loss, precision_score,
                             recall_score, roc_auc_score, confusion_matrix)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

BASE = Path(__file__).resolve().parent
DATA_DIR = BASE/"data"; DATA_DIR.mkdir(exist_ok=True)

def find_data():
    """Tự tìm file CSV trong backend/data, không phụ thuộc tên file."""
    for n in ("telco.csv", "Telco-Customer-Churn.csv", "WA_Fn-UseC_-Telco-Customer-Churn.csv"):
        if (DATA_DIR/n).exists(): return DATA_DIR/n
    found = sorted(DATA_DIR.glob("*.csv"))
    return found[0] if found else DATA_DIR/"telco.csv"

DATA, MODEL, METRICS = find_data(), BASE/"model.pkl", BASE/"metrics.json"
VND_PER_USD = 25000  # giao diện nhập VND, dataset Telco tính USD
CAT = ["gender","SeniorCitizen","Partner","Dependents","Contract","InternetService",
       "PhoneService","MultipleLines","OnlineSecurity","TechSupport","PaymentMethod","PaperlessBilling"]
NUM = ["tenure","MonthlyCharges","TotalCharges"]

def load(df):
    df = df.copy()
    df["TotalCharges"] = pd.to_numeric(df["TotalCharges"], errors="coerce").fillna(0)
    df["SeniorCitizen"] = df["SeniorCitizen"].astype(str)
    return df

def train():
    if not DATA.exists():
        raise SystemExit(f"Không tìm thấy file CSV. Hãy đặt file Telco (.csv) vào thư mục:\n{DATA_DIR}")
    df = load(pd.read_csv(DATA)); y = (df["Churn"] == "Yes").astype(int)
    Xtr, Xte, ytr, yte = train_test_split(df[CAT+NUM], y, test_size=.2, stratify=y, random_state=42)
    pipe = Pipeline([("p", ColumnTransformer([("c", OneHotEncoder(handle_unknown="ignore"), CAT)], remainder="passthrough")),
                     ("m", HistGradientBoostingClassifier(max_iter=200, learning_rate=.08, random_state=42))])
    t = time.time(); pipe.fit(Xtr, ytr)
    pr = pipe.predict_proba(Xte)[:,1]; pd_ = (pr >= .5).astype(int)
    tn, fp, fn, tp = confusion_matrix(yte, pd_).ravel()
    m = dict(roc_auc=roc_auc_score(yte, pr), accuracy=accuracy_score(yte, pd_), recall=recall_score(yte, pd_),
             precision=precision_score(yte, pd_), f1=f1_score(yte, pd_), log_loss=log_loss(yte, pr),
             tp=int(tp), fp=int(fp), fn=int(fn), tn=int(tn), n_train=len(Xtr), n_test=len(Xte),
             train_seconds=round(time.time()-t, 1))
    joblib.dump(pipe, MODEL); METRICS.write_text(json.dumps(m, indent=2)); return pipe

pipe = joblib.load(MODEL) if MODEL.exists() else train()

def level(p):
    return "Rất cao" if p > .8 else "Nguy cơ cao" if p > .6 else "Trung bình" if p > .3 else "An toàn"

app = FastAPI(title="ChurnGuard AI")

# phần mền và phát huy
DB = BASE/"app.db"
TOK = {}
LV = {"Rất cao":(.8,2), "Nguy cơ cao":(.6,.8), "Trung bình":(.3,.6), "An toàn":(-1,.3)}
def db():
    c = sqlite3.connect(DB); c.row_factory = sqlite3.Row; return c
def pw(p, salt): return hashlib.pbkdf2_hmac("sha256", p.encode(), salt.encode(), 100000).hex()
def add_user(c, u, p, name, role):
    s = secrets.token_hex(8); c.execute("insert into users values(?,?,?,?,?)", (u, s, pw(p, s), name, role))
def init_db():
    c = db()
    c.executescript("""CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY, salt, hash, full_name, role);
    CREATE TABLE IF NOT EXISTS customers(customerID TEXT PRIMARY KEY, gender, SeniorCitizen, Partner, Dependents, tenure REAL,
      Contract, InternetService, PhoneService, MultipleLines, OnlineSecurity, TechSupport, PaymentMethod, PaperlessBilling,
      MonthlyCharges REAL, TotalCharges REAL, prob REAL);
    CREATE TABLE IF NOT EXISTS predictions(id INTEGER PRIMARY KEY AUTOINCREMENT, customerID, prob REAL, level, created TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, customerID, prob REAL, status TEXT DEFAULT 'Mới', created TEXT DEFAULT CURRENT_TIMESTAMP);""")
    if not c.execute("select 1 from users").fetchone():
        add_user(c, "admin", "admin123", "Alex Đặng", "CRO / Admin")
    if not c.execute("select 1 from customers").fetchone() and DATA.exists():
        df = load(pd.read_csv(DATA)); df["prob"] = pipe.predict_proba(df[CAT+NUM])[:,1]
        df[["customerID"]+CAT+NUM+["prob"]].to_sql("customers", c, if_exists="append", index=False)
    c.commit(); c.close()
init_db()

def user(authorization: str = Header(None)):
    t = (authorization or "").replace("Bearer ", "")
    if t not in TOK: raise HTTPException(401, "Chưa đăng nhập")
    return TOK[t]

@app.post("/api/login")
def login(d: dict):
    r = db().execute("select * from users where username=?", (str(d.get("username","")).strip(),)).fetchone()
    if not r or pw(str(d.get("password","")), r["salt"]) != r["hash"]:
        raise HTTPException(401, "Sai tài khoản hoặc mật khẩu")
    t = secrets.token_hex(16)
    TOK[t] = {"username": r["username"], "full_name": r["full_name"], "role": r["role"]}
    return {"token": t, "user": TOK[t]}

@app.post("/api/register")
def register(d: dict):
    u, p, n = str(d.get("username","")).strip(), str(d.get("password","")), str(d.get("full_name","")).strip()
    if len(u) < 3 or len(p) < 6 or not n: raise HTTPException(400, "Tên đăng nhập ≥3 ký tự, mật khẩu ≥6 ký tự, cần họ tên")
    c = db()
    try: add_user(c, u, p, n, "Nhân viên CSKH"); c.commit()
    except sqlite3.IntegrityError: raise HTTPException(400, "Tên đăng nhập đã tồn tại")
    return login({"username": u, "password": p})

@app.get("/api/me")
def me(u=Depends(user)): return u

@app.post("/api/logout")
def logout(authorization: str = Header(None)):
    TOK.pop((authorization or "").replace("Bearer ", ""), None); return {"ok": True}

# ---- Khách hàng ----
def fix(r):
    d = dict(r)
    for k in ("MonthlyCharges","TotalCharges"): d[k] = round(d[k]*VND_PER_USD)
    d["level"] = level(d["prob"]); return d

def score(d):
    row = {k: d[k] for k in CAT+NUM}
    row["SeniorCitizen"] = str(row["SeniorCitizen"]); row["tenure"] = float(row["tenure"])
    row["MonthlyCharges"] = float(row["MonthlyCharges"])/VND_PER_USD
    row["TotalCharges"] = float(row["TotalCharges"])/VND_PER_USD
    return float(pipe.predict_proba(pd.DataFrame([row])[CAT+NUM])[0,1]), row

@app.get("/api/customers")
def customers(q: str = "", lv: str = "", page: int = 1, size: int = 10, u=Depends(user)):
    w, a = ["customerID like ?"], [f"%{q}%"]
    if lv in LV: w += ["prob>?", "prob<=?"]; a += list(LV[lv])
    c, W = db(), " and ".join(w)
    total = c.execute(f"select count(*) from customers where {W}", a).fetchone()[0]
    rows = c.execute(f"select * from customers where {W} order by prob desc limit ? offset ?", a+[size, (page-1)*size]).fetchall()
    return {"total": total, "rows": [fix(r) for r in rows]}

@app.post("/api/customers")
def add_customer(d: dict, u=Depends(user)):
    try: p, row = score(d)
    except Exception: raise HTTPException(400, "Dữ liệu khách hàng không hợp lệ")
    cid = str(d.get("customerID") or "").strip() or "KH-"+secrets.token_hex(3).upper()
    cols = ["customerID"]+CAT+NUM+["prob"]; c = db()
    try: c.execute(f"insert into customers({','.join(cols)}) values({','.join('?'*len(cols))})", [cid]+[row[k] for k in CAT+NUM]+[p])
    except sqlite3.IntegrityError: raise HTTPException(400, "Mã khách hàng đã tồn tại")
    c.commit(); return {"customerID": cid, "prob": p, "level": level(p)}

@app.put("/api/customers/{cid}")
def edit_customer(cid: str, d: dict, u=Depends(user)):
    try: p, row = score(d)
    except Exception: raise HTTPException(400, "Dữ liệu khách hàng không hợp lệ")
    c = db(); cols = CAT+NUM+["prob"]
    c.execute(f"update customers set {','.join(k+'=?' for k in cols)} where customerID=?", [row[k] for k in CAT+NUM]+[p, cid])
    c.commit(); return {"customerID": cid, "prob": p, "level": level(p)}

@app.delete("/api/customers/{cid}")
def del_customer(cid: str, u=Depends(user)):
    c = db(); c.execute("delete from customers where customerID=?", (cid,)); c.commit(); return {"ok": True}

@app.get("/api/export")
def export(u=Depends(user)):
    rows = [fix(r) for r in db().execute("select * from customers order by prob desc")]
    return Response(pd.DataFrame(rows).to_csv(index=False), media_type="text/csv")

@app.get("/api/template")
def template(u=Depends(user)):
    return Response(pd.read_csv(DATA).drop(columns=["Churn"]).head(20).to_csv(index=False), media_type="text/csv")

@app.get("/api/overview")
def overview(u=Depends(user)):
    c = db()
    return {"total": c.execute("select count(*) from customers").fetchone()[0],
            "counts": {k: c.execute("select count(*) from customers where prob>? and prob<=?", v).fetchone()[0] for k, v in LV.items()}}

@app.post("/api/predictions")
def save_pred(d: dict, u=Depends(user)):
    c = db(); c.execute("insert into predictions(customerID,prob,level) values(?,?,?)", (d["customerID"], d["prob"], d["level"])); c.commit(); return {"ok": True}

@app.get("/api/predictions")
def list_pred(u=Depends(user)):
    return [dict(r) for r in db().execute("select * from predictions order by id desc limit 20")]

@app.post("/api/tickets")
def new_ticket(d: dict, u=Depends(user)):
    c = db(); cur = c.execute("insert into tickets(customerID,prob,assignee,note) values(?,?,?,?)", (d["customerID"], d["prob"], d.get("assignee", u["full_name"]), d.get("note", ""))); c.commit(); return {"id": cur.lastrowid}

# ================= HẾT PHẦN MỚI =================

@app.post("/api/predict")
def predict(d: dict, u=Depends(user)):
    row = {
        "gender": d["gender"].capitalize(), "SeniorCitizen": str(d["senior"]),
        "Partner": d["partner"].capitalize(), "Dependents": d["dependents"].capitalize(),
        "tenure": float(d["tenure"]),
        "Contract": {"month-to-month":"Month-to-month","one-year":"One year","two-year":"Two year"}[d["contract"]],
        "InternetService": {"fiber":"Fiber optic","dsl":"DSL","none":"No"}[d["internet"]],
        "PhoneService": "No" if d["phone"] == "no" else "Yes",
        "MultipleLines": {"multiple":"Yes","single":"No","no":"No phone service"}[d["phone"]],
        "OnlineSecurity": d["security"].capitalize(), "TechSupport": d.get("tech", "No"),
        "PaymentMethod": {"bank":"Bank transfer (automatic)","card":"Credit card (automatic)","e-bill":"Electronic check"}[d["payment"]],
        "PaperlessBilling": d["paperless"].capitalize(),
        "MonthlyCharges": float(d["monthly"]) / VND_PER_USD, "TotalCharges": float(d["total"]) / VND_PER_USD}
    t = time.time(); p = float(pipe.predict_proba(pd.DataFrame([row])[CAT+NUM])[0,1])
    return {"probability": p, "level": level(p), "ms": round((time.time()-t)*1000)}

@app.post("/api/batch")
async def batch(file: UploadFile = File(...), u=Depends(user)):
    raw = await file.read()
    df = pd.read_excel(io.BytesIO(raw)) if file.filename.lower().endswith(("xlsx","xls")) else pd.read_csv(io.BytesIO(raw))
    X = load(df)
    p = pipe.predict_proba(X[CAT+NUM])[:,1]
    out = [{"id": str(r.get("customerID", i)), "contract": r["Contract"], "monthly": float(r["MonthlyCharges"]),
            "probability": float(pp), "level": level(pp)} for i, (r, pp) in enumerate(zip(X.to_dict("records"), p))]
    counts = {k: sum(o["level"] == k for o in out) for k in ["Rất cao","Nguy cơ cao","Trung bình","An toàn"]}
    return {"total": len(out), "counts": counts, "rows": sorted(out, key=lambda o: -o["probability"])[:200]}

@app.get("/api/metrics")
def metrics(u=Depends(user)): return json.loads(METRICS.read_text())


# ================= phần sử dụng phần code
import shutil
MODELS = BASE/"models"; MODELS.mkdir(exist_ok=True)
def apply_thr(vh, h, m): LV.update({"Rất cao": (vh, 2), "Nguy cơ cao": (h, vh), "Trung bình": (m, h), "An toàn": (-1, m)})
def level(p): return next((k for k, (lo, hi) in LV.items() if lo < p <= hi), "An toàn")
def init2():
    c = db()
    c.executescript("""CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS model_versions(id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT DEFAULT CURRENT_TIMESTAMP, metrics TEXT, file TEXT, status TEXT);""")
    for col in ("assignee", "note"):
        try: c.execute(f"alter table tickets add column {col} TEXT")
        except sqlite3.OperationalError: pass
    s = {k: float(v) for k, v in c.execute("select k,v from settings")}
    if {"vh", "h", "m"} <= s.keys(): apply_thr(s["vh"], s["h"], s["m"])
    if not c.execute("select 1 from model_versions").fetchone() and MODEL.exists() and METRICS.exists():
        shutil.copy(MODEL, MODELS/"v1.pkl"); c.execute("insert into model_versions(metrics,file,status) values(?,?,'Live')", (METRICS.read_text(), "v1.pkl"))
    c.commit()
init2()

@app.get("/api/dashboard")
def dashboard(u=Depends(user)):
    c = db(); q = lambda s, a=(): c.execute(s, a).fetchone()[0]
    avg = lambda col, v: q(f"select avg(prob) from customers where {col}=?", (v,)) or 0
    ten = lambda a, b: q("select avg(prob) from customers where tenure>=? and tenure<=?", (a, b)) or 0
    return {"total": q("select count(*) from customers"), "avg": q("select avg(prob) from customers") or 0,
            "counts": {k: q("select count(*) from customers where prob>? and prob<=?", v) for k, v in LV.items()},
            "mrr": (q("select sum(MonthlyCharges) from customers where prob>?", (LV["Nguy cơ cao"][0],)) or 0)*VND_PER_USD,
            "top": [fix(r) for r in c.execute("select * from customers order by prob desc limit 5")],
            "contract": {k: avg("Contract", k) for k in ["Month-to-month", "One year", "Two year"]},
            "payment": {k: avg("PaymentMethod", k) for k in ["Electronic check", "Bank transfer (automatic)", "Credit card (automatic)"]},
            "tenure": [ten(0, 12), ten(13, 36), ten(37, 999)]}

_sp = {}
@app.get("/api/confusion")
def confusion(t: float = .5, u=Depends(user)):
    if not _sp:
        df = load(pd.read_csv(DATA)); y = (df["Churn"] == "Yes").astype(int)
        _, X, _, yt = train_test_split(df[CAT+NUM], y, test_size=.2, stratify=y, random_state=42); _sp.update(X=X, y=yt.values)
    pr = (pipe.predict_proba(_sp["X"])[:, 1] >= t).astype(int); y = _sp["y"]
    tp, fp, fn, tn = [int(v) for v in (((pr==1)&(y==1)).sum(), ((pr==1)&(y==0)).sum(), ((pr==0)&(y==1)).sum(), ((pr==0)&(y==0)).sum())]
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn}

@app.get("/api/models")
def models(u=Depends(user)):
    return [{"id": r["id"], "created": r["created"], "status": r["status"], "metrics": json.loads(r["metrics"])} for r in db().execute("select * from model_versions order by id desc")]

def activate(mid):
    global pipe
    c = db(); r = c.execute("select * from model_versions where id=?", (mid,)).fetchone()
    if not r: raise HTTPException(404, "Không có phiên bản này")
    pipe = joblib.load(MODELS/r["file"]); shutil.copy(MODELS/r["file"], MODEL); METRICS.write_text(r["metrics"]); _sp.clear()
    c.execute("update model_versions set status='Archived' where status='Live'"); c.execute("update model_versions set status='Live' where id=?", (mid,)); c.commit()

@app.post("/api/models/{mid}/deploy")
def deploy(mid: int, u=Depends(user)): activate(mid); return {"ok": True}

@app.post("/api/retrain")
def retrain(u=Depends(user)):
    train(); c = db()
    cur = c.execute("insert into model_versions(metrics,file,status) values(?,?,'Staging')", (METRICS.read_text(), "tmp")); mid = cur.lastrowid
    shutil.copy(MODEL, MODELS/f"v{mid}.pkl"); c.execute("update model_versions set file=? where id=?", (f"v{mid}.pkl", mid)); c.commit()
    activate(mid); return {**json.loads(METRICS.read_text()), "version": mid}

@app.post("/api/rescore")
def rescore(u=Depends(user)):
    c = db(); df = pd.read_sql("select * from customers", c)
    p = pipe.predict_proba(df[CAT+NUM])[:, 1]
    c.executemany("update customers set prob=? where customerID=?", list(zip(p.tolist(), df["customerID"]))); c.commit(); return {"n": len(df)}

@app.get("/api/tickets")
def tickets(u=Depends(user)): return [dict(r) for r in db().execute("select * from tickets order by id desc limit 50")]

@app.put("/api/tickets/{tid}")
def set_ticket(tid: int, d: dict, u=Depends(user)):
    c = db(); c.execute("update tickets set status=? where id=?", (d["status"], tid)); c.commit(); return {"ok": True}

@app.post("/api/tickets/bulk")
def bulk(d: dict, u=Depends(user)):
    c = db(); items = d.get("items", [])[:500]
    c.executemany("insert into tickets(customerID,prob,assignee,note) values(?,?,?,?)", [(i["customerID"], i["prob"], d.get("assignee", u["full_name"]), d.get("note", "")) for i in items]); c.commit()
    return {"n": len(items)}

@app.post("/api/campaign")
def campaign(d: dict, u=Depends(user)):
    lv, n = d.get("level"), max(1, min(int(d.get("limit", 50)), 500))
    if lv not in LV: raise HTTPException(400, "Mức rủi ro không hợp lệ")
    c = db(); lo, hi = LV[lv]
    rows = c.execute("select customerID,prob from customers where prob>? and prob<=? and customerID not in (select customerID from tickets where status!='Hoàn tất') order by prob desc limit ?", (lo, hi, n)).fetchall()
    c.executemany("insert into tickets(customerID,prob,assignee,note) values(?,?,?,?)", [(r[0], r[1], u["full_name"], d.get("note", "")) for r in rows]); c.commit()
    return {"n": len(rows)}

@app.get("/api/settings")
def get_settings(u=Depends(user)): return {"vh": LV["Rất cao"][0], "h": LV["Nguy cơ cao"][0], "m": LV["Trung bình"][0]}

@app.put("/api/settings")
def put_settings(d: dict, u=Depends(user)):
    try: vh, h, m = float(d["vh"]), float(d["h"]), float(d["m"])
    except Exception: raise HTTPException(400, "Giá trị không hợp lệ")
    if not 0 < m < h < vh < 1: raise HTTPException(400, "Cần 0 < Trung bình < Cao < Rất cao < 1")
    c = db(); c.executemany("insert or replace into settings values(?,?)", [("vh", vh), ("h", h), ("m", m)]); c.commit(); apply_thr(vh, h, m); return {"ok": True}

@app.post("/api/password")
def change_pw(d: dict, u=Depends(user)):
    c = db(); r = c.execute("select * from users where username=?", (u["username"],)).fetchone()
    if pw(str(d.get("old", "")), r["salt"]) != r["hash"]: raise HTTPException(400, "Mật khẩu hiện tại không đúng")
    if len(str(d.get("new", ""))) < 6: raise HTTPException(400, "Mật khẩu mới tối thiểu 6 ký tự")
    s = secrets.token_hex(8); c.execute("update users set salt=?, hash=? where username=?", (s, pw(d["new"], s), u["username"])); c.commit(); return {"ok": True}

@app.get("/api/users")
def users(u=Depends(user)): return [dict(r) for r in db().execute("select username,full_name,role from users")]

@app.delete("/api/users/{name}")
def del_user(name: str, u=Depends(user)):
    if name in ("admin", u["username"]): raise HTTPException(400, "Không thể xóa tài khoản này")
    c = db(); c.execute("delete from users where username=?", (name,)); c.commit(); return {"ok": True}

app.mount("/", StaticFiles(directory=BASE.parent/"frontend", html=True), name="web")