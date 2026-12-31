import pytest
from unittest.mock import AsyncMock, patch
"""Tests for size chart analysis logic in backend/app/api/v1/sizes.py.

Verifies:
1. Upper-body garments (shirts, t-shirts, jackets, hoodies) use chest/bust/shoulders,
   and NEVER use hip/bottom measurements or oversize based on hip.
2. Footwear (shoes, sneakers, boots) use foot_length (cm) and shoe_size,
   and NEVER evaluate torso circumferences (chest, waist, hip).
3. Lower-body garments (pants, jeans, skirts) evaluate waist and hip.
"""

from app.services.size_chart_matcher import (
    _detect_category,
    _heuristic_match,
    _MEASUREMENT_ALIASES,
)
from app.services.size_chart_service import (
    SizeChartPorts,
    SizeChartService,
    clean_shared_url as _clean_shared_url,
    detect_store_name as _detect_store_name,
)


def test_measurement_aliases_no_bottom_in_hip():
    """'bottom' and 'bottom_hem' must not map to hip."""
    assert "bottom" not in _MEASUREMENT_ALIASES["hip"]
    assert "bottom_hem" not in _MEASUREMENT_ALIASES["hip"]
    assert "foot_length" in _MEASUREMENT_ALIASES
    assert "insole" in _MEASUREMENT_ALIASES["foot_length"]
    assert "foot" in _MEASUREMENT_ALIASES["foot_length"]


def test_detect_category():
    # Explicit garment_type
    assert _detect_category("shirt", "") == "upper"
    assert _detect_category("t-shirt", "") == "upper"
    assert _detect_category("jacket", "") == "upper"
    assert _detect_category("blouse", "") == "upper"
    assert _detect_category("hoodie", "") == "upper"
    assert _detect_category("shoes", "") == "footwear"
    assert _detect_category("sneakers", "") == "footwear"
    assert _detect_category("boots", "") == "footwear"
    assert _detect_category("pants", "") == "lower"
    assert _detect_category("jeans", "") == "lower"
    assert _detect_category("skirt", "") == "lower"
    assert _detect_category("dress", "") == "full"

    # From chart text fallback when garment_type is missing/generic
    assert _detect_category(None, "Size | Insole Length (cm) | Foot Length\n38 | 24.5 | 24.0") == "footwear"
    assert _detect_category(None, "Size | Chest (cm) | Shoulder (cm)\nS | 92 | 42") == "upper"
    assert _detect_category(None, "Size | Waist (cm) | Hip (cm) | Inseam\n30 | 76 | 96 | 80") == "lower"


def test_upper_body_sizing_ignores_hip():
    """A user with Chest=90 (Small) and Hip=104 (Large) buying a shirt must get S/M, NOT L/XL."""
    chart_text = """
    Size | Chest (cm) | Length (cm)
    S    | 88-92      | 68
    M    | 93-98      | 70
    L    | 99-104     | 72
    XL   | 105-110    | 74
    """
    user_measurements = {
        "chest": 90,
        "waist": 76,
        "hip": 104,
    }

    result = _heuristic_match(
        chart_text=chart_text,
        measurements=user_measurements,
        garment_type="shirt",
    )
    assert result is not None
    assert result["recommended_size"] == "S"
    assert "chest" in result["matched_columns"]
    assert "hip" not in result["matched_columns"]


def test_footwear_sizing_ignores_torso_measurements():
    """A user with foot_length=26.0 buying shoes must get size 41 (26.0cm), NOT fail on hip=100."""
    chart_text = """
    EU Size | Foot Length (cm)
    39      | 24.5 - 25.0
    40      | 25.1 - 25.5
    41      | 25.6 - 26.2
    42      | 26.3 - 26.8
    43      | 26.9 - 27.5
    """
    user_measurements = {
        "chest": 96,
        "waist": 82,
        "hip": 102,
        "foot_length": 26.0,
    }

    result = _heuristic_match(
        chart_text=chart_text,
        measurements=user_measurements,
        garment_type="sneakers",
    )
    assert result is not None
    assert result["recommended_size"] == "41"
    assert "foot_length" in result["matched_columns"]
    assert "hip" not in result["matched_columns"]
    assert "chest" not in result["matched_columns"]


