"""Render browser-ready figures from the project's saved CSVs.

Run from the repository after exporting the evaluation artifacts.
Requires Matplotlib and pandas.
"""
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import PercentFormatter
import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web/static/evidence"
MANIFEST = ROOT / "artifacts/web/manifest.json"
PAPER, INK, MUTED, GRID = "#f5f8f7", "#18332d", "#405a53", "#d5dfdb"
PALETTE = ("#2868a1", "#79529e", "#087a64", "#ab6327")

plt.rcParams.update({
    "figure.facecolor": PAPER,
    "axes.facecolor": "#ffffff",
    "font.family": "DejaVu Sans",
    "font.size": 11.5,
    "axes.labelcolor": MUTED,
    "xtick.color": MUTED,
    "ytick.color": MUTED,
    "axes.edgecolor": GRID,
    "savefig.facecolor": PAPER,
})


def save(fig, filename):
    fig.savefig(OUT / filename, dpi=140)
    plt.close(fig)


def trim_axes(ax):
    ax.spines[["top", "right", "left"]].set_visible(False)
    ax.tick_params(length=0)
    ax.set_axisbelow(True)


def training_figure():
    data = pd.read_csv(ROOT / "artifacts/training.csv")
    names = {
        "H1 base": "H1 · M1",
        "H1 gap": "H1 · M2",
        "H1 decay": "H1 · M3",
        "H2 LightGCN-Text": "H2",
    }
    fig, axes = plt.subplots(2, 2, figsize=(8.6, 5.2), sharey=True, layout="constrained")
    fig.suptitle("NDCG trên tập xác thực", color=INK, fontsize=19, weight="bold", x=.055, ha="left")
    ymax = max(.05, data["val_ndcg"].max() * 1.13)
    for ax, (key, label), color in zip(axes.flat, names.items(), PALETTE):
        log = data[data["model"] == key].sort_values("epoch")
        peak = log.loc[log["val_ndcg"].idxmax()]
        ax.plot(log["epoch"], log["val_ndcg"], color=color, lw=2.8, marker="o", ms=3.6)
        ax.scatter([peak["epoch"]], [peak["val_ndcg"]], color=color, s=72,
                   edgecolors="#ffffff", linewidth=1.1, zorder=3)
        ax.set_title(f"{label}   ·   Tốt nhất {peak['val_ndcg']:.4f}".replace(".", ",", 1),
                     loc="left", color=INK, fontsize=12.5, pad=8)
        ax.set_ylim(0, ymax)
        ax.set_xlim(.5, log["epoch"].max() + .5)
        ax.set_xticks(sorted({1, int(peak["epoch"]), int(log["epoch"].max())}))
        ax.set_xlabel("Vòng huấn luyện", fontsize=10)
        ax.grid(axis="y", color=GRID, linewidth=.8)
        trim_axes(ax)
    save(fig, "training-validation.png")


def evaluation_figure():
    data = pd.read_csv(ROOT / "artifacts/web/metrics.csv")
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    h1 = {"base": "m1", "gap": "m2", "decay": "m3"}[manifest["audit"]["gru_selected"]]
    models = [h1, "h2", "h3", "content"]
    labels = ["H1", "H2", "H3", "Đối chứng"]
    protocols = {"full_catalog": "Toàn bộ danh mục", "sampled100": "100 ứng viên"}
    all_cases = data[data["cohort"] == "all"].set_index(["protocol", "model"])
    chart_data = [all_cases.loc[[(protocol, model) for model in models]] for protocol in protocols]
    upper = max(rows["recall10"].max() for rows in chart_data) * 1.18
    fig, axes = plt.subplots(2, 1, figsize=(8.6, 5.2), sharex=True, layout="constrained")
    fig.suptitle("Tỷ lệ tìm trúng Top 10", color=INK, fontsize=19, weight="bold", x=.055, ha="left")
    for ax, scope, rows in zip(axes, protocols.values(), chart_data):
        bars = ax.barh(labels, rows["recall10"], color=PALETTE, height=.48)
        ax.bar_label(bars, labels=[f"{hit}/{users}" for hit, users in zip(rows["hits10"], rows["users"])],
                     padding=7, color=INK, fontsize=11, weight="bold")
        ax.invert_yaxis()
        ax.set_title(scope, loc="left", color=INK, fontsize=13, pad=8, weight="bold")
        ax.set_xlim(0, upper)
        ax.xaxis.set_major_formatter(PercentFormatter(xmax=1, decimals=0))
        ax.grid(axis="x", color=GRID, linewidth=.8)
        trim_axes(ax)
    save(fig, "recall-comparison.png")


def h3_figure():
    data = pd.read_csv(ROOT / "artifacts/h3_selection.csv")
    weights = json.loads(MANIFEST.read_text(encoding="utf-8"))["audit"]["h3_weights"]
    chosen = data[[f"{key}_weight" for key in weights]].sub(
        {f"{key}_weight": value for key, value in weights.items()}
    ).abs().max(axis=1) < 1e-9
    labels = [f"{row.h1_weight:.0%} / {row.h2_weight:.0%} / {row.popularity_weight:.0%}"
              for row in data.itertuples()]
    fig, ax = plt.subplots(figsize=(8.6, 4.45), layout="constrained")
    fig.suptitle("H3 · NDCG theo bộ trọng số", color=INK, fontsize=19, weight="bold", x=.055, ha="left")
    ax.set_title("Trọng số H1 / H2 / Độ phổ biến", loc="left", color=MUTED, fontsize=11)
    bars = ax.barh(labels, data["val_ndcg"], height=.65,
                   color=[PALETTE[2] if picked else "#849eaa" for picked in chosen])
    ax.bar_label(bars, labels=[f"{score:.4f}" + ("  ·  Được chọn" if picked else "")
                              for score, picked in zip(data["val_ndcg"], chosen)],
                 padding=8, color=INK, fontsize=10)
    ax.invert_yaxis()
    ax.set_xlim(0, data["val_ndcg"].max() * 1.45)
    ax.grid(axis="x", color=GRID, linewidth=.8)
    trim_axes(ax)
    save(fig, "h3-validation.png")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    training_figure()
    evaluation_figure()
    h3_figure()
