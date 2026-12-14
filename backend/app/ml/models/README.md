# Trained ML Models

Binary model files (`*.joblib`) in this directory are excluded from Git via `.gitignore`.

## How to Regenerate

From `backend/` (with the virtual environment active):

```bash
# 1. Prepare normalized datasets under ../data/raw/
python -m scripts.prepare_datasets

# 2. Train the URL classifier and message classifier
python -m app.ml.train
```

Outputs generated here:
- `url_model.joblib` — scikit-learn URL threat classifier
- `message_model.joblib` — scikit-learn TF-IDF + Logistic Regression text classifier
- `metrics.json` — accuracy, precision, recall, F1, confusion matrices, top feature importances, row counts, `data_source` (`"real"` or `"synthetic"`), dataset names, and training timestamp

If `data/raw/urls.csv` or `data/raw/messages.csv` is absent, `python -m app.ml.train` falls back to a tiny `.example.test` synthetic dataset and marks `data_source: "synthetic"` with a prominent warning.