def test_lower_body_sizing_evaluates_waist_and_hip():
    """Lower body pants chart evaluates waist and hip correctly."""
    chart_text = """
    Size | Waist (cm) | Hip (cm)
    S    | 70-75      | 90-95
    M    | 76-81      | 96-101
    L    | 82-87      | 102-107
    XL   | 88-93      | 108-113
    """
    user_measurements = {
        "chest": 90,
        "waist": 78,
        "hip": 98,
    }

    result = _heuristic_match(
        chart_text=chart_text,
        measurements=user_measurements,
        garment_type="pants",
    )
    assert result is not None
    assert result["recommended_size"] == "M"
    assert "waist" in result["matched_columns"] or "hip" in result["matched_columns"]


def test_clean_shared_url_and_detect_store():
    # 1. URL embedded in social share text with tracking query parameters
    raw = "Look at this shirt! https://www.zara.com/us/en/oversized-linen-shirt-p12345.html?utm_source=share&utm_medium=mobile_app&fbclid=abc123"
    cleaned = _clean_shared_url(raw)
    assert cleaned == "https://www.zara.com/us/en/oversized-linen-shirt-p12345.html"
    assert _detect_store_name(cleaned) == "Zara"

    # 2. ASOS share
    raw_asos = "https://www.asos.com/prd/54321?ref=share"
    assert _clean_shared_url(raw_asos) == "https://www.asos.com/prd/54321"
    assert _detect_store_name(raw_asos) == "ASOS"


@pytest.mark.anyio
async def test_analyze_url_endpoint():
    from app.api.v1.sizes import analyze_url, AnalyzeUrlIn, ProductPreview

    mock_user = {
        "id": "usr_test_share",
        "email": "test@dressapp.co",
        "body_measurements": {"chest": 96, "waist": 82, "hip": 100},
    }

    mock_product = ProductPreview(
        url="https://www.zara.com/us/en/linen-shirt-p123.html",
        title="Linen Blend Overshirt",
        brand="Zara",
        image_url="https://static.zara.net/photos/shirt.jpg",
        price="49.90",
        currency="USD",
        garment_type="shirt",
        store="Zara",
    )
    mock_chart = """
    Size | Chest (cm) | Waist (cm)
    S    | 88-92      | 74-78
    M    | 94-98      | 80-84
    L    | 100-106    | 86-92
    """

    service = SizeChartService(
        ports=SizeChartPorts(
            fetch_product_fn=AsyncMock(return_value=(mock_product.model_dump(), mock_chart, None)),
            credit_charger=AsyncMock(),
            activity_recorder=lambda *a, **kw: None,
        )
    )
    res = await service.analyze_url(
        user=mock_user,
        url="Check this out! https://www.zara.com/us/en/linen-shirt-p123.html?utm_source=app",
    )
    assert res["product"]["title"] == "Linen Blend Overshirt"
    assert res["product"]["brand"] == "Zara"
    assert res["recommendation"]["recommended_size"] == "M"
    assert "chest" in res["recommendation"]["matched_columns"]



def test_zara_transposed_chart_recommendation():
    """Zara size chart has AREA in corner, sizes across columns (S, M, L), and body parts down rows.
    Must recommend L (or M), and MUST NEVER recommend 'TOTAL' as a size."""
    zara_chart = """
    AREA\tS\tM\tL
    Chest\t36.5\t37.5\t38.5
    Waist\t33.5\t34.5\t35.5
    Hip\t46.5\t47.5\t48.5
    Total length\t75.0\t76.0\t77.0
    """
    user_measurements = {
        "shoulder": 36.9,
        "waist": 72,
        "chest": 74,
        "hip": 94,
    }

    result = _heuristic_match(
        chart_text=zara_chart,
        measurements=user_measurements,
        garment_type="dress",
    )
    assert result is not None
    assert result["recommended_size"] == "L"
    assert result["recommended_size"] != "TOTAL"
    assert "TOTAL" not in result["reasoning"]
    assert "waist" in result["matched_columns"] or "chest" in result["matched_columns"]


