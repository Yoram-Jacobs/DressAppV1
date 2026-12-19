"""Pure Closet Repair & Backfill helpers (ADR-0025).

Consolidates NDJSON line encoding, Mongo projections for hash repair,
and summary payloads so ``closet/repairs.py`` stays focused on HTTP streaming.
"""

from __future__ import annotations

import json
from typing import Any


def ndjson_line(payload: dict[str, Any]) -> str:
    """Serialize a dict as a single NDJSON line."""
    return json.dumps(payload, default=str) + "\n"


def build_repair_hash_projection() -> dict[str, int]:
    """Minimal projection for authoritative hash repair (excludes heavy thumbnails)."""
    return {
        "_id": 0,
        "id": 1,
        "clean_image_url": 1,
        "cutout_url": 1,
        "reconstructed_image_url": 1,
        "original_image_url": 1,
        "segmented_image_url": 1,
        "source_sha256": 1,
        "source_phash": 1,
        "source_color_sig": 1,
    }


def build_repair_summary(
    *,
    scanned: int,
    repaired: int,
    cleared: int,
    unchanged: int,
    skipped: int,
    failed: int,
    wrote_db: bool,
) -> dict[str, Any]:
    """Canonical ``done`` frame for NDJSON hash-repair streams."""
    return {
        "type": "done",
        "scanned": scanned,
        "repaired": repaired,
        "cleared": cleared,
        "unchanged": unchanged,
        "skipped": skipped,
        "failed": failed,
        "wrote_db": wrote_db,
    }
