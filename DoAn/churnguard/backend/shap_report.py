from pathlib import Path
import numpy as np, pandas as pd, shap, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import xgboost as xgb
from xgboost import XGBClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import roc_auc_score

DATA = next(Path("data").glob("*.csv"))
df = pd.read_csv(DATA)
df["TotalCharges"] = pd.to_numeric(df["TotalCharges"], errors="coerce").fillna(0)
y = (df["Churn"] == "Yes").astype(int)
X = pd.get_dummies(df.drop(columns=["customerID", "Churn"]), drop_first=True).astype(float)

Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=.2, stratify=y, random_state=42)
model = XGBClassifier(n_estimators=300, learning_rate=.05, max_depth=4, subsample=.8,
                      colsample_bytree=.8, eval_metric="logloss", random_state=42)
model.fit(Xtr, ytr)
print("ROC-AUC (test):", round(roc_auc_score(yte, model.predict_proba(Xte)[:, 1]), 4))
sv = model.get_booster().predict(xgb.DMatrix(Xte), pred_contribs=True)[:, :-1]

shap.summary_plot(sv, Xte, max_display=15, show=False)
plt.tight_layout(); plt.savefig("shap_summary.png", dpi=200, bbox_inches="tight"); plt.close()

shap.summary_plot(sv, Xte, plot_type="bar", max_display=15, show=False)
plt.tight_layout(); plt.savefig("shap_bar.png", dpi=200, bbox_inches="tight"); plt.close()

imp = pd.Series(np.abs(sv).mean(0), index=Xte.columns).sort_values(ascending=False)
print("\nTop 10 đặc trưng ảnh hưởng nhất:")
print(imp.head(10).round(4).to_string())