def test_zara_html_table_transposed():
    """HTML table format from Zara with <th>AREA</th><th>S</th><th>M</th><th>L</th>."""
    html_table = """
    <table>
      <thead>
        <tr><th>AREA</th><th>S</th><th>M</th><th>L</th></tr>
      </thead>
      <tbody>
        <tr><td>Chest</td><td>36.5</td><td>37.5</td><td>38.5</td></tr>
        <tr><td>Waist</td><td>33.5</td><td>34.5</td><td>35.5</td></tr>
        <tr><td>Hip</td><td>46.5</td><td>47.5</td><td>48.5</td></tr>
        <tr><td>Total length</td><td>75.0</td><td>76.0</td><td>77.0</td></tr>
      </tbody>
    </table>
    """
    user_measurements = {
        "shoulder": 36.9,
        "waist": 72,
        "chest": 74,
        "hip": 94,
    }

    result = _heuristic_match(
        chart_text=html_table,
        measurements=user_measurements,
        garment_type="dress",
    )
    assert result is not None
    assert result["recommended_size"] == "L"
    assert result["recommended_size"] != "TOTAL"


def test_numeric_transposed_chart():
    """Numeric sizes across columns (AREA | 36 | 38 | 40 | 42) must transpose correctly."""
    numeric_chart = """
    AREA | 36 | 38 | 40 | 42
    Waist | 34 | 36 | 38 | 40
    Hip | 46 | 48 | 50 | 52
    Total length | 98 | 99 | 100 | 101
    """
    user_measurements = {
        "waist": 75,
        "hip": 99,
    }

    result = _heuristic_match(
        chart_text=numeric_chart,
        measurements=user_measurements,
        garment_type="pants",
    )
    assert result is not None
    # 38 flat waist is 72 cm (tight for 75), 40 flat waist is 76 cm (fits 75 cm)
    assert result["recommended_size"] == "40"
    assert result["recommended_size"] != "TOTAL"
    assert result["recommended_size"] != "LENGTH"


def test_heuristic_rejects_non_size_words_like_buyer():
    """Garbage prose tokens (e.g. 'BUYER', 'SELLER', 'MODEL') must never be returned as a size."""
    noisy_text = """
    Size | Waist Size | Hip Size
    Buyer reviews say true to size 84 96
    Model is wearing 180 78
    """
    result = _heuristic_match(
        chart_text=noisy_text,
        measurements={"waist": 84, "hip": 94, "chest": 96.9},
        garment_type="pants",
    )
    assert result is None


def test_shein_vertical_pants_modal_table():
    """SHEIN Size Guide modal table (formatted row-by-row with |) must pick the right pants size."""
    shein_chart = """
    Size | Waist Size | Hip Size | Inseam | Thigh
    XS | 74-87 | 112 | 72.4 | 71.8
    S | 78-91 | 116 | 73.2 | 74.4
    M | 82-95 | 120 | 74 | 77
    L | 87-100 | 125 | 74.8 | 80.3
    XL | 92-105 | 130 | 75.6 | 83.6
    XXL | 97-110 | 135 | 76.4 | 86.9
    """
    result = _heuristic_match(
        chart_text=shein_chart,
        measurements={"chest": 96.9, "waist": 84, "hip": 93.6},
        garment_type="pants",
    )
    assert result is not None
    assert result["recommended_size"] in ("XS", "S", "M")
    assert result["recommended_size"] != "BUYER"


