"""Pure unit tests for app.services.thermal_lexicons re-exports (ADR-0041)."""
from __future__ import annotations

from app.services import thermal_comfort, thermal_lexicons


def test_thermal_comfort_reexports_lexicons_by_reference():
    names = [
        "_HIGH_EXERTION_KEYWORDS",
        "_WIND_SHADE_KEYWORDS",
        "_SUNNY_KEYWORDS",
        "_HEAVY_COAT_KEYWORDS",
        "_LIGHT_LAYER_KEYWORDS",
        "_VEST_WORD_RE",
        "_VEST_WAISTCOAT_KEYWORDS",
        "_INSULATED_VEST_KEYWORDS",
        "_TAILORED_WAISTCOAT_KEYWORDS",
        "_RAIN_CONDITION_KEYWORDS",
        "_WARM_TOP_KEYWORDS",
        "_SWEAT_OR_KNIT_KEYWORDS",
        "_SLEEVELESS_KEYWORDS",
        "_SHORT_TEE_KEYWORDS",
        "_EXPLICIT_RAINWEAR_KEYWORDS",
        "_TECHNICAL_WEATHER_SHELL_KEYWORDS",
        "_RAIN_SHELL_KEYWORDS",
    ]
    for name in names:
        assert getattr(thermal_comfort, name) is getattr(thermal_lexicons, name), name
    assert thermal_lexicons._VEST_WORD_RE.search("puffer vest")
    assert not thermal_lexicons._VEST_WORD_RE.search("harvest")


def test_rain_shell_includes_explicit_and_technical_rainwear():
    assert set(thermal_lexicons._EXPLICIT_RAINWEAR_KEYWORDS).issubset(thermal_lexicons._RAIN_SHELL_KEYWORDS)
    assert set(thermal_lexicons._TECHNICAL_WEATHER_SHELL_KEYWORDS).issubset(thermal_lexicons._RAIN_SHELL_KEYWORDS)
