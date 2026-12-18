"""
backend/tests/test_tester_provider_switch.py

Verifies that all tiers and tester presets resolve to Google Gemini (gemini-3.5-flash-lite)
now that self-hosted Gemma/Eyes runtime routing is retired (ADR-0006), while testers
can still supply custom Google Gemini models or keys.
"""
import pytest
from unittest.mock import AsyncMock, patch

from app.services.auth import is_tester_user, resolve_effective_provider
from app.services.llm_gateway import call_main_llm
from app.services.vision.service import get_garment_vision_service
from app.services.stylist_brain import stylist_brain_service, reset_stylist_brain_service, GeminiStylistBrain


@pytest.fixture
def tester_user_dressapp():
    return {
        "id": "tester-123",
        "email": "tester@dressapp.co",
        "roles": ["user", "tester"],
        "subscription": {
            "is_active": True,
            "tier": "professional",
            "plan_type": "tester",
            "is_tester": True,
        },
        "ai_configuration": {
            "provider_mode": "dressapp",
            "selected_provider": "dressapp",
            "selected_model": "Eyes v1",
            "custom_keys": {},
        },
    }


@pytest.fixture
def tester_user_gemini():
    return {
        "id": "tester-123",
        "email": "tester@dressapp.co",
        "roles": ["user", "tester"],
        "subscription": {
            "is_active": True,
            "tier": "professional",
            "plan_type": "tester",
            "is_tester": True,
        },
        "ai_configuration": {
            "provider_mode": "custom_keys",
            "selected_provider": "google_ai",
            "selected_model": "gemini-3.5-flash",
            "custom_keys": {},
        },
    }


@pytest.fixture
def regular_user():
    return {
        "id": "regular-456",
        "email": "regular@example.com",
        "roles": ["user"],
        "subscription": {
            "is_active": False,
            "tier": "free",
            "plan_type": "free",
            "is_tester": False,
        },
        "ai_configuration": {
            "provider_mode": "dressapp",
            "selected_provider": "dressapp",
            "selected_model": "Eyes v1",
            "custom_keys": {},
        },
    }


@pytest.fixture
def manager_user():
    return {
        "id": "manager-789",
        "email": "manager@example.com",
        "roles": ["user"],
        "subscription": {
            "is_active": True,
            "tier": "manager",
            "plan_type": "monthly",
            "is_tester": False,
        },
        "ai_configuration": {
            "provider_mode": "dressapp",
            "selected_provider": "dressapp",
            "selected_model": "Eyes v1",
            "custom_keys": {},
        },
    }


def test_is_tester_user(tester_user_dressapp, regular_user, manager_user):
    assert is_tester_user(tester_user_dressapp) is True
    assert is_tester_user(regular_user) is False
    assert is_tester_user(manager_user) is False
    assert is_tester_user(None) is False


def test_resolve_effective_provider_standardized_on_gemini(
    tester_user_dressapp, tester_user_gemini, regular_user, manager_user
):
    from app.services.auth import resolve_user_ai_model, resolve_user_ai_provider

    assert resolve_effective_provider(tester_user_dressapp) == "gemini"
    assert resolve_effective_provider(tester_user_gemini) == "gemini"
    assert resolve_effective_provider(regular_user) == "gemini"
    assert resolve_effective_provider(manager_user) == "gemini"

    for target_user in (tester_user_dressapp, tester_user_gemini, regular_user, manager_user):
        assert resolve_user_ai_provider(target_user) == "gemini"
        assert resolve_user_ai_model(target_user) == "gemini-3.5-flash-lite"


@pytest.mark.anyio
async def test_llm_gateway_routes_all_users_to_gemini(
    tester_user_dressapp, tester_user_gemini, regular_user, manager_user
):
    for target_user in (tester_user_dressapp, tester_user_gemini, regular_user, manager_user):
        with patch("app.services.gemini_client.GeminiClient.text", new_callable=AsyncMock) as mock_gemini, \
             patch("app.config.settings.GEMINI_API_KEY", "test_key"):
            mock_gemini.return_value = '{"result": "gemini output"}'
            res = await call_main_llm(
                user_text="Suggest outfit",
                user=target_user,
            )
            assert res == '{"result": "gemini output"}'
            mock_gemini.assert_awaited_once()
            assert mock_gemini.await_args.kwargs["model"] == "gemini-3.5-flash-lite"


def test_vision_service_tester_and_tiers(tester_user_dressapp, tester_user_gemini, regular_user, manager_user):
    with patch("app.config.settings.GEMINI_API_KEY", "test_gemini_key"):
        v_tester = get_garment_vision_service(user=tester_user_dressapp)
        assert v_tester.provider == "gemini"
        assert v_tester.model == "gemini-3.5-flash-lite"

        v_tester_gem = get_garment_vision_service(user=tester_user_gemini)
        assert v_tester_gem.provider == "gemini"

        v_reg = get_garment_vision_service(user=regular_user)
        assert v_reg.provider == "gemini"
        assert v_reg.model == "gemini-3.5-flash-lite"
        assert v_reg.crop_model == "gemini-3.5-flash-lite"
        assert v_reg.detect_model == "gemini-3.5-flash-lite"

        v_mgr = get_garment_vision_service(user=manager_user)
        assert v_mgr.provider == "gemini"
        assert v_mgr.model == "gemini-3.5-flash-lite"
        assert v_mgr.crop_model == "gemini-3.5-flash-lite"
        assert v_mgr.detect_model == "gemini-3.5-flash-lite"

        dev_user = {"id": "dev-1", "email": "dressappdeveloper@gmail.com"}
        v_dev = get_garment_vision_service(user=dev_user)
        assert v_dev.provider == "gemini"


def test_stylist_brain_tester_and_tiers(tester_user_dressapp, tester_user_gemini, regular_user, manager_user):
    reset_stylist_brain_service()

    with patch("app.config.settings.GEMINI_API_KEY", "test_gemini_key"):
        for target_user in (tester_user_dressapp, tester_user_gemini, regular_user, manager_user):
            brain = stylist_brain_service(user=target_user)
            assert isinstance(brain, GeminiStylistBrain)
            assert brain.provider_name == "gemini"
            assert brain._svc.model == "gemini-3.5-flash-lite"


def test_gemini_client_normalises_retired_25_flash_and_lite():
    from app.services.gemini_client import _normalise_model, DEFAULT_VISION_MODEL
    assert _normalise_model("gemini-2.5-flash-lite") == DEFAULT_VISION_MODEL
    assert _normalise_model("models/gemini-2.5-flash-lite") == DEFAULT_VISION_MODEL
    assert _normalise_model("gemini-2.5-flash") == DEFAULT_VISION_MODEL
    assert _normalise_model("models/gemini-2.5-flash") == DEFAULT_VISION_MODEL
    assert _normalise_model("Eyes v1") == DEFAULT_VISION_MODEL
