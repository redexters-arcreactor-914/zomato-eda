"""Builds web/data/*.json from restaurants_final.csv.

Run from anywhere:  python web/tools/build_data.py
Needs: pandas, scikit-learn

- restaurants.json : the columns the site shows + the tags used by the recommender
- model.json       : the tuned HistGradientBoosting model of notebook 04, exported tree by tree
- check.json       : a few outputs of the real python code, used by tests/parity.mjs
"""
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import mean_squared_error
from sklearn.metrics.pairwise import linear_kernel
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import MultiLabelBinarizer

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web" / "data"

# best params found by RandomizedSearchCV in notebook 04
PARAMS = dict(min_samples_leaf=10, max_leaf_nodes=63, max_iter=200, learning_rate=0.03,
              l2_regularization=0.0, random_state=42)

rest = pd.read_csv(ROOT / "restaurants_final.csv")


def dump(name, obj):
    path = OUT / name
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{name:18s} {path.stat().st_size / 1024:.0f} KB")


def to_list(s):
    return [x.strip() for x in str(s).split(",") if x.strip()]


def fix_name(s):
    """Python's .title() left things like Brahmin'S and 5Th -> Brahmin's and 5th."""
    s = re.sub(r"(?<=\w)(['’])([A-Z])(?=\b)", lambda m: m[1] + m[2].lower(), s)
    return re.sub(r"(\d)(St|Nd|Rd|Th)\b", lambda m: m[1] + m[2].lower(), s)


# ---------------------------------------------------------------- restaurants
def index(series):
    vocab = sorted({x for s in series for x in to_list(s)})
    pos = {v: i for i, v in enumerate(vocab)}
    return vocab, [[pos[x] for x in to_list(s)] for s in series]


loc_vocab = sorted(rest["location"].unique())
loc_pos = {v: i for i, v in enumerate(loc_vocab)}
cuisines, cui_ix = index(rest["cuisines"])
types, type_ix = index(rest["rest_type"])
meals, meal_ix = index(rest["meal_types"])

rows = []
for i, r in enumerate(rest.itertuples()):
    rows.append([
        fix_name(r.name), loc_pos[r.location], type_ix[i], cui_ix[i], meal_ix[i],
        int(r.cost_for_two), r.rate if r.is_rated else r.predicted_rate, int(r.votes),
        int(r.online_order), int(r.book_table), int(r.is_rated), r.quality_score, r.address,
    ])
dump("restaurants.json", dict(
    fields=["name", "loc", "types", "cuisines", "meals", "cost", "rate", "votes",
            "online", "table", "rated", "quality", "address"],
    locations=loc_vocab, cuisines=cuisines, types=types, meals=meals, rows=rows,
))


# ---------------------------------------------------------------------- model
def multi_hot(series, prefix, min_count=1):
    mlb = MultiLabelBinarizer()
    arr = mlb.fit_transform(series.apply(to_list))
    out = pd.DataFrame(arr, columns=[prefix + c for c in mlb.classes_], index=series.index)
    return out[out.columns[out.sum() >= min_count]]


loc_counts = rest["location"].value_counts()
loc_clean = rest["location"].where(rest["location"].map(loc_counts) >= 20, "Other")
base = ["online_order", "book_table", "is_chain", "log_cost", "price_level", "num_cuisines",
        "num_meal_types", "chain_size", "loc_rest_count", "loc_avg_cost"]
X_all = pd.concat([
    rest[base],
    multi_hot(rest["cuisines"], "cuisine_", 20),
    multi_hot(rest["rest_type"], "rtype_", 20),
    multi_hot(rest["meal_types"], "meal_"),
    pd.get_dummies(loc_clean, prefix="loc").astype(int),
], axis=1)

rated = rest["is_rated"] == 1
X, y = X_all[rated], rest.loc[rated, "rate"]
Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=42)
rmse = mean_squared_error(yte, HistGradientBoostingRegressor(**PARAMS).fit(Xtr, ytr).predict(Xte)) ** 0.5
print(f"test RMSE {rmse:.4f} (notebook 04: 0.3412)")

model = HistGradientBoostingRegressor(**PARAMS).fit(X, y)
trees = []
for (tree,) in model._predictors:
    n = tree.nodes
    # one flat list per tree: feature (-1 = leaf), threshold or leaf value, left, right
    trees.append([
        [-1 if leaf else int(f) for f, leaf in zip(n["feature_idx"], n["is_leaf"])],
        [round(float(v), 6) if leaf else float(t)
         for v, t, leaf in zip(n["value"], n["num_threshold"], n["is_leaf"])],
        n["left"].tolist(), n["right"].tolist(),
    ])
loc_stats = rest.groupby("location").agg(n=("name", "size"), avg=("loc_avg_cost", "first"))
dump("model.json", dict(
    baseline=float(np.ravel(model._baseline_prediction)[0]), features=list(X.columns), trees=trees,
    locStats={k: [int(v.n), float(v.avg)] for k, v in loc_stats.iterrows()},
    rmse=round(rmse, 3),
    # sorted ratings of all rated places, every percentile, to say "higher than x%"
    percentiles=[round(float(q), 2) for q in np.percentile(y, range(101))],
))

# --------------------------------------------------------------- parity check
tfidf = TfidfVectorizer(token_pattern=r"[^ ]+")
M = tfidf.fit_transform(rest["tags"])
q = rest["quality_score"]
qn = (q - q.min()) / (q.max() - q.min())


def top(score, mask, n=8):
    d = pd.DataFrame(dict(s=score, name=rest["name"]))[mask]
    d = d.sort_values("s", ascending=False, kind="stable").drop_duplicates("name")
    return [round(float(s), 6) for s in d["s"].head(n)]


similar = {}
for name in ["Truffles", "Vidyarthi Bhavan", "Toit", "Meghana Foods"]:
    ix = rest[rest["name"] == name].sort_values("votes", ascending=False).index[0]
    sim = linear_kernel(M[ix], M).ravel()
    similar[int(ix)] = top(0.7 * sim + 0.3 * qn, (rest["name"] != name) & (sim >= 0.3))

queries = []
for cs, loc, cost in [(["Italian", "Pizza"], "Indiranagar", 1000), (["Biryani"], None, 600),
                      (["South Indian"], "Jayanagar", 300)]:
    toks = [c.lower().replace(" ", "_") for c in cs] + (["loc_" + loc.lower()] if loc else [])
    sim = linear_kernel(tfidf.transform([" ".join(toks)]), M).ravel()
    mask = (sim > 0) & (rest["cost_for_two"] <= cost)
    if loc:
        mask &= rest["location"] == loc
    queries.append(dict(cuisines=cs, location=loc, maxCost=cost, scores=top(0.6 * sim + 0.4 * qn, mask)))

pick = X_all.sample(40, random_state=1).index
dump("check.json", dict(similar=similar, queries=queries,
     predict=[[int(i), round(float(p), 5)] for i, p in zip(pick, model.predict(X_all.loc[pick]))]))
