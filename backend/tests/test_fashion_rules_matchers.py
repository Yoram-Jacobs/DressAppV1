"""Pure zero-mock tests for fashion_rules_matchers (ADR-0035)."""

from __future__ import annotations

from app.services import fashion_rules_matchers, fashion_rules_rag


def test_reexported_by_reference():
    assert fashion_rules_rag._has_keyword is fashion_rules_matchers._has_keyword
    assert fashion_rules_rag.is_mourning_or_funeral_context is fashion_rules_matchers.is_mourning_or_funeral_context
    assert fashion_rules_rag._extract_user_profile_signals is fashion_rules_matchers._extract_user_profile_signals


def test_mourning_and_multilingual_keyword_matching():
    assert fashion_rules_matchers.is_mourning_or_funeral_context("Going to a funeral tomorrow") is True
    assert fashion_rules_matchers.is_mourning_or_funeral_context("שבעה") is True
    # Town-name false-positive guards
    assert fashion_rules_matchers.is_mourning_or_funeral_context("Driving to משמר השבעה") is False
    assert fashion_rules_matchers.is_mourning_or_funeral_context("Meeting in באר שבע") is False
    assert fashion_rules_matchers.is_mourning_or_funeral_context("Casual brunch") is False
