# ChurnGuard AI
1. Tải dataset Telco Customer Churn (Kaggle) -> đặt tại `backend/data/telco.csv`
2. `cd backend && pip install -r requirements.txt && uvicorn main:app --reload`
3. Mở http://localhost:8000  (lần chạy đầu tự huấn luyện model, lưu `model.pkl` + `metrics.json`)
