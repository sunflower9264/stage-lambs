#!/usr/bin/env python3
"""Deterministic art asset processor for STAGE LAMBS / 戏羊羊 (1930s Fleischer/Broadway style).

Subcommands:
  cutout       Remove solid chroma-key background with border flood-fill, internal loop
               cleanup, alpha feathering, and 2px morphological edge despill/defringe.
  slice-sheet  Slice a uniform grid sprite sheet, cut out each cell, align frames with
               shared scale, pack into an RGBA WebP sheet, emit JSON metadata, and
               render a dark-slate (#1c222e) verification contact sheet.
  resize-webp  Crop/resize backgrounds, frames, UI panels, or PNG app icons cleanly
               with optional chroma-key cutout.
  verify       Audit images or directories for leftover opaque key-color pixels,
               white die-cut sticker borders, clipped edges, dimensions, and sizes.
  self-test    Run synthetic end-to-end tests proving clean cutout + defect detection.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

VERIFICATION_BG = (0x1C, 0x22, 0x2E)  # #1c222e
CROSSHAIR_COLOR = (56, 184, 168, 130)  # mint-teal guide
BASELINE_COLOR = (255, 216, 117, 150)  # spotlight amber guide
CELL_BORDER_COLOR = (201, 155, 66, 95)  # antique brass guide
DEFAULT_KEY_HEXES = ("00FF00", "FF00FF")


def parse_hex_color(value: str) -> Tuple[int, int, int]:
    cleaned = value.strip().lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected 6-digit hex color, got '{value}'")
    return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def rgb_to_hex(rgb: Sequence[int]) -> str:
    return f"#{int(rgb[0]):02X}{int(rgb[1]):02X}{int(rgb[2]):02X}"


def classify_key_kind(key_rgb: Tuple[int, int, int]) -> str:
    r, g, b = (int(key_rgb[0]), int(key_rgb[1]), int(key_rgb[2]))
    if g >= 160 and g - max(r, b) >= 80:
        return "green"
    if r >= 160 and b >= 160 and min(r, b) - g >= 80:
        return "magenta"
    if min(r, g, b) >= 225:
        return "white"
    return "solid"


def detect_corner_key_color(rgb_arr: np.ndarray, patch: int = 8) -> Tuple[int, int, int]:
    """Detect solid background color from the median of four corner patches."""
    h, w, _ = rgb_arr.shape
    ps = max(1, min(patch, h // 4 if h >= 4 else 1, w // 4 if w >= 4 else 1))
    samples = np.concatenate(
        [
            rgb_arr[:ps, :ps].reshape(-1, 3),
            rgb_arr[:ps, w - ps :].reshape(-1, 3),
            rgb_arr[h - ps :, :ps].reshape(-1, 3),
            rgb_arr[h - ps :, w - ps :].reshape(-1, 3),
        ],
        axis=0,
    )
    med = np.median(samples, axis=0)
    return (int(round(med[0])), int(round(med[1])), int(round(med[2])))


def compute_chroma_distance(rgb_arr: np.ndarray, key_rgb: Tuple[int, int, int]) -> np.ndarray:
    """Compute Euclidean distance in RGB space as float32."""
    diff = rgb_arr.astype(np.float32) - np.array(key_rgb, dtype=np.float32)
    return np.sqrt(np.sum(diff * diff, axis=2))


def compute_candidate_mask(
    rgb_arr: np.ndarray,
    key_rgb: Tuple[int, int, int],
    key_kind: str,
    tolerance: float,
) -> np.ndarray:
    """Boolean mask of pixels visually matching the background key color."""
    f = rgb_arr.astype(np.float32)
    r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
    dist = compute_chroma_distance(rgb_arr, key_rgb)

    if key_kind == "green":
        green_excess = g - np.maximum(r, b)
        # Match JPEG-ringed neon green without touching mint-teal (#38b8a8) or emerald (#27c993)
        return (dist <= tolerance) | ((green_excess >= 65.0) & (dist <= tolerance * 1.75)) | (green_excess >= 105.0)
    if key_kind == "magenta":
        mag_excess = np.minimum(r, b) - g
        return (dist <= tolerance) | ((mag_excess >= 65.0) & (dist <= tolerance * 1.75)) | (mag_excess >= 105.0)
    return dist <= tolerance


def compute_strict_internal_mask(
    rgb_arr: np.ndarray,
    key_rgb: Tuple[int, int, int],
    key_kind: str,
    tolerance: float,
) -> np.ndarray:
    """Strict mask for enclosed outer loops (arms/handles/gaps) without eating interior art."""
    f = rgb_arr.astype(np.float32)
    r, g, b = f[:, :, 0], f[:, :, 1], f[:, :, 2]
    dist = compute_chroma_distance(rgb_arr, key_rgb)

    if key_kind == "green":
        green_excess = g - np.maximum(r, b)
        return (green_excess >= 110.0) & (g >= 145.0)
    if key_kind == "magenta":
        mag_excess = np.minimum(r, b) - g
        return (mag_excess >= 110.0) & (r >= 145.0) & (b >= 145.0)
    return dist <= max(18.0, tolerance * 0.45)


def _propagate_runs_1d(seed_2d: np.ndarray, cand_2d: np.ndarray) -> np.ndarray:
    """Propagate True values in seed_2d across contiguous True runs of cand_2d along axis=1."""
    h, w = cand_2d.shape
    if h == 0 or w == 0:
        return seed_2d
    out = np.zeros_like(seed_2d, dtype=bool)
    # Fast vectorized segment IDs per row using global flattening with row boundary breaks
    row_starts = np.zeros((h, w), dtype=bool)
    row_starts[:, 0] = True
    breaks = (~cand_2d) | row_starts
    group_ids = np.cumsum(breaks.ravel(), dtype=np.int32)
    seed_flat = seed_2d.ravel() & cand_2d.ravel()
    if not np.any(seed_flat):
        return out
    max_gid = int(group_ids[-1]) + 1
    hit = np.bincount(group_ids, weights=seed_flat.astype(np.int32), minlength=max_gid) > 0
    out_flat = hit[group_ids] & cand_2d.ravel()
    return out_flat.reshape(h, w)


def flood_fill_from_borders(cand: np.ndarray) -> np.ndarray:
    """Exact 4-connected flood fill of candidate background pixels starting from image edges."""
    h, w = cand.shape
    if h == 0 or w == 0:
        return np.zeros_like(cand, dtype=bool)

    mask = np.zeros((h, w), dtype=bool)
    mask[0, :] = cand[0, :]
    mask[h - 1, :] = cand[h - 1, :]
    mask[:, 0] = cand[:, 0]
    mask[:, w - 1] = cand[:, w - 1]

    if not np.any(mask):
        return mask

    # Alternating vectorized H/V run propagation converges in very few passes
    for _ in range(128):
        prev_count = int(np.count_nonzero(mask))
        mask = _propagate_runs_1d(mask, cand)
        mask = _propagate_runs_1d(mask.T, cand.T).T
        if int(np.count_nonzero(mask)) == prev_count:
            break
    return mask


def _dilate_bool(mask: np.ndarray, radius: int) -> np.ndarray:
    """Morphological square/circular-approx dilation via Pillow C MaxFilter."""
    if radius <= 0:
        return mask
    img = Image.fromarray((mask.astype(np.uint8)) * 255, mode="L")
    for _ in range(radius):
        img = img.filter(ImageFilter.MaxFilter(3))
    return np.asarray(img) > 127


def _erode_bool(mask: np.ndarray, radius: int) -> np.ndarray:
    """Morphological erosion via Pillow C MinFilter."""
    if radius <= 0:
        return mask
    img = Image.fromarray((mask.astype(np.uint8)) * 255, mode="L")
    for _ in range(radius):
        img = img.filter(ImageFilter.MinFilter(3))
    return np.asarray(img) > 127


def _eroded_core_mask(fg: np.ndarray, target_radius: int) -> np.ndarray:
    """Zero-padded morphological erosion up to target_radius, stepping down if emptied."""
    if not np.any(fg) or target_radius <= 0:
        return fg
    pad = target_radius
    padded = np.pad(fg, pad, mode="constant", constant_values=False)
    img = Image.fromarray(padded.astype(np.uint8) * 255, mode="L")
    best = img
    for _ in range(target_radius):
        nxt = img.filter(ImageFilter.MinFilter(3))
        if nxt.getbbox() is None:
            break
        best = nxt
        img = nxt
    return (np.asarray(best) > 127)[pad:-pad, pad:-pad]


def _tile_core_centroid_x(alpha: np.ndarray) -> Optional[float]:
    """Compute eroded-core centroid X in packed cell coordinates, or None if empty."""
    fg = alpha >= 128
    ys, xs = np.where(fg)
    if ys.size == 0:
        return None
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    target_r = max(3, min(x1 - x0, y1 - y0) // 9)
    core = _eroded_core_mask(fg[y0:y1, x0:x1], target_r)
    _, core_xs = np.where(core)
    if core_xs.size == 0:
        return float(xs.mean())
    return float(x0) + float(core_xs.mean())


def compute_sheet_continuity(tiles: Sequence[Image.Image]) -> Dict[str, object]:
    """Measure frame-to-frame silhouette IoU, eroded-core X stability, and static duplicates."""
    n = len(tiles)
    if n == 0:
        return {
            "minConsecutiveIoU": 0.0,
            "avgConsecutiveIoU": 0.0,
            "maxCoreDriftX": 0.0,
            "coreSpanX": 0.0,
            "duplicatePairs": [],
        }

    arrs = [np.asarray(tile.convert("RGBA"), dtype=np.uint8) for tile in tiles]
    masks = [arr[:, :, 3] >= 24 for arr in arrs]
    rgbs = [arr[:, :, :3].astype(np.float32) for arr in arrs]
    core_cxs = [_tile_core_centroid_x(arr[:, :, 3]) for arr in arrs]

    if n == 1:
        pairs: List[Tuple[int, int]] = []
    elif n >= 6:
        pairs = [(i, (i + 1) % n) for i in range(n)]
    else:
        pairs = [(i, i + 1) for i in range(n - 1)]

    ious: List[float] = []
    drifts: List[float] = []
    duplicate_pairs: List[str] = []

    for a, b in pairs:
        union = masks[a] | masks[b]
        union_count = int(np.count_nonzero(union))
        if union_count == 0:
            iou = 1.0
            mean_rgb_diff = 0.0
        else:
            inter_count = int(np.count_nonzero(masks[a] & masks[b]))
            iou = inter_count / float(union_count)
            mean_rgb_diff = float(np.mean(np.abs(rgbs[a][union] - rgbs[b][union])))
        ious.append(iou)
        if iou >= 0.985 and mean_rgb_diff < 14.0:
            duplicate_pairs.append(f"F{a}-F{b}")
        if core_cxs[a] is not None and core_cxs[b] is not None:
            drifts.append(abs(core_cxs[b] - core_cxs[a]))

    valid_cxs = [cx for cx in core_cxs if cx is not None]
    core_span_x = (max(valid_cxs) - min(valid_cxs)) if len(valid_cxs) >= 2 else 0.0
    max_core_drift_x = max(drifts) if drifts else 0.0
    min_iou = min(ious) if ious else 1.0
    avg_iou = (sum(ious) / float(len(ious))) if ious else 1.0

    return {
        "minConsecutiveIoU": round(min_iou, 3),
        "avgConsecutiveIoU": round(avg_iou, 3),
        "maxCoreDriftX": round(max_core_drift_x, 1),
        "coreSpanX": round(core_span_x, 1),
        "duplicatePairs": duplicate_pairs,
    }


def _neighbor_interior_rgb(rgb_arr: np.ndarray, interior_mask: np.ndarray, radius: float = 2.5) -> np.ndarray:
    """Estimate clean nearby foreground RGB using normalized Gaussian smoothing of interior pixels."""
    weights = interior_mask.astype(np.float32)
    w_img = Image.fromarray(np.clip(weights * 255.0, 0, 255).astype(np.uint8), mode="L")
    w_blur = np.asarray(w_img.filter(ImageFilter.GaussianBlur(radius=radius)), dtype=np.float32) / 255.0
    out = rgb_arr.astype(np.float32).copy()
    safe_w = np.maximum(w_blur, 1e-4)
    valid = w_blur > 0.02
    for ch in range(3):
        c_arr = np.clip(rgb_arr[:, :, ch].astype(np.float32) * weights, 0, 255).astype(np.uint8)
        c_blur = np.asarray(
            Image.fromarray(c_arr, mode="L").filter(ImageFilter.GaussianBlur(radius=radius)),
            dtype=np.float32,
        )
        est = c_blur / safe_w
        out[:, :, ch] = np.where(valid, est, out[:, :, ch])
    return np.clip(out, 0, 255)


def cutout_rgba(
    image: Image.Image,
    bg_hex: str = "auto",
    tolerance: float = 62.0,
    feather: float = 1.1,
    despill: int = 2,
    internal_chroma: bool = True,
) -> Tuple[Image.Image, Dict[str, object]]:
    """Remove solid chroma-key background with border flood-fill and morphological edge despill."""
    rgba = image.convert("RGBA")
    arr = np.asarray(rgba, dtype=np.uint8)
    rgb = arr[:, :, :3].copy()
    orig_alpha = arr[:, :, 3]

    if bg_hex.lower() == "auto":
        key_rgb = detect_corner_key_color(rgb)
    else:
        key_rgb = parse_hex_color(bg_hex)
    key_kind = classify_key_kind(key_rgb)

    cand = compute_candidate_mask(rgb, key_rgb, key_kind, tolerance)
    bg_mask = flood_fill_from_borders(cand)

    # Gently clear enclosed outer loops (e.g. arms, handles, bow-tie gaps) matching strict key color
    if internal_chroma:
        strict_inner = compute_strict_internal_mask(rgb, key_rgb, key_kind, tolerance)
        bg_mask = bg_mask | strict_inner

    fg_mask = (~bg_mask) & (orig_alpha > 0)

    # Alpha base with controlled boundary feather so interior ink stays razor crisp
    alpha_f = fg_mask.astype(np.float32) * (orig_alpha.astype(np.float32) / 255.0)
    if feather > 0.0:
        alpha_img = Image.fromarray(np.clip(alpha_f * 255.0, 0, 255).astype(np.uint8), mode="L")
        blurred = np.asarray(alpha_img.filter(ImageFilter.GaussianBlur(radius=feather)), dtype=np.float32) / 255.0
        # Restrict feather strictly to a thin outer edge band; never hollow interior
        edge_band = _dilate_bool(bg_mask, 1) & _dilate_bool(fg_mask, 1)
        alpha_f = np.where(edge_band, blurred, alpha_f)
        # Hard-kill tiny alpha noise directly inside pure bg region
        deep_bg = _erode_bool(bg_mask, 1)
        alpha_f = np.where(deep_bg, 0.0, alpha_f)

    # Morphological despill / defringe on the outer `despill` pixel ring of the foreground
    rgb_out = rgb.astype(np.float32)
    if despill > 0:
        deep_fg = _erode_bool(fg_mask, despill)
        fringe = (alpha_f > 0.01) & (~deep_fg)
        if np.any(fringe):
            r, g, b = rgb_out[:, :, 0], rgb_out[:, :, 1], rgb_out[:, :, 2]
            if key_kind == "green":
                # Neutralize green spill on ink and light edges first
                neutral_cap = np.maximum(r, b) * 0.96 + 4.0
                excess = np.maximum(0.0, g - neutral_cap)
                g_despilled = np.where(fringe & (excess > 0.0), neutral_cap, g)
                rgb_out[:, :, 1] = g_despilled
                # Pull strong leftover green-tinted JPEG fringe pixels toward clean interior color
                tint_strength = np.clip((g - np.maximum(r, b)) / 90.0, 0.0, 1.0)
                if np.any(deep_fg):
                    clean_rgb = _neighbor_interior_rgb(rgb_out, deep_fg, radius=max(2.0, float(despill) + 0.5))
                    blend = np.where(fringe, np.maximum(0.55, tint_strength), 0.0)[:, :, None]
                    # Only replace heavily spilled outer ring pixels (avoid shifting crisp colored edges)
                    spill_mask = fringe & ((g - np.maximum(r, b)) > 18.0)
                    rgb_out = np.where(spill_mask[:, :, None], rgb_out * (1.0 - blend) + clean_rgb * blend, rgb_out)
                # Drop extreme pure-key fringe specks that slipped past flood fill
                hard_speck = fringe & ((rgb[:, :, 1].astype(np.float32) - np.maximum(rgb[:, :, 0], rgb[:, :, 2])) > 75.0)
                alpha_f = np.where(hard_speck, 0.0, alpha_f)
            elif key_kind == "magenta":
                neutral_cap = g * 0.98 + 6.0
                r_despilled = np.where(fringe & (r > neutral_cap) & (b > neutral_cap), np.minimum(r, neutral_cap), r)
                b_despilled = np.where(fringe & (r > neutral_cap) & (b > neutral_cap), np.minimum(b, neutral_cap), b)
                rgb_out[:, :, 0] = r_despilled
                rgb_out[:, :, 2] = b_despilled
                if np.any(deep_fg):
                    clean_rgb = _neighbor_interior_rgb(rgb_out, deep_fg, radius=max(2.0, float(despill) + 0.5))
                    spill_mask = fringe & ((np.minimum(r, b) - g) > 18.0)
                    rgb_out = np.where(spill_mask[:, :, None], clean_rgb, rgb_out)
                hard_speck = fringe & ((np.minimum(rgb[:, :, 0], rgb[:, :, 2]).astype(np.float32) - rgb[:, :, 1]) > 75.0)
                alpha_f = np.where(hard_speck, 0.0, alpha_f)
            else:
                # For solid/white backgrounds, pull outer fringe gently toward deep interior color
                if np.any(deep_fg):
                    clean_rgb = _neighbor_interior_rgb(rgb_out, deep_fg, radius=max(1.8, float(despill)))
                    dist = compute_chroma_distance(rgb, key_rgb)
                    fringe_match = fringe & (dist <= tolerance * 1.4)
                    rgb_out = np.where(fringe_match[:, :, None], clean_rgb, rgb_out)

    # Zero RGB on fully transparent pixels to keep WebP compression clean & halo-free
    alpha_u8 = np.clip(np.round(alpha_f * 255.0), 0, 255).astype(np.uint8)
    rgb_u8 = np.clip(np.round(rgb_out), 0, 255).astype(np.uint8)
    transparent = alpha_u8 == 0
    rgb_u8[transparent] = 0

    out_arr = np.dstack([rgb_u8, alpha_u8])
    out_img = Image.fromarray(out_arr, mode="RGBA")
    info = {
        "detectedBg": rgb_to_hex(key_rgb),
        "keyKind": key_kind,
        "foregroundPixels": int(np.count_nonzero(alpha_u8 > 0)),
        "transparentPixels": int(np.count_nonzero(transparent)),
    }
    return out_img, info


def alpha_bbox(image: Image.Image, alpha_threshold: int = 24) -> Optional[Tuple[int, int, int, int]]:
    alpha = np.asarray(image.convert("RGBA"))[:, :, 3]
    ys, xs = np.where(alpha >= alpha_threshold)
    if ys.size == 0:
        return None
    return (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)


def trim_transparent(image: Image.Image, padding: int = 0) -> Image.Image:
    bbox = alpha_bbox(image, alpha_threshold=16)
    if bbox is None:
        return image
    w, h = image.size
    x0 = max(0, bbox[0] - padding)
    y0 = max(0, bbox[1] - padding)
    x1 = min(w, bbox[2] + padding)
    y1 = min(h, bbox[3] + padding)
    return image.crop((x0, y0, x1, y1))


def parse_cell_size(value: str) -> Tuple[int, int]:
    cleaned = value.lower().strip()
    if "x" in cleaned:
        parts = cleaned.split("x", 1)
        return (int(parts[0]), int(parts[1]))
    s = int(cleaned)
    return (s, s)


def count_leftover_key_pixels(
    arr_rgba: np.ndarray,
    key_hexes: Sequence[str] = DEFAULT_KEY_HEXES,
) -> Dict[str, int]:
    """Count opaque foreground pixels that still match pure chroma-key colors."""
    alpha = arr_rgba[:, :, 3]
    opaque = alpha >= 200
    rgb = arr_rgba[:, :, :3].astype(np.float32)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]

    counts: Dict[str, int] = {}
    for hx in key_hexes:
        krgb = parse_hex_color(hx)
        kind = classify_key_kind(krgb)
        if kind == "green":
            hit = opaque & (g >= 180.0) & ((g - np.maximum(r, b)) >= 95.0)
        elif kind == "magenta":
            hit = opaque & (r >= 180.0) & (b >= 180.0) & ((np.minimum(r, b) - g) >= 95.0)
        else:
            dist = compute_chroma_distance(arr_rgba[:, :, :3], krgb)
            hit = opaque & (dist <= 32.0)
        counts[f"#{hx.upper().lstrip('#')}"] = int(np.count_nonzero(hit))
    return counts


def detect_white_border_ratio(arr_rgba: np.ndarray) -> Tuple[float, int]:
    """Measure ratio of bright neutral white pixels on the outer 2px opaque silhouette ring."""
    alpha = arr_rgba[:, :, 3]
    opaque = alpha >= 180
    trans = alpha < 30
    if not np.any(trans) or not np.any(opaque):
        return (0.0, 0)

    # Outer 2px ring of opaque subject bordering transparency
    ring = opaque & _dilate_bool(trans, 2)
    ring_count = int(np.count_nonzero(ring))
    if ring_count < 16:
        return (0.0, ring_count)

    rgb = arr_rgba[:, :, :3].astype(np.float32)
    cmax = np.max(rgb, axis=2)
    cmin = np.min(rgb, axis=2)
    sat = np.where(cmax > 0, (cmax - cmin) / np.maximum(cmax, 1.0), 0.0)
    luma = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]

    white_ring = ring & (luma >= 225.0) & (sat <= 0.16)
    ratio = float(np.count_nonzero(white_ring)) / float(ring_count)
    return (ratio, ring_count)


def detect_clipped_edges(arr_rgba: np.ndarray, alpha_threshold: int = 128) -> List[str]:
    """Check if an RGBA sprite touches canvas borders (indicates cropping/clipping)."""
    alpha = arr_rgba[:, :, 3]
    trans_ratio = float(np.count_nonzero(alpha < 30)) / float(alpha.size)
    if trans_ratio < 0.02:
        # Full-bleed opaque image (e.g. stage background / app icon)
        return []
    clipped = []
    if np.any(alpha[0, :] >= alpha_threshold):
        clipped.append("top")
    if np.any(alpha[-1, :] >= alpha_threshold):
        clipped.append("bottom")
    if np.any(alpha[:, 0] >= alpha_threshold):
        clipped.append("left")
    if np.any(alpha[:, -1] >= alpha_threshold):
        clipped.append("right")
    return clipped


def audit_image_array(
    arr_rgba: np.ndarray,
    label: str,
    file_bytes: Optional[int] = None,
    key_hexes: Sequence[str] = DEFAULT_KEY_HEXES,
    check_white_border: bool = True,
    white_border_threshold: float = 0.35,
    max_kb: Optional[float] = None,
    expect_size: Optional[Tuple[int, int]] = None,
    skip_clip_check: bool = False,
) -> Dict[str, object]:
    h, w, _ = arr_rgba.shape
    alpha = arr_rgba[:, :, 3]
    has_transparency = bool(np.any(alpha < 245))
    key_counts = count_leftover_key_pixels(arr_rgba, key_hexes)
    total_key_leaks = sum(key_counts.values())
    white_ratio, ring_count = detect_white_border_ratio(arr_rgba) if (check_white_border and has_transparency) else (0.0, 0)
    clipped = [] if skip_clip_check else detect_clipped_edges(arr_rgba)

    issues: List[str] = []
    if total_key_leaks > 0:
        detail = ", ".join(f"{k}:{v}" for k, v in key_counts.items() if v > 0)
        issues.append(f"LEFTOVER_KEY_PIXELS({detail})")
    if check_white_border and has_transparency and white_ratio >= white_border_threshold:
        issues.append(f"WHITE_BORDER_DETECTED({white_ratio * 100:.1f}% of {ring_count} edge px)")
    if clipped:
        issues.append(f"CLIPPED_BORDER({','.join(clipped)})")
    if expect_size is not None and (w, h) != expect_size:
        issues.append(f"BAD_SIZE({w}x{h} != {expect_size[0]}x{expect_size[1]})")
    if max_kb is not None and file_bytes is not None and (file_bytes / 1024.0) > max_kb:
        issues.append(f"OVER_BUDGET({file_bytes / 1024.0:.1f}KiB > {max_kb:.1f}KiB)")

    return {
        "label": label,
        "width": w,
        "height": h,
        "bytes": file_bytes,
        "hasTransparency": has_transparency,
        "leftoverKeyPixels": key_counts,
        "whiteBorderRatio": round(white_ratio, 4),
        "clippedEdges": clipped,
        "issues": issues,
        "ok": len(issues) == 0,
    }


def save_image(img: Image.Image, output_path: Path, fmt: Optional[str] = None, quality: int = 88) -> int:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    resolved_fmt = (fmt or output_path.suffix.lstrip(".")).lower()
    if resolved_fmt == "webp":
        img.save(output_path, format="WEBP", quality=quality, method=6, exact=True)
    elif resolved_fmt == "png":
        img.save(output_path, format="PNG", optimize=True)
    elif resolved_fmt in ("jpg", "jpeg"):
        img.convert("RGB").save(output_path, format="JPEG", quality=quality, optimize=True)
    else:
        raise ValueError(f"Unsupported output format: {resolved_fmt}")
    return output_path.stat().st_size


def render_contact_sheet(
    cells: List[Image.Image],
    cols: int,
    rows: int,
    cell_w: int,
    cell_h: int,
    padding: int,
    align: str,
    frame_issues: List[List[str]],
    output_path: Path,
    continuity: Optional[Dict[str, object]] = None,
) -> Path:
    """Render a #1c222e dark-slate QA contact sheet with crosshair centerlines."""
    gap = 12
    header_h = 42 if continuity is not None else 28
    canvas_w = cols * cell_w + (cols + 1) * gap
    canvas_h = header_h + rows * cell_h + (rows + 1) * gap
    sheet = Image.new("RGBA", (canvas_w, canvas_h), (*VERIFICATION_BG, 255))
    draw = ImageDraw.Draw(sheet, "RGBA")

    draw.text(
        (gap, 6 if continuity is not None else 8),
        f"QA CONTACT SHEET ({cols}x{rows}, {cell_w}x{cell_h}, align={align}) on #1c222e",
        fill=(245, 234, 209, 230),
    )
    if continuity is not None:
        cont_text = (
            f"minIoU={continuity['minConsecutiveIoU']:.3f}  "
            f"avgIoU={continuity['avgConsecutiveIoU']:.3f}  "
            f"maxCoreDX={continuity['maxCoreDriftX']:.1f}  "
            f"spanX={continuity['coreSpanX']:.1f}"
        )
        dup_pairs = continuity.get("duplicatePairs") or []
        if dup_pairs:
            cont_text += f"  dup={','.join(dup_pairs)}"
        draw.text((gap, 22), cont_text, fill=(140, 214, 200, 230))

    for idx, tile in enumerate(cells):
        c = idx % cols
        r = idx // cols
        ox = gap + c * (cell_w + gap)
        oy = header_h + gap + r * (cell_h + gap)

        draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], outline=CELL_BORDER_COLOR, width=1)
        cx = ox + cell_w // 2
        cy = oy + cell_h // 2
        draw.line([(cx, oy), (cx, oy + cell_h - 1)], fill=CROSSHAIR_COLOR, width=1)
        draw.line([(ox, cy), (ox + cell_w - 1, cy)], fill=CROSSHAIR_COLOR, width=1)
        if align in ("bottom-center", "anchor-stabilize"):
            by = oy + cell_h - padding
            draw.line([(ox + 6, by), (ox + cell_w - 6, by)], fill=BASELINE_COLOR, width=1)

        sheet.alpha_composite(tile, dest=(ox, oy))

        issues = frame_issues[idx]
        badge_bg = (201, 36, 52, 220) if issues else (27, 20, 17, 190)
        badge_text = f"F{idx}!" if issues else f"F{idx}"
        draw.rectangle([ox + 4, oy + 4, ox + 36, oy + 20], fill=badge_bg)
        draw.text((ox + 8, oy + 6), badge_text, fill=(255, 255, 255, 245))

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if output_path.suffix.lower() == ".webp":
        sheet.save(output_path, format="WEBP", quality=92, method=6)
    else:
        sheet.convert("RGB").save(output_path, format="PNG", optimize=True)
    return output_path


