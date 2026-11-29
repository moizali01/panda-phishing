#!/usr/bin/env python3
"""Export the frozen dynamic-form detector to a JSON file the Node scorer can load.

One-off: run it against a checkout of AgentShield-SP27 with the reference
Python environment (FormInteraction/requirements.txt). Commit the JSON, never the
.joblib.

Usage:
    python scripts/export_model.py --ref /path/to/AgentShield-SP27/FormInteraction \
        [--model model_output/dynamicForm_model.joblib] [--version v1] \
        [--out models/dynamicForm.v1.json]
"""
import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent


def human_baseline_stats(df, form, tm, ff, n_splits=5):
    """Mean, std and n of the out-of-fold human scores.

    `train_model.human_baseline()` returns only the mean, so this repeats its
    fold loop line for line (same KFold seed, same per-fold medians) to also get
    the spread and the count. The caller checks the mean against the original.
    """
    import numpy as np
    import pandas as pd
    from sklearn.model_selection import KFold

    sub = df[df["form"] == form].reset_index(drop=True)
    feats = [f for f in ff.FEATURES if f in sub.columns]
    X = sub[feats].copy()
    y = sub["is_human"].map({True: 0, False: 1}).astype(int).values
    human_idx = np.where(sub["is_human"].values)[0]
    k = max(2, min(n_splits, len(human_idx)))
    scores = []
    for _, test in KFold(n_splits=k, shuffle=True, random_state=0).split(human_idx):
        test_rows = human_idx[test]
        train = np.ones(len(sub), bool)
        train[test_rows] = False
        med = X[train].median(numeric_only=True)
        pipe = tm.build_pipe()
        pipe.fit(X[train].fillna(med), y[train])
        scores += list(pipe.predict_proba(X.iloc[test_rows].fillna(med))[:, 1])
    s = pd.Series(scores)
    return {"mean": float(s.mean()), "std": float(s.std()), "n": int(len(s)),
            "method": f"{k}-fold out-of-fold over human sessions (train_model.human_baseline)"}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ref", required=True, type=Path,
                    help="AgentShield-SP27/FormInteraction directory")
    ap.add_argument("--model", type=Path, help="joblib bundle (default: <ref>/model_output/dynamicForm_model.joblib)")
    ap.add_argument("--version", default="v1")
    ap.add_argument("--out", type=Path)
    args = ap.parse_args()

    ref = args.ref.resolve()
    sys.path.insert(0, str(ref))
    import joblib
    import formfeatures as ff
    import train_model as tm

    model_path = args.model or ref / "model_output" / "dynamicForm_model.joblib"
    b = joblib.load(model_path)
    form = b["form"]
    scaler = b["pipeline"].named_steps["scale"]
    clf = b["pipeline"].named_steps["clf"]
    assert list(clf.classes_) == [0, 1], "expected class 1 = agent"
    feats = list(b["features"])

    # Same corpus the model was trained on: train_model.main() with no exclusions.
    df = ff.drop_stray(ff.load_corpus(ref / "logs", forms=(form,)), verbose=False)
    n_corpus = int((df["form"] == form).sum())
    if n_corpus != b["n_train"]:
        raise SystemExit(f"corpus has {n_corpus} sessions but model says n_train={b['n_train']}; "
                         "logs do not match the model")

    original_mean = tm.human_baseline(df, form)
    hb = human_baseline_stats(df, form, tm, ff)
    if abs(hb["mean"] - original_mean) > 1e-12:
        raise SystemExit(f"baseline mismatch: {hb['mean']} vs human_baseline() {original_mean}")

    out = {
        "experiment": "dynamic_form",
        "form": form,
        "model_version": f"{form}.{args.version}",
        "type": "standardized_logistic_regression",
        "features": feats,
        "scaler_mean": [float(v) for v in scaler.mean_],
        "scaler_scale": [float(v) for v in scaler.scale_],
        "coef": [float(v) for v in clf.coef_[0]],
        "intercept": float(clf.intercept_[0]),
        "medians": {f: float(b["medians"][f]) for f in feats},
        "train_agents": list(b["train_agents"]),
        "n_train": int(b["n_train"]),
        "cv_auc": float(b["cv_auc"]),
        "human_baseline": hb,
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "AgentShield-SP27/FormInteraction/model_output/" + model_path.name,
    }
    out_path = args.out or REPO / "models" / f"{form}.{args.version}.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, indent=2) + "\n")
    print(f"\nwrote {out_path}  ({len(feats)} features, n_train={out['n_train']}, "
          f"cv_auc={out['cv_auc']:.3f}, human baseline {hb['mean']:.3f} ± {hb['std']:.3f}, n={hb['n']})")


if __name__ == "__main__":
    main()
