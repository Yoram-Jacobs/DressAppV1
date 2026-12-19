"""Pure in-process anthropometric body sizing and recommended-size calculators (ADR-0016)."""
from __future__ import annotations

import logging
from typing import Any, Callable

log = logging.getLogger(__name__)


def get_womens_shirt_size(chest_cm: float) -> str:
    if chest_cm < 82:
        return "XS"
    if chest_cm < 88:
        return "S"
    if chest_cm < 95:
        return "M"
    if chest_cm < 103:
        return "L"
    if chest_cm < 112:
        return "XL"
    return "XXL"


def get_mens_shirt_size(chest_cm: float) -> str:
    if chest_cm < 88:
        return "XS"
    if chest_cm < 95:
        return "S"
    if chest_cm < 103:
        return "M"
    if chest_cm < 111:
        return "L"
    if chest_cm < 118:
        return "XL"
    return "XXL"


def get_pants_size(waist_cm: float) -> str:
    return str(round(waist_cm / 2.54))


def get_shoe_size_us_mens(foot_len_cm: float) -> float:
    foot_inches = foot_len_cm / 2.54
    size = (3 * foot_inches) - 22
    return round(size * 2) / 2


def get_shoe_size_us_womens(foot_len_cm: float) -> float:
    foot_inches = foot_len_cm / 2.54
    size = (3 * foot_inches) - 20.5
    return round(size * 2) / 2


def get_shoe_size_eu(foot_len_cm: float) -> int:
    return round((foot_len_cm + 1.5) * 1.5)


def get_womens_dress_size_us(bust_cm: float, waist_cm: float, hip_cm: float) -> str:
    brackets = [
        (82.0, 64.0, 89.0, "0 / XS"),
        (86.0, 68.0, 93.0, "2 / S"),
        (90.0, 72.0, 97.0, "4 / S"),
        (94.0, 76.0, 101.0, "6 / M"),
        (98.0, 80.0, 105.0, "8 / M"),
        (103.0, 85.0, 110.0, "10 / L"),
        (109.0, 91.0, 116.0, "12 / L"),
    ]
    for max_b, max_w, max_h, label in brackets:
        if bust_cm < max_b and waist_cm < max_w and hip_cm < max_h:
            return label
    return "14+ / XL"


def get_bra_size(bust_cm: float, underbust_cm: float) -> str:
    bust_in = bust_cm / 2.54
    underbust_in = underbust_cm / 2.54
    band_size = max(28, int(round(underbust_in / 2.0) * 2))
    diff = int(round(bust_in - band_size))
    if diff <= 0:
        return f"{band_size}AA"
    if diff >= 7:
        return f"{band_size}G+"
    cups = {0: "AA", 1: "A", 2: "B", 3: "C", 4: "D", 5: "DD/E", 6: "DDD/F"}
    return f"{band_size}{cups[diff]}"


def compute_recommended_sizes(
    gender: str,
    chest_cm: float,
    waist_cm: float,
    hip_cm: float,
    foot_length_cm: float,
) -> dict[str, str]:
    gender_lower = gender.lower().strip()
    raw_underbust = 0.50 * waist_cm + 0.45 * chest_cm + 2.0
    underbust_cm = max(0.76 * chest_cm, min(0.96 * chest_cm, raw_underbust))

    shirt = get_womens_shirt_size(chest_cm) if gender_lower == "female" else get_mens_shirt_size(chest_cm)
    pants = get_pants_size(waist_cm)
    shoe_us = (
        str(get_shoe_size_us_mens(foot_length_cm))
        if gender_lower == "male"
        else str(get_shoe_size_us_womens(foot_length_cm))
    )
    dress = get_womens_dress_size_us(chest_cm, waist_cm, hip_cm) if gender_lower == "female" else "N/A"
    bra = get_bra_size(chest_cm, underbust_cm) if gender_lower == "female" else "N/A"

    return {
        "shirt_size": shirt,
        "pants_size": pants,
        "shoe_size_us": shoe_us,
        "dress_size": dress,
        "bra_size": bra,
    }


def predict_body_measurements(
    *,
    height_cm: float | None = 170.0,
    weight_kg: float | None = 70.0,
    waist_cm: float | None = 80.0,
    foot_length_cm: float | None = 26.0,
    gender: str | None = "female",
    predictor_factory: Callable[[], Any] | None = None,
) -> dict[str, Any]:
    """Predict 6 body measurements from core biometrics with anthropometric fallback."""
    g_str = (gender or "female").lower()
    if g_str not in ("male", "female"):
        g_str = "female"

    h = height_cm if (height_cm and height_cm > 0) else 170.0
    w = weight_kg if (weight_kg and weight_kg > 0) else 70.0
    wa = waist_cm if (waist_cm and waist_cm > 0) else 80.0
    fl = foot_length_cm if (foot_length_cm and foot_length_cm > 0) else 26.0

    predictor = None
    try:
        if predictor_factory is not None:
            predictor = predictor_factory()
        else:
            from app.services.body_predictor import get_predictor

            predictor = get_predictor()
        result = predictor.predict(
            height_cm=h,
            weight_kg=w,
            waist_cm=wa,
            foot_length_cm=fl,
            gender=g_str,
        )
    except Exception as exc:  # noqa: BLE001
        log.warning("ML body predictor unavailable or failed, using anthropometric formula: %s", exc)
        result = {
            "shoulders": round(h * 0.235, 1) if g_str == "male" else round(h * 0.22, 1),
            "chest": round(wa * 1.18 + (w - 70) * 0.2, 1) if g_str == "male" else round(wa * 1.12 + (w - 60) * 0.2, 1),
            "hip": round(wa * 1.15 + (w - 70) * 0.15, 1) if g_str == "male" else round(wa * 1.28 + (w - 60) * 0.25, 1),
            "sleeve": round(h * 0.35, 1),
            "inseam": round(h * 0.45, 1),
            "outseam": round(h * 0.60, 1),
        }

    rec_sizes = compute_recommended_sizes(
        gender=g_str,
        chest_cm=result["chest"],
        waist_cm=wa,
        hip_cm=result["hip"],
        foot_length_cm=fl,
    )
    measurements_dict = {
        "height_cm": h,
        "weight_kg": w,
        "waist_cm": wa,
        "foot_length_cm": fl,
        "shoulders_cm": result["shoulders"],
        "chest_cm": result["chest"],
        "hip_cm": result["hip"],
        "sleeve_cm": result["sleeve"],
        "inseam_cm": result["inseam"],
        "outseam_cm": result["outseam"],
    }
    return {
        **result,
        "model_version": getattr(predictor, "model_version", "v1.0-fallback") if predictor else "v1.0-fallback",
        "units": "cm",
        "measurements": measurements_dict,
        "recommended_sizes": rec_sizes,
    }