def cmd_cutout(args: argparse.Namespace) -> int:
    src = Path(args.input)
    if not src.exists():
        print(f"ERROR: input not found: {src}", file=sys.stderr)
        return 1
    img = Image.open(src)
    out_img, info = cutout_rgba(
        img,
        bg_hex=args.bg,
        tolerance=args.tolerance,
        feather=args.feather,
        despill=args.despill,
        internal_chroma=not args.no_internal_chroma,
    )
    if args.trim:
        out_img = trim_transparent(out_img, padding=args.padding)
    out_path = Path(args.output)
    size_bytes = save_image(out_img, out_path, fmt=args.format, quality=args.quality)
    print(
        f"cutout OK: {src.name} -> {out_path} "
        f"({out_img.width}x{out_img.height}, {size_bytes / 1024:.1f} KiB, "
        f"key={info['detectedBg']}/{info['keyKind']})"
    )
    return 0


def _pick_auto_seam(counts: np.ndarray, nom: int, lo: int, hi: int) -> int:
    """Pick a clean cut line within [lo, hi]: midpoint of longest 0-fg run, else min-fg closest to nom."""
    if lo > hi:
        return max(1, min(len(counts) - 1, nom))
    window = counts[lo : hi + 1]
    zero_offsets = np.where(window == 0)[0]
    if zero_offsets.size > 0:
        best_len = -1
        best_dist = 10**9
        best_mid = nom
        run_start = int(zero_offsets[0])
        prev = run_start
        for off in zero_offsets[1:]:
            cur = int(off)
            if cur != prev + 1:
                run_len = prev - run_start + 1
                mid = lo + (run_start + prev) // 2
                dist = abs(mid - nom)
                if run_len > best_len or (run_len == best_len and dist < best_dist):
                    best_len, best_dist, best_mid = run_len, dist, mid
                run_start = cur
            prev = cur
        run_len = prev - run_start + 1
        mid = lo + (run_start + prev) // 2
        dist = abs(mid - nom)
        if run_len > best_len or (run_len == best_len and dist < best_dist):
            best_mid = mid
        return best_mid

    best_idx = lo
    best_key = (int(counts[lo]), abs(lo - nom))
    for i in range(lo + 1, hi + 1):
        key = (int(counts[i]), abs(i - nom))
        if key < best_key:
            best_key = key
            best_idx = i
    return best_idx