def test_hm_hebrew_horizontal_chart_never_returns_eur():
    """H&M Hebrew RTL horizontal table (empty corner cell + EUR/UK rows) must return M, never EUR."""
    hm_hebrew = """
     | XS | S | M
    EUR | 40-42 | 44-46 | 48-50
    UK | 30R-32R | 34R-36R | 38R-40R
    חזה בס"מ | 78-86 | 86-94 | 94-102
    מותניים בס"מ | 66-74 | 74-82 | 82-90
    """
    result = _heuristic_match(
        chart_text=hm_hebrew,
        measurements={"chest": 96.9, "waist": 84, "hip": 93.6},
        garment_type="jacket",
    )
    assert result is not None
    assert result["recommended_size"] == "M"
    assert result["recommended_size"] != "EUR"


def test_shein_grey_pants_waist_extended_picks_m_not_xs():
    """'waist extended' must not overwrite relaxed 'Waist Size' and falsely pick XS."""
    chart = """
    Size | Waist Size | waist extended | Hip Size | Inseam
    XS | 72 | 98 | 98 | 73.4
    S | 75 | 102 | 102 | 74.2
    M | 78 | 106 | 106 | 75
    L | 82 | 111 | 111 | 75.8
    XL | 86 | 116 | 116 | 76.6
    XXL | 90 | 121 | 121 | 77.4
    """
    result = _heuristic_match(
        chart_text=chart,
        measurements={"chest": 96.9, "waist": 84, "hip": 93.6},
        garment_type="pants",
    )
    assert result is not None
    assert result["recommended_size"] == "M"


def test_shein_tracksuit_pants_tab_with_jacket_title_never_returns_xxl_zero_cm():
    """2-piece tracksuit with title='Hoodie And Sweatpants' (garment_type='jacket') on Pants tab must match waist/hip."""
    chart = """
    Size | Waist Size | waist extended | Hip Size | Length
    XS | 72 | 98 | 104.5 | 101.2
    S | 75 | 102 | 108.5 | 102.6
    M | 78 | 106 | 112.5 | 104
    L | 82 | 111 | 117.5 | 105.4
    XL | 86 | 116 | 122.5 | 106.8
    XXL | 90 | 121 | 127.5 | 108.2
    """
    result = _heuristic_match(
        chart_text=chart,
        measurements={"chest": 96.9, "waist": 84, "hip": 93.6},
        garment_type="jacket",
    )
    assert result is not None
    assert result["recommended_size"] == "M"
    assert "0 cm" not in result["reasoning"]


def test_aliexpress_inches_chart_explicit_units_picks_m_not_2xl():
    """AliExpress Size Guide modal in IN with explicit 'Units: in' header must convert in→cm and recommend M."""
    chart = """Units: in
    Size | UK Size | Waist Size | Hip Size | Length(Bottoms)
    M | 10 | 29.13 | 42.52 | 40.16
    L | 12 | 30.71 | 44.49 | 40.94
    1XL | 14 | 32.28 | 46.46 | 41.73
    2XL | 16 | 33.86 | 48.43 | 42.52
    """
    result = _heuristic_match(
        chart_text=chart,
        measurements={"waist": 69, "hip": 94.8, "chest": 88},
        garment_type="pants",
    )
    assert result is not None
    assert result["recommended_size"] == "M"
    assert result["size_chart_units"] == "in"


def test_aliexpress_inches_chart_without_label_picks_m_not_2xl():
    """AliExpress Size Guide modal in IN with no unit text must infer inches (length<=52, 2-dec values), not flat cm."""
    chart = """
    Size | UK Size | Waist Size | Hip Size | Length(Bottoms)
    M | 10 | 29.13 | 42.52 | 40.16
    L | 12 | 30.71 | 44.49 | 40.94
    1XL | 14 | 32.28 | 46.46 | 41.73
    2XL | 16 | 33.86 | 48.43 | 42.52
    """
    result = _heuristic_match(
        chart_text=chart,
        measurements={"waist": 69, "hip": 94.8, "chest": 88},
        garment_type="pants",
    )
    assert result is not None
    assert result["recommended_size"] == "M"
    assert result["size_chart_units"] == "in"
