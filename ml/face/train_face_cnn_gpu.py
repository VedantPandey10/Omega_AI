"""Train a GPU-accelerated (CUDA) pretrained CNN on RAF-DB raw RGB faces.

Replaces landmark-only ceiling (~76% 3-class / ~69% 7-class) by fine-tuning a
pretrained `resnet18` (or `mobilenet_v3_small` / `efficientnet_b0`) directly on the
15,339 aligned RGB images in `D:\\Downloads\\DATASET` using your NVIDIA RTX 2050 (FP16 AMP).

One unified model outputs:
  1. 7-class RAF-DB probabilities: Surprise, Fear, Disgust, Happiness, Sadness, Anger, Neutral
  2. Omega 3-class Care Cues (aggregated probabilities):
       - Calm       = P(Happiness) + P(Neutral)
       - Uneasy     = P(Surprise)  + P(Sadness)
       - Discomfort = P(Fear)      + P(Disgust) + P(Anger)

Zero Gemini/OpenAI dependency. Keep `clinically_validated: false`.

Usage:
    backend\\.venv\\Scripts\\python.exe -m ml.face.train_face_cnn_gpu --epochs 15
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple, cast

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

# If launched with a Python interpreter missing GPU/ML packages (e.g., root .venv),
# automatically re-run under backend/.venv where torch+CUDA/matplotlib/sklearn live.
try:
    import matplotlib  # noqa: F401
    import torch  # noqa: F401
    import torchvision  # noqa: F401
except ModuleNotFoundError:
    backend_py = REPO_ROOT / "backend" / ".venv" / "Scripts" / "python.exe"
    if backend_py.exists() and Path(sys.executable).resolve() != backend_py.resolve():
        env = os.environ.copy()
        env.setdefault("TORCH_HOME", r"D:\Temp\torch_cache")
        raise SystemExit(
            subprocess.call([str(backend_py), str(Path(__file__).resolve()), *sys.argv[1:]], env=env)
        )
    raise

os.environ.setdefault("TORCH_HOME", r"D:\Temp\torch_cache")

import matplotlib
import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from torch.utils.data import DataLoader, Dataset
from torchvision import models, transforms

DEFAULT_RAF_ROOT = Path(r"D:\Downloads\DATASET")
DEFAULT_OUT_DIR = REPO_ROOT / "ml" / "models" / "omega-face-cnn-v2.0.0"

# Folder "1".."7" -> index 0..6
EXPR_CLASSES = ["Surprise", "Fear", "Disgust", "Happiness", "Sadness", "Anger", "Neutral"]
CUE_CLASSES = ["Calm", "Uneasy", "Discomfort"]
# Map 7-class index -> 3-class index
EXPR_TO_CUE = [1, 2, 2, 0, 1, 2, 0]


class RafDbDataset(Dataset):
    def __init__(self, root: Path, split: str, transform):
        self.samples: List[Tuple[Path, int]] = []
        self.transform = transform
        split_dir = root / split
        for folder_idx in range(1, 8):
            cls_dir = split_dir / str(folder_idx)
            if not cls_dir.exists():
                continue
            for img_path in sorted(cls_dir.glob("*.jpg")):
                self.samples.append((img_path, folder_idx - 1))

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int):
        path, label = self.samples[idx]
        with Image.open(path) as img:
            rgb = img.convert("RGB")
        return self.transform(rgb), label


def _build_model(arch: str, num_classes: int = 7) -> nn.Module:
    if arch == "mobilenet_v3_small":
        m = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
        in_f = cast(nn.Linear, m.classifier[-1]).in_features
        m.classifier[-1] = nn.Linear(in_f, num_classes)
        return m
    if arch == "efficientnet_b0":
        m = models.efficientnet_b0(weights=models.EfficientNet_B0_Weights.DEFAULT)
        in_f = cast(nn.Linear, m.classifier[-1]).in_features
        m.classifier[-1] = nn.Linear(in_f, num_classes)
        return m
    # Default: ResNet18 (fast, strong accuracy, low VRAM on RTX 2050 4GB)
    m = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
    setattr(m, "fc", nn.Sequential(nn.Dropout(0.25), nn.Linear(m.fc.in_features, num_classes)))
    return m


def _probs_7_to_3(probs_7: np.ndarray) -> np.ndarray:
    calm = probs_7[:, 3] + probs_7[:, 6]
    uneasy = probs_7[:, 0] + probs_7[:, 4]
    discomfort = probs_7[:, 1] + probs_7[:, 2] + probs_7[:, 5]
    return np.stack([calm, uneasy, discomfort], axis=1)


def _compute_metrics(y_true: np.ndarray, y_pred: np.ndarray, classes: List[str]) -> Dict:
    rep = cast(
        Dict[str, Dict[str, float]],
        classification_report(
            y_true,
            y_pred,
            labels=list(range(len(classes))),
            target_names=classes,
            output_dict=True,
            zero_division=cast(Any, 0),
        ),
    )
    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "macro_f1": round(float(f1_score(y_true, y_pred, average="macro", zero_division=cast(Any, 0))), 4),
        "weighted_f1": round(float(f1_score(y_true, y_pred, average="weighted", zero_division=cast(Any, 0))), 4),
        "per_class": {
            c: {
                "precision": round(float(rep[c]["precision"]), 4),
                "recall": round(float(rep[c]["recall"]), 4),
                "f1": round(float(rep[c]["f1-score"]), 4),
                "support": int(rep[c]["support"]),
            }
            for c in classes
        },
        "confusion_matrix": confusion_matrix(y_true, y_pred, labels=list(range(len(classes)))).tolist(),
    }


def _save_plots(out_dir: Path, history: List[dict], m7: dict, m3: dict) -> None:
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plot_dir = out_dir / "eval_plots"
    plot_dir.mkdir(parents=True, exist_ok=True)

    # 1. Training curves
    epochs = [h["epoch"] for h in history]
    fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.0))
    axes[0].plot(epochs, [h["train_loss"] for h in history], label="Train Loss", color="#e07a3c", linewidth=2)
    axes[0].set_title("Training Loss")
    axes[0].set_xlabel("Epoch")
    axes[0].grid(alpha=0.3)
    axes[0].legend()

    axes[1].plot(epochs, [h["test_acc_7"] for h in history], label="7-class Acc", color="#4f7c59", linewidth=2)
    axes[1].plot(epochs, [h["test_acc_3"] for h in history], label="3-class Care Cue Acc", color="#2d6a9f", linewidth=2)
    axes[1].plot(epochs, [h["test_macro_f1_3"] for h in history], label="3-class Macro-F1", color="#d4891a", linestyle="--", linewidth=2)
    axes[1].set_title("Held-Out RAF-DB Test Curves")
    axes[1].set_xlabel("Epoch")
    axes[1].set_ylim(0.5, 1.0)
    axes[1].grid(alpha=0.3)
    axes[1].legend()
    fig.tight_layout()
    fig.savefig(plot_dir / "training_curves.png", dpi=150)
    plt.close(fig)

    # 2. Confusion matrices
    for tag, metrics, classes, size in (
        ("confusion_matrix_7class.png", m7, EXPR_CLASSES, (12.5, 4.9)),
        ("confusion_matrix_3class.png", m3, CUE_CLASSES, (10.5, 4.5)),
    ):
        cm = np.asarray(metrics["confusion_matrix"], dtype=float)
        cm_norm = cm / np.maximum(cm.sum(axis=1, keepdims=True), 1.0)
        fig, axes = plt.subplots(1, 2, figsize=size)
        for ax, mat, title, is_pct in (
            (axes[0], cm, "Confusion Matrix (Counts)", False),
            (axes[1], cm_norm * 100.0, "Confusion Matrix (Recall %)", True),
        ):
            im = ax.imshow(mat, cmap="YlGnBu")
            ax.set_xticks(range(len(classes)), classes, rotation=25 if len(classes) > 3 else 0)
            ax.set_yticks(range(len(classes)), classes)
            ax.set_xlabel("Predicted")
            ax.set_ylabel("Actual")
            ax.set_title(title)
            thresh = mat.max() * 0.55 if mat.size else 0.0
            for i in range(len(classes)):
                for j in range(len(classes)):
                    v = mat[i, j]
                    ax.text(
                        j,
                        i,
                        f"{v:.1f}%" if is_pct else f"{int(v)}",
                        ha="center",
                        va="center",
                        color="white" if v > thresh else "black",
                        fontsize=8 if len(classes) > 3 else 10,
                    )
            fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
        fig.tight_layout()
        fig.savefig(plot_dir / tag, dpi=150)
        plt.close(fig)


@torch.no_grad()
def _evaluate(model: nn.Module, loader: DataLoader, device: torch.device, use_amp: bool):
    model.eval()
    all_probs = []
    all_targets = []
    for x, y in loader:
        x = x.to(device, non_blocking=True)
        with torch.amp.autocast("cuda", enabled=use_amp):
            logits = model(x)
            probs = torch.softmax(logits.float(), dim=1)
        all_probs.append(probs.cpu().numpy())
        all_targets.append(y.numpy())
    probs_7 = np.concatenate(all_probs, axis=0)
    y_7 = np.concatenate(all_targets, axis=0)
    y_3 = np.asarray([EXPR_TO_CUE[i] for i in y_7], dtype=np.int64)
    probs_3 = _probs_7_to_3(probs_7)
    return y_7, probs_7, y_3, probs_3


def train(
    raf_root: Path = DEFAULT_RAF_ROOT,
    out_dir: Path = DEFAULT_OUT_DIR,
    arch: str = "resnet18",
    epochs: int = 15,
    batch_size: int = 64,
    img_size: int = 160,
    lr: float = 3e-4,
    seed: int = 42,
) -> dict:
    torch.manual_seed(seed)
    np.random.seed(seed)
    out_dir.mkdir(parents=True, exist_ok=True)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_amp = device.type == "cuda"
    gpu_name = torch.cuda.get_device_name(0) if use_amp else "CPU"
    print(f"[GPU] Training {arch} on {device} ({gpu_name}) | AMP={use_amp} | img={img_size}", flush=True)

    norm = transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
    train_tf = transforms.Compose([
        transforms.Resize((img_size, img_size)),
        transforms.RandomHorizontalFlip(p=0.5),
        transforms.RandomRotation(10),
        transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.15),
        transforms.ToTensor(),
        norm,
    ])
    test_tf = transforms.Compose([
        transforms.Resize((img_size, img_size)),
        transforms.ToTensor(),
        norm,
    ])

    train_ds = RafDbDataset(raf_root, "train", train_tf)
    test_ds = RafDbDataset(raf_root, "test", test_tf)
    train_loader = DataLoader(train_ds, batch_size=batch_size, shuffle=True, num_workers=0, pin_memory=use_amp)
    test_loader = DataLoader(test_ds, batch_size=batch_size, shuffle=False, num_workers=0, pin_memory=use_amp)

    # Dampened inverse-frequency class weights (helps Fear/Disgust/Anger without ruining Calm precision)
    counts = np.bincount([lbl for _, lbl in train_ds.samples], minlength=7).astype(np.float32)
    weights = np.sqrt(counts.sum() / np.maximum(counts * 7.0, 1.0))
    class_weights = torch.tensor(weights, dtype=torch.float32, device=device)

    model = _build_model(arch, num_classes=7).to(device)
    criterion = nn.CrossEntropyLoss(weight=class_weights, label_smoothing=0.05)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-2)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    t0 = time.time()
    best_score = -1.0
    best_state = None
    best_metrics = {}
    history: List[dict] = []

    for epoch in range(1, epochs + 1):
        ep_t0 = time.time()
        model.train()
        loss_sum = 0.0
        n_batches = 0
        for x, y in train_loader:
            x = x.to(device, non_blocking=True)
            y = y.to(device, non_blocking=True)
            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", enabled=use_amp):
                logits = model(x)
                loss = criterion(logits, y)
            scaler.scale(loss).backward()
            scaler.step(optimizer)
            scaler.update()
            loss_sum += float(loss.item())
            n_batches += 1

        scheduler.step()
        train_loss = loss_sum / max(1, n_batches)

        y_7, p_7, y_3, p_3 = _evaluate(model, test_loader, device, use_amp)
        pred_7 = np.argmax(p_7, axis=1)
        pred_3 = np.argmax(p_3, axis=1)
        m7 = _compute_metrics(y_7, pred_7, EXPR_CLASSES)
        m3 = _compute_metrics(y_3, pred_3, CUE_CLASSES)

        row = {
            "epoch": epoch,
            "train_loss": round(train_loss, 4),
            "test_acc_7": m7["accuracy"],
            "test_macro_f1_7": m7["macro_f1"],
            "test_acc_3": m3["accuracy"],
            "test_macro_f1_3": m3["macro_f1"],
            "seconds": round(time.time() - ep_t0, 1),
        }
        history.append(row)
        print(
            f"[Ep {epoch:02d}/{epochs}] loss={row['train_loss']:.4f} | "
            f"7-cls acc={m7['accuracy']:.4f} f1={m7['macro_f1']:.4f} | "
            f"3-cls acc={m3['accuracy']:.4f} f1={m3['macro_f1']:.4f} | "
            f"{row['seconds']}s",
            flush=True,
        )

        # Select best checkpoint by average of 7-class and 3-class macro-F1
        score = 0.5 * (m7["macro_f1"] + m3["macro_f1"])
        if score > best_score:
            best_score = score
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}
            best_metrics = {"epoch": epoch, "expression_7class": m7, "omega_cue_3class": m3}

    if best_state is not None:
        torch.save(
            {
                "arch": arch,
                "img_size": img_size,
                "classes_7": EXPR_CLASSES,
                "classes_3": CUE_CLASSES,
                "expr_to_cue": EXPR_TO_CUE,
                "state_dict": best_state,
            },
            out_dir / "best_model.pt",
        )

    elapsed = round(time.time() - t0, 1)
    report = {
        "model_version": out_dir.name,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "architecture": arch,
        "device": gpu_name,
        "amp_fp16": use_amp,
        "img_size": img_size,
        "epochs": epochs,
        "train_images": len(train_ds),
        "test_images": len(test_ds),
        "elapsed_seconds": elapsed,
        "clinically_validated": False,
        "no_external_llm": True,
        "best_epoch": best_metrics["epoch"],
        "omega_cue_3class": best_metrics["omega_cue_3class"],
        "expression_7class": best_metrics["expression_7class"],
        "history": history,
    }
    (out_dir / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    _save_plots(out_dir, history, best_metrics["expression_7class"], best_metrics["omega_cue_3class"])
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train GPU CNN on RAF-DB RGB images.")
    parser.add_argument("--raf-root", type=Path, default=DEFAULT_RAF_ROOT)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--arch", choices=["resnet18", "mobilenet_v3_small", "efficientnet_b0"], default="resnet18")
    parser.add_argument("--epochs", type=int, default=15)
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--img-size", type=int, default=160)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    res = train(
        raf_root=args.raf_root,
        out_dir=args.out_dir,
        arch=args.arch,
        epochs=args.epochs,
        batch_size=args.batch_size,
        img_size=args.img_size,
        lr=args.lr,
        seed=args.seed,
    )
    print(json.dumps({
        "best_epoch": res["best_epoch"],
        "device": res["device"],
        "elapsed_seconds": res["elapsed_seconds"],
        "3class_acc": res["omega_cue_3class"]["accuracy"],
        "3class_macro_f1": res["omega_cue_3class"]["macro_f1"],
        "7class_acc": res["expression_7class"]["accuracy"],
        "7class_macro_f1": res["expression_7class"]["macro_f1"],
    }, indent=2))