def find_auto_seams(
    raw_rgb: np.ndarray,
    key_rgb: Tuple[int, int, int],
    key_kind: str,
    tolerance: float,
    cols: int,
    rows: int,
) -> Tuple[List[int], List[int]]:
    """Find grid seam cuts that snap into pure-background gaps near nominal uniform boundaries."""
    raw_h, raw_w = raw_rgb.shape[:2]
    fg = ~compute_candidate_mask(raw_rgb, key_rgb, key_kind, tolerance)
    row_fg = fg.sum(axis=1)
    col_fg = fg.sum(axis=0)

    search_ry = max(4, int(round((raw_h / float(rows)) * 0.08)))
    y_cuts: List[int] = [0]
    for r in range(1, rows):
        nom = int(round(r * raw_h / float(rows)))
        lo = max(y_cuts[-1] + 1, max(1, nom - search_ry))
        hi = min(raw_h - 1, nom + search_ry)
        y_cuts.append(_pick_auto_seam(row_fg, nom, lo, hi))
    y_cuts.append(raw_h)

    search_rx = max(4, int(round((raw_w / float(cols)) * 0.08)))
    x_cuts: List[int] = [0]
    for c in range(1, cols):
        nom = int(round(c * raw_w / float(cols)))
        lo = max(x_cuts[-1] + 1, max(1, nom - search_rx))
        hi = min(raw_w - 1, nom + search_rx)
        x_cuts.append(_pick_auto_seam(col_fg, nom, lo, hi))
    x_cuts.append(raw_w)

    return x_cuts, y_cuts


def cmd_slice_sheet(args: argparse.Namespace) -> int:
    src = Path(args.input)
    if not src.exists():
        print(f"ERROR: input not found: {src}", file=sys.stderr)
        return 1

    cols = int(args.cols)
    rows = int(args.rows)
    cell_w, cell_h = parse_cell_size(args.cell_size)
    padding = int(args.padding)
    align = args.align
    seam = int(args.trim_seam)

    raw = Image.open(src).convert("RGBA")
    raw_rgb = np.asarray(raw)[:, :, :3]
    key_hex = args.bg if args.bg.lower() != "auto" else rgb_to_hex(detect_corner_key_color(raw_rgb))

    raw_w, raw_h = raw.size
    src_cell_w = raw_w / cols
    src_cell_h = raw_h / rows

    if getattr(args, "auto_seam", False):
        key_rgb = parse_hex_color(key_hex)
        key_kind = classify_key_kind(key_rgb)
        x_cuts, y_cuts = find_auto_seams(raw_rgb, key_rgb, key_kind, args.tolerance, cols, rows)
    else:
        x_cuts = [int(round(c * src_cell_w)) for c in range(cols + 1)]
        y_cuts = [int(round(r * src_cell_h)) for r in range(rows + 1)]

    cut_crops: List[Optional[Image.Image]] = []
    max_crop_w = 1
    max_crop_h = 1

    for r in range(rows):
        for c in range(cols):
            x0 = x_cuts[c] + seam
            y0 = y_cuts[r] + seam
            x1 = x_cuts[c + 1] - seam
            y1 = y_cuts[r + 1] - seam
            cell = raw.crop((x0, y0, x1, y1))
            cut, _ = cutout_rgba(
                cell,
                bg_hex=key_hex,
                tolerance=args.tolerance,
                feather=args.feather,
                despill=args.despill,
                internal_chroma=not args.no_internal_chroma,
            )
            bbox = alpha_bbox(cut, alpha_threshold=24)
            if bbox is None:
                cut_crops.append(None)
                continue
            cropped = cut.crop(bbox)
            cut_crops.append(cropped)
            max_crop_w = max(max_crop_w, cropped.width)
            max_crop_h = max(max_crop_h, cropped.height)

    # Shared scale factor preserves authentic rubber-hose squash-and-stretch proportions across frames
    avail_w = max(1, cell_w - padding * 2)
    avail_h = max(1, cell_h - padding * 2)
    shared_scale = min(avail_w / float(max_crop_w), avail_h / float(max_crop_h))
    if not args.upscale:
        shared_scale = min(shared_scale, 1.0)

    packed = Image.new("RGBA", (cols * cell_w, rows * cell_h), (0, 0, 0, 0))
    tiles: List[Image.Image] = []
    frames_meta: List[Dict[str, object]] = []
    frame_issues: List[List[str]] = []

    sheet_key = args.sheet_key or Path(args.output).stem
    for idx, cropped in enumerate(cut_crops):
        c = idx % cols
        r = idx // cols
        tile = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        content_bbox = None

        if cropped is not None:
            tw = max(1, int(round(cropped.width * shared_scale)))
            th = max(1, int(round(cropped.height * shared_scale)))
            resized = cropped.resize((tw, th), Image.Resampling.LANCZOS)

            if align == "bottom-center":
                dx = (cell_w - tw) // 2
                dy = cell_h - padding - th
            elif align == "anchor-stabilize":
                alpha_m = np.asarray(resized)[:, :, 3]
                fg = alpha_m >= 128
                if np.any(fg):
                    target_r = max(3, min(tw, th) // 9)
                    core = _eroded_core_mask(fg, target_r)
                    _, core_xs = np.where(core)
                    core_cx = float(core_xs.mean()) if core_xs.size > 0 else (tw / 2.0)
                    dx = int(round(cell_w / 2.0 - core_cx))
                    col_mask = np.abs(np.arange(tw, dtype=np.float32) - core_cx) <= max(6.0, tw * 0.22)
                    ys_central, _ = np.where(fg & col_mask[None, :])
                    core_bottom_y = int(ys_central.max()) + 1 if ys_central.size > 0 else th
                    dy = (cell_h - padding) - core_bottom_y
                else:
                    dx = (cell_w - tw) // 2
                    dy = cell_h - padding - th
            elif align == "centroid":
                alpha_m = np.asarray(resized)[:, :, 3].astype(np.float32)
                total = float(alpha_m.sum())
                if total > 0:
                    ys, xs = np.indices(alpha_m.shape)
                    cx = float((xs * alpha_m).sum() / total)
                    cy = float((ys * alpha_m).sum() / total)
                    dx = int(round(cell_w / 2.0 - cx))
                    dy = int(round(cell_h / 2.0 - cy))
                else:
                    dx = (cell_w - tw) // 2
                    dy = (cell_h - th) // 2
            else:
                dx = (cell_w - tw) // 2
                dy = (cell_h - th) // 2

            # Clamp within tile bounds so padding/alignment never clips
            dx = max(0, min(cell_w - tw, dx))
            dy = max(0, min(cell_h - th, dy))
            tile.alpha_composite(resized, dest=(dx, dy))
            content_bbox = [dx, dy, tw, th]

        tile_arr = np.asarray(tile)
        audit = audit_image_array(tile_arr, label=f"{sheet_key}[{idx}]", key_hexes=DEFAULT_KEY_HEXES)
        frame_issues.append(list(audit["issues"]))

        packed.alpha_composite(tile, dest=(c * cell_w, r * cell_h))
        tiles.append(tile)
        frames_meta.append(
            {
                "index": idx,
                "name": f"{sheet_key}_{idx}",
                "x": c * cell_w,
                "y": r * cell_h,
                "w": cell_w,
                "h": cell_h,
                "contentBBox": content_bbox,
                "leftoverKeyPixels": sum(audit["leftoverKeyPixels"].values()),
                "issues": audit["issues"],
            }
        )

    out_path = Path(args.output)
    size_bytes = save_image(packed, out_path, fmt="webp", quality=args.quality)
    continuity = compute_sheet_continuity(tiles)

    meta_path = Path(args.meta) if args.meta else out_path.with_suffix(".json")
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    # Use public web path if under public/art/
    rel_src = out_path.as_posix()
    if "public/" in rel_src:
        rel_src = "./" + rel_src.split("public/", 1)[1]
    meta = {
        "sheetKey": sheet_key,
        "path": rel_src,
        "width": packed.width,
        "height": packed.height,
        "bytes": size_bytes,
        "cols": cols,
        "rows": rows,
        "cellWidth": cell_w,
        "cellHeight": cell_h,
        "frameCount": len(frames_meta),
        "fps": args.fps,
        "align": align,
        "padding": padding,
        "detectedBg": key_hex,
        "sharedScale": round(shared_scale, 4),
        "continuity": continuity,
        "frames": frames_meta,
    }
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    preview_path = Path(args.preview) if args.preview else out_path.with_name(f"{out_path.stem}-contact.png")
    render_contact_sheet(
        tiles, cols, rows, cell_w, cell_h, padding, align, frame_issues, preview_path, continuity=continuity
    )

    flagged = sum(1 for fi in frame_issues if fi)
    print(
        f"slice-sheet OK: {src.name} -> {out_path} ({cols}x{rows}, {packed.width}x{packed.height}, "
        f"{size_bytes / 1024:.1f} KiB, key={key_hex}, flagged={flagged}/{len(frames_meta)}, "
        f"minIoU={continuity['minConsecutiveIoU']:.3f}, spanX={continuity['coreSpanX']:.1f})"
    )
    print(f"  meta:    {meta_path}")
    print(f"  preview: {preview_path}")
    return 0


def resize_with_mode(img: Image.Image, target_w: int, target_h: int, mode: str) -> Image.Image:
    src_w, src_h = img.size
    if mode == "stretch":
        return img.resize((target_w, target_h), Image.Resampling.LANCZOS)
    if mode == "contain":
        scale = min(target_w / float(src_w), target_h / float(src_h))
        nw = max(1, int(round(src_w * scale)))
        nh = max(1, int(round(src_h * scale)))
        resized = img.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        canvas.alpha_composite(resized, dest=((target_w - nw) // 2, (target_h - nh) // 2))
        return canvas
    # Default: cover (center-crop)
    scale = max(target_w / float(src_w), target_h / float(src_h))
    nw = max(target_w, int(round(src_w * scale)))
    nh = max(target_h, int(round(src_h * scale)))
    resized = img.resize((nw, nh), Image.Resampling.LANCZOS)
    left = (nw - target_w) // 2
    top = (nh - target_h) // 2
    return resized.crop((left, top, left + target_w, top + target_h))


def cmd_resize_webp(args: argparse.Namespace) -> int:
    src = Path(args.input)
    if not src.exists():
        print(f"ERROR: input not found: {src}", file=sys.stderr)
        return 1
    img = Image.open(src).convert("RGBA")
    if args.cutout:
        img, _ = cutout_rgba(
            img,
            bg_hex=args.bg,
            tolerance=args.tolerance,
            feather=args.feather,
            despill=args.despill,
            internal_chroma=not args.no_internal_chroma,
        )
        if args.trim:
            img = trim_transparent(img, padding=args.padding)
    resized = resize_with_mode(img, int(args.width), int(args.height), args.mode)
    out_path = Path(args.output)
    resolved_fmt = (args.format or out_path.suffix.lstrip(".")).lower()
    if resolved_fmt in ("jpg", "jpeg") or (resolved_fmt == "png" and not args.cutout):
        if np.all(np.asarray(resized)[:, :, 3] == 255):
            resized = resized.convert("RGB")
    size_bytes = save_image(resized, out_path, fmt=args.format, quality=args.quality)
    print(
        f"resize-webp OK: {src.name} -> {out_path} "
        f"({resized.width}x{resized.height}, mode={args.mode}, {size_bytes / 1024:.1f} KiB)"
    )
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    target = Path(args.target)
    if not target.exists():
        print(f"ERROR: target not found: {target}", file=sys.stderr)
        return 1

    key_hexes = [k.strip() for k in args.key_colors.split(",") if k.strip()]
    expect_size = parse_cell_size(args.expect_size) if args.expect_size else None

    if target.is_dir():
        files = sorted(
            p for p in target.iterdir()
            if p.is_file() and p.suffix.lower() in (".webp", ".png", ".jpg", ".jpeg")
        )
    elif target.suffix.lower() == ".json":
        manifest = json.loads(target.read_text(encoding="utf-8"))
        base = target.parent
        files = [base / entry for entry in manifest.get("files", [])]
    else:
        files = [target]

    if not files:
        print(f"WARNING: no image files found in {target}")
        return 1

    meta_dir = Path(args.meta_dir) if getattr(args, "meta_dir", None) else None
    max_core_span = float(getattr(args, "max_core_span", 4.0))
    min_loop_iou = float(getattr(args, "min_loop_iou", 0.55))

    results = []
    failed = 0
    for path in files:
        arr = np.asarray(Image.open(path).convert("RGBA"))
        audit = audit_image_array(
            arr,
            label=str(path.name),
            file_bytes=path.stat().st_size,
            key_hexes=key_hexes,
            check_white_border=not args.no_white_border,
            white_border_threshold=args.white_border_threshold,
            max_kb=args.max_kb,
            expect_size=expect_size,
            skip_clip_check=args.skip_clip_check,
        )
        if meta_dir is not None:
            meta_file = meta_dir / f"{path.stem}.json"
            if meta_file.is_file():
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                continuity = meta.get("continuity")
                if isinstance(continuity, dict):
                    span_x = continuity.get("coreSpanX", 0)
                    if span_x > max_core_span:
                        audit["issues"].append(f"CORE_DRIFT_EXCESSIVE(spanX={span_x} > {max_core_span})")
                    dup_pairs = continuity.get("duplicatePairs")
                    if dup_pairs:
                        audit["issues"].append(f"DUPLICATE_FRAME_HITCH({','.join(dup_pairs)})")
                    min_iou = continuity.get("minConsecutiveIoU", 1.0)
                    if meta.get("frameCount", 0) >= 6 and meta.get("loop", True) and min_iou < min_loop_iou:
                        audit["issues"].append(f"LOW_LOOP_CONTINUITY(minIoU={min_iou} < {min_loop_iou})")
                    audit["ok"] = len(audit["issues"]) == 0
        results.append(audit)
        status = "PASS" if audit["ok"] else "FAIL"
        size_kb = (audit["bytes"] or 0) / 1024.0
        extra = f" | {'; '.join(audit['issues'])}" if audit["issues"] else ""
        print(f"[{status}] {audit['label']} ({audit['width']}x{audit['height']}, {size_kb:.1f} KiB){extra}")
        if not audit["ok"]:
            failed += 1

    if args.json:
        out_json = Path(args.json)
        out_json.parent.mkdir(parents=True, exist_ok=True)
        out_json.write_text(
            json.dumps({"total": len(results), "failed": failed, "results": results}, indent=2) + "\n",
            encoding="utf-8",
        )

    print(f"verify summary: {len(results) - failed}/{len(results)} passed, {failed} failed")
    return 1 if failed > 0 else 0


def _draw_test_character(
    draw: ImageDraw.ImageDraw,
    cx: int,
    cy: int,
    rx: int,
    ry: int,
    with_green_loop: bool = False,
) -> None:
    """Draw a synthetic 1930s mint-teal ink-outlined figure for pipeline self-testing."""
    ink = (27, 20, 17, 255)
    teal = (56, 184, 168, 255)
    cream = (245, 234, 209, 255)
    crimson = (201, 36, 52, 255)
    green_key = (0, 255, 0, 255)

    # Rounded cat ears
    draw.polygon([(cx - rx + 12, cy - ry + 26), (cx - rx + 4, cy - ry - 26), (cx - 10, cy - ry + 10)], fill=teal, outline=ink)
    draw.polygon([(cx + rx - 12, cy - ry + 26), (cx + rx - 4, cy - ry - 26), (cx + 10, cy - ry + 10)], fill=teal, outline=ink)
    draw.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=teal, outline=ink, width=8)
    # Eyes & bow-tie
    draw.ellipse([cx - 26, cy - 18, cx - 8, cy + 4], fill=cream, outline=ink, width=4)
    draw.ellipse([cx + 8, cy - 18, cx + 26, cy + 4], fill=cream, outline=ink, width=4)
    draw.polygon([(cx, cy + ry - 12), (cx - 22, cy + ry - 24), (cx - 22, cy + ry - 2)], fill=crimson, outline=ink)
    draw.polygon([(cx, cy + ry - 12), (cx + 22, cy + ry - 24), (cx + 22, cy + ry - 2)], fill=crimson, outline=ink)

    if with_green_loop:
        # Enclosed arm loop containing trapped pure #00FF00 background
        draw.ellipse([cx + rx - 12, cy - 26, cx + rx + 44, cy + 30], fill=ink)
        draw.ellipse([cx + rx, cy - 14, cx + rx + 32, cy + 18], fill=green_key)


def cmd_self_test(_args: argparse.Namespace) -> int:
    print("Running art pipeline self-test...")
    with tempfile.TemporaryDirectory(prefix="art-pipeline-test-") as tmp:
        td = Path(tmp)

        # 1. Good green-screen ink-outlined character with enclosed green loop & subtle fringe
        good_raw = Image.new("RGBA", (320, 320), (0, 255, 0, 255))
        draw = ImageDraw.Draw(good_raw)
        _draw_test_character(draw, 152, 176, 78, 72, with_green_loop=True)
        # Simulate slight JPEG green bleed along the silhouette edge
        good_arr = np.asarray(good_raw).copy()
        rgb = good_arr[:, :, :3].astype(np.float32)
        bg = (rgb[:, :, 1] > 235) & (rgb[:, :, 0] < 20) & (rgb[:, :, 2] < 20)
        edge_ring = (~bg) & _dilate_bool(bg, 1)
        good_arr[edge_ring, 1] = np.clip(good_arr[edge_ring, 1].astype(np.int32) + 85, 0, 255).astype(np.uint8)
        good_raw_path = td / "good_green.png"
        Image.fromarray(good_arr, mode="RGBA").save(good_raw_path)

        good_cut, info = cutout_rgba(Image.open(good_raw_path), bg_hex="auto", despill=2)
        good_out = td / "good_green.webp"
        save_image(trim_transparent(good_cut, padding=10), good_out, fmt="webp", quality=88)
        good_arr_out = np.asarray(Image.open(good_out).convert("RGBA"))
        good_audit = audit_image_array(good_arr_out, "good_green.webp", good_out.stat().st_size)

        # Verify enclosed loop cleared and mint-teal interior preserved
        raw_center_alpha = int(np.asarray(good_cut)[176, 152, 3])
        loop_center_alpha = int(np.asarray(good_cut)[178, 152 + 78 + 16, 3])
        if not good_audit["ok"]:
            print(f"FAIL: good_green.webp unexpectedly flagged: {good_audit['issues']}", file=sys.stderr)
            return 1
        if raw_center_alpha < 250:
            print(f"FAIL: mint-teal interior eroded (alpha={raw_center_alpha})", file=sys.stderr)
            return 1
        if loop_center_alpha > 10:
            print(f"FAIL: enclosed #00FF00 loop was not removed (alpha={loop_center_alpha})", file=sys.stderr)
            return 1
        print(f"  [PASS] good_green cutout+despill: key={info['detectedBg']}, interior_a={raw_center_alpha}, loop_a={loop_center_alpha}, issues=0")

        # 2. Check zero green halo remains on outer visible edge
        alpha = good_arr_out[:, :, 3]
        fg = alpha >= 160
        edge_vis = fg & _dilate_bool(alpha < 40, 2)
        edge_rgb = good_arr_out[edge_vis, :3].astype(np.float32)
        max_green_excess = float(np.max(edge_rgb[:, 1] - np.maximum(edge_rgb[:, 0], edge_rgb[:, 2])))
        if max_green_excess > 60.0:
            print(f"FAIL: green fringe remained on edge (max_green_excess={max_green_excess:.1f})", file=sys.stderr)
            return 1
        print(f"  [PASS] fringe despill check: max_edge_green_excess={max_green_excess:.1f}")

        # 3. Clean 4x2 sprite sheet slicing + contact sheet generation
        sheet = Image.new("RGBA", (1280, 640), (0, 255, 0, 255))
        sdraw = ImageDraw.Draw(sheet)
        for idx in range(8):
            c, r = idx % 4, idx // 4
            squash = -8 if idx % 2 == 0 else 8
            _draw_test_character(sdraw, c * 320 + 160, r * 320 + 178 - squash // 2, 74 - squash, 68 + squash)
        sheet_in = td / "good_sheet_4x2.png"
        sheet.save(sheet_in)
        sheet_out = td / "packed_4x2.webp"
        meta_out = td / "packed_4x2.json"
        preview_out = td / "packed_4x2_contact.png"
        rc = cmd_slice_sheet(
            argparse.Namespace(
                input=str(sheet_in),
                cols=4,
                rows=2,
                output=str(sheet_out),
                meta=str(meta_out),
                preview=str(preview_out),
                cell_size="256x256",
                padding=14,
                align="bottom-center",
                trim_seam=0,
                bg="auto",
                tolerance=62.0,
                feather=1.1,
                despill=2,
                no_internal_chroma=False,
                upscale=False,
                quality=88,
                sheet_key="test-cat-idle",
                fps=12,
            )
        )
        if rc != 0 or not sheet_out.exists() or not meta_out.exists() or not preview_out.exists():
            print("FAIL: slice-sheet did not produce expected outputs", file=sys.stderr)
            return 1
        meta_data = json.loads(meta_out.read_text(encoding="utf-8"))
        if meta_data["frameCount"] != 8 or any(f["issues"] for f in meta_data["frames"]):
            print(f"FAIL: slice-sheet metadata had frame issues: {meta_data['frames']}", file=sys.stderr)
            return 1
        print(f"  [PASS] slice-sheet 4x2: {meta_data['width']}x{meta_data['height']}, 8 clean frames, contact sheet saved")

        # 4. Intentionally bad white-bordered square -> verify MUST catch WHITE_BORDER_DETECTED
        bad_wb = Image.new("RGBA", (240, 240), (0, 255, 0, 255))
        bdraw = ImageDraw.Draw(bad_wb)
        bdraw.rectangle([48, 48, 192, 192], fill=(255, 255, 255, 255))
        bdraw.rectangle([58, 58, 182, 182], fill=(35, 42, 74, 255))
        bad_wb_cut, _ = cutout_rgba(bad_wb, bg_hex="auto", despill=2)
        bad_wb_audit = audit_image_array(np.asarray(bad_wb_cut), "bad_white_border.png")
        has_wb_flag = any("WHITE_BORDER_DETECTED" in iss for iss in bad_wb_audit["issues"])
        if bad_wb_audit["ok"] or not has_wb_flag:
            print(f"FAIL: bad white-bordered square was NOT flagged: {bad_wb_audit}", file=sys.stderr)
            return 1
        print(f"  [PASS] defect detection (white border): flagged {bad_wb_audit['issues']}")

        # 5. Intentionally bad leftover-green & clipped sprite -> verify MUST catch both
        bad_leak = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
        ldraw = ImageDraw.Draw(bad_leak)
        ldraw.rectangle([40, 30, 127, 98], fill=(27, 20, 17, 255))
        ldraw.rectangle([60, 48, 92, 80], fill=(0, 255, 0, 255))
        bad_leak_audit = audit_image_array(np.asarray(bad_leak), "bad_leak.png")
        joined = " ".join(bad_leak_audit["issues"])
        if "LEFTOVER_KEY_PIXELS" not in joined or "CLIPPED_BORDER" not in joined:
            print(f"FAIL: leak/clip sprite missing expected flags: {bad_leak_audit}", file=sys.stderr)
            return 1
        print(f"  [PASS] defect detection (key leak + clip): flagged {bad_leak_audit['issues']}")

        # 6. resize-webp full-bleed background check
        bg_src = Image.new("RGB", (540, 1080), (31, 36, 70))
        bg_in = td / "bg.jpg"
        bg_src.save(bg_in)
        bg_out = td / "stage-bg.webp"
        rc_bg = cmd_resize_webp(
            argparse.Namespace(
                input=str(bg_in),
                output=str(bg_out),
                width=720,
                height=1280,
                mode="cover",
                cutout=False,
                trim=False,
                padding=0,
                bg="auto",
                tolerance=62.0,
                feather=1.1,
                despill=2,
                no_internal_chroma=False,
                format="webp",
                quality=88,
            )
        )
        bg_res = Image.open(bg_out)
        if rc_bg != 0 or bg_res.size != (720, 1280):
            print(f"FAIL: resize-webp produced wrong size {bg_res.size}", file=sys.stderr)
            return 1
        print(f"  [PASS] resize-webp background: {bg_res.size[0]}x{bg_res.size[1]}")

        # 7. anchor-stabilize eliminates asymmetric-limb horizontal torso drift
        asym_sheet = Image.new("RGBA", (1280, 640), (0, 255, 0, 255))
        adraw = ImageDraw.Draw(asym_sheet)
        ink = (27, 20, 17, 255)
        cream = (245, 234, 209, 255)
        for idx in range(8):
            c, r = idx % 4, idx // 4
            cx = c * 320 + 160
            cy = r * 320 + 178
            rx, ry = 62, 66
            _draw_test_character(adraw, cx, cy, rx, ry)
            if idx % 2 == 0:
                adraw.rectangle([cx - rx - 60, cy - 8, cx - rx + 6, cy + 8], fill=cream, outline=ink, width=3)
            else:
                adraw.rectangle([cx + rx - 6, cy - 8, cx + rx + 60, cy + 8], fill=cream, outline=ink, width=3)
        asym_in = td / "asym_limb_4x2.png"
        asym_sheet.save(asym_in)

        bc_meta = td / "asym_bc.json"
        rc_bc = cmd_slice_sheet(
            argparse.Namespace(
                input=str(asym_in),
                cols=4,
                rows=2,
                output=str(td / "asym_bc.webp"),
                meta=str(bc_meta),
                preview=str(td / "asym_bc_contact.png"),
                cell_size="256x256",
                padding=14,
                align="bottom-center",
                trim_seam=0,
                bg="auto",
                tolerance=62.0,
                feather=1.1,
                despill=2,
                no_internal_chroma=False,
                upscale=False,
                quality=88,
                sheet_key="test-asym-bc",
                fps=12,
            )
        )
        as_meta = td / "asym_anchor.json"
        rc_as = cmd_slice_sheet(
            argparse.Namespace(
                input=str(asym_in),
                cols=4,
                rows=2,
                output=str(td / "asym_anchor.webp"),
                meta=str(as_meta),
                preview=str(td / "asym_anchor_contact.png"),
                cell_size="256x256",
                padding=14,
                align="anchor-stabilize",
                trim_seam=0,
                bg="auto",
                tolerance=62.0,
                feather=1.1,
                despill=2,
                no_internal_chroma=False,
                upscale=False,
                quality=88,
                sheet_key="test-asym-anchor",
                fps=12,
            )
        )
        if rc_bc != 0 or rc_as != 0:
            print("FAIL: asymmetric-limb slice-sheet failed", file=sys.stderr)
            return 1
        bc_cont = json.loads(bc_meta.read_text(encoding="utf-8"))["continuity"]
        as_cont = json.loads(as_meta.read_text(encoding="utf-8"))["continuity"]
        if bc_cont["coreSpanX"] < 12.0:
            print(f"FAIL: bottom-center synthetic drift too small ({bc_cont})", file=sys.stderr)
            return 1
        if as_cont["coreSpanX"] > 3.0 or as_cont["maxCoreDriftX"] > 3.0:
            print(f"FAIL: anchor-stabilize failed to stabilize torso ({as_cont})", file=sys.stderr)
            return 1
        print(
            f"  [PASS] anchor-stabilize drift fix: bottom-center spanX={bc_cont['coreSpanX']:.1f}px "
            f"-> anchor-stabilize spanX={as_cont['coreSpanX']:.1f}px, maxCoreDX={as_cont['maxCoreDriftX']:.1f}px"
        )

        # 8. --auto-seam avoids clipping tall row-1 hat that crosses nominal midpoint h/2
        seam_sheet = Image.new("RGBA", (1280, 640), (0, 255, 0, 255))
        ss_draw = ImageDraw.Draw(seam_sheet)
        brass = (212, 161, 68, 255)
        for idx in range(8):
            c, r = idx % 4, idx // 4
            cx = c * 320 + 160
            cy = 226 if r == 0 else 486
            _draw_test_character(ss_draw, cx, cy, 58, 56)
            if idx == 4:
                # Tall floating hat rising 12px above nominal y=320 (top at y=308), with >=16px green gap above (y=287..307)
                ss_draw.rectangle([cx - 34, 308, cx + 34, 384], fill=ink, outline=brass, width=3)
                ss_draw.rectangle([cx - 48, 376, cx + 48, 388], fill=brass, outline=ink, width=2)
        seam_in = td / "seam_hat_4x2.png"
        seam_sheet.save(seam_in)

        rigid_meta_path = td / "seam_rigid.json"
        rc_rigid = cmd_slice_sheet(
            argparse.Namespace(
                input=str(seam_in),
                cols=4,
                rows=2,
                output=str(td / "seam_rigid.webp"),
                meta=str(rigid_meta_path),
                preview=str(td / "seam_rigid_contact.png"),
                cell_size="256x256",
                padding=14,
                align="bottom-center",
                trim_seam=0,
                auto_seam=False,
                bg="auto",
                tolerance=62.0,
                feather=1.1,
                despill=2,
                no_internal_chroma=False,
                upscale=False,
                quality=88,
                sheet_key="test-seam-rigid",
                fps=12,
            )
        )
        auto_meta_path = td / "seam_auto.json"
        rc_auto = cmd_slice_sheet(
            argparse.Namespace(
                input=str(seam_in),
                cols=4,
                rows=2,
                output=str(td / "seam_auto.webp"),
                meta=str(auto_meta_path),
                preview=str(td / "seam_auto_contact.png"),
                cell_size="256x256",
                padding=14,
                align="bottom-center",
                trim_seam=0,
                auto_seam=True,
                bg="auto",
                tolerance=62.0,
                feather=1.1,
                despill=2,
                no_internal_chroma=False,
                upscale=False,
                quality=88,
                sheet_key="test-seam-auto",
                fps=12,
            )
        )
        if rc_rigid != 0 or rc_auto != 0:
            print("FAIL: auto-seam slice-sheet failed", file=sys.stderr)
            return 1
        rigid_meta = json.loads(rigid_meta_path.read_text(encoding="utf-8"))
        auto_meta = json.loads(auto_meta_path.read_text(encoding="utf-8"))
        rigid_f0_h = rigid_meta["frames"][0]["contentBBox"][3]
        auto_f0_h = auto_meta["frames"][0]["contentBBox"][3]
        auto_flagged = sum(1 for f in auto_meta["frames"] if f["issues"])
        if rigid_f0_h <= auto_f0_h + 10:
            print(
                f"FAIL: rigid slice did not bleed row-1 hat into F0 as expected (rigid_f0_h={rigid_f0_h}, auto_f0_h={auto_f0_h})",
                file=sys.stderr,
            )
            return 1
        if auto_flagged != 0:
            print(f"FAIL: --auto-seam had flagged frames: {[f['issues'] for f in auto_meta['frames'] if f['issues']]}", file=sys.stderr)
            return 1
        print(f"  [PASS] --auto-seam boundary snap: rigid F0 h={rigid_f0_h}px -> auto-seam F0 h={auto_f0_h}px, flagged=0/8")

        # 9. verify --meta-dir continuity hard gate catches drift, duplicates, and low loop IoU
        gate_img_dir = td / "gate_imgs"
        gate_meta_dir = td / "gate_meta"
        gate_img_dir.mkdir(parents=True, exist_ok=True)
        gate_meta_dir.mkdir(parents=True, exist_ok=True)
        gate_webp = gate_img_dir / "gate-sheet.webp"
        gate_webp.write_bytes(good_out.read_bytes())

        def _run_gate_verify(meta_payload: Dict[str, object]) -> int:
            (gate_meta_dir / "gate-sheet.json").write_text(json.dumps(meta_payload), encoding="utf-8")
            return cmd_verify(
                argparse.Namespace(
                    target=str(gate_img_dir),
                    key_colors="00FF00,FF00FF",
                    no_white_border=False,
                    white_border_threshold=0.35,
                    max_kb=None,
                    expect_size=None,
                    skip_clip_check=False,
                    json=None,
                    meta_dir=str(gate_meta_dir),
                    max_core_span=4.0,
                    min_loop_iou=0.55,
                )
            )

        bad_cases = [
            ("coreSpanX", {"frameCount": 8, "loop": True, "continuity": {"coreSpanX": 5.2, "duplicatePairs": [], "minConsecutiveIoU": 0.72}}),
            ("duplicatePairs", {"frameCount": 8, "loop": True, "continuity": {"coreSpanX": 1.0, "duplicatePairs": ["F2-F3"], "minConsecutiveIoU": 0.72}}),
            ("minConsecutiveIoU", {"frameCount": 8, "loop": True, "continuity": {"coreSpanX": 1.0, "duplicatePairs": [], "minConsecutiveIoU": 0.42}}),
        ]
        for case_name, payload in bad_cases:
            rc_bad = _run_gate_verify(payload)
            if rc_bad != 1:
                print(f"FAIL: verify --meta-dir did not fail on bad {case_name} (rc={rc_bad})", file=sys.stderr)
                return 1
        rc_clean = _run_gate_verify(
            {"frameCount": 8, "loop": True, "continuity": {"coreSpanX": 1.2, "duplicatePairs": [], "minConsecutiveIoU": 0.72}}
        )
        if rc_clean != 0:
            print(f"FAIL: verify --meta-dir failed on clean continuity (rc={rc_clean})", file=sys.stderr)
            return 1
        print("  [PASS] verify --meta-dir continuity hard gate: caught drift/dup/low-IoU and passed clean sheet")

    print("SELF-TEST PASSED (9/9 checks)")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Deterministic art asset pipeline for STAGE LAMBS / 戏羊羊.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_cut = sub.add_parser("cutout", help="Remove solid chroma-key background with edge despill.")
    p_cut.add_argument("input")
    p_cut.add_argument("--output", "-o", required=True)
    p_cut.add_argument("--bg", default="auto", help="Hex color (#00FF00 / #FF00FF) or 'auto'.")
    p_cut.add_argument("--tolerance", type=float, default=62.0)
    p_cut.add_argument("--feather", type=float, default=1.1)
    p_cut.add_argument("--despill", type=int, default=2)
    p_cut.add_argument("--no-internal-chroma", action="store_true")
    p_cut.add_argument("--trim", action="store_true")
    p_cut.add_argument("--padding", type=int, default=6)
    p_cut.add_argument("--format", default=None)
    p_cut.add_argument("--quality", type=int, default=88)
    p_cut.set_defaults(func=cmd_cutout)

    p_slice = sub.add_parser("slice-sheet", help="Slice grid sprite sheet into packed RGBA WebP + JSON + QA sheet.")
    p_slice.add_argument("input")
    p_slice.add_argument("--cols", type=int, required=True)
    p_slice.add_argument("--rows", type=int, required=True)
    p_slice.add_argument("--output", "-o", required=True)
    p_slice.add_argument("--meta", default=None)
    p_slice.add_argument("--preview", default=None)
    p_slice.add_argument("--cell-size", default="256x256")
    p_slice.add_argument("--padding", type=int, default=12)
    p_slice.add_argument(
        "--align",
        choices=("bottom-center", "center", "centroid", "anchor-stabilize"),
        default="bottom-center",
    )
    p_slice.add_argument("--trim-seam", type=int, default=0)
    p_slice.add_argument("--auto-seam", action="store_true")
    p_slice.add_argument("--bg", default="auto")
    p_slice.add_argument("--tolerance", type=float, default=62.0)
    p_slice.add_argument("--feather", type=float, default=1.1)
    p_slice.add_argument("--despill", type=int, default=2)
    p_slice.add_argument("--no-internal-chroma", action="store_true")
    p_slice.add_argument("--upscale", action="store_true")
    p_slice.add_argument("--quality", type=int, default=88)
    p_slice.add_argument("--sheet-key", default=None)
    p_slice.add_argument("--fps", type=int, default=12)
    p_slice.set_defaults(func=cmd_slice_sheet)

    p_res = sub.add_parser("resize-webp", help="Resize/crop image to WebP or PNG with optional cutout.")
    p_res.add_argument("input")
    p_res.add_argument("--output", "-o", required=True)
    p_res.add_argument("--width", type=int, required=True)
    p_res.add_argument("--height", type=int, required=True)
    p_res.add_argument("--mode", choices=("cover", "contain", "stretch"), default="cover")
    p_res.add_argument("--cutout", action="store_true")
    p_res.add_argument("--trim", action="store_true")
    p_res.add_argument("--padding", type=int, default=0)
    p_res.add_argument("--bg", default="auto")
    p_res.add_argument("--tolerance", type=float, default=62.0)
    p_res.add_argument("--feather", type=float, default=1.1)
    p_res.add_argument("--despill", type=int, default=2)
    p_res.add_argument("--no-internal-chroma", action="store_true")
    p_res.add_argument("--format", default=None)
    p_res.add_argument("--quality", type=int, default=88)
    p_res.set_defaults(func=cmd_resize_webp)

    p_ver = sub.add_parser("verify", help="Verify assets for key leaks, white borders, clipping, and sizes.")
    p_ver.add_argument("target")
    p_ver.add_argument("--key-colors", default="00FF00,FF00FF")
    p_ver.add_argument("--no-white-border", action="store_true")
    p_ver.add_argument("--white-border-threshold", type=float, default=0.35)
    p_ver.add_argument("--max-kb", type=float, default=None)
    p_ver.add_argument("--expect-size", default=None)
    p_ver.add_argument("--skip-clip-check", action="store_true")
    p_ver.add_argument("--meta-dir", default=None)
    p_ver.add_argument("--max-core-span", type=float, default=4.0)
    p_ver.add_argument("--min-loop-iou", type=float, default=0.55)
    p_ver.add_argument("--json", default=None)
    p_ver.set_defaults(func=cmd_verify)

    p_self = sub.add_parser("self-test", help="Run synthetic pipeline self-test.")
    p_self.set_defaults(func=cmd_self_test)

    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
