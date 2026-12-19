# ADR-0041: Extract `ThermalLexicons` from `thermal_comfort.py`

- **Status**: Accepted
- **Date**: 2026-12-19

## Context
`backend/app/services/thermal_comfort.py` (1,350L) placed 16 static 13-language keyword tuples and `_VEST_WORD_RE` inline at the top of the module alongside ASHRAE 55 thermal comfort physics and layering logic.

## Decision
- Create `backend/app/services/thermal_lexicons.py` holding all 16 keyword tuples and `_VEST_WORD_RE` verbatim.
- Re-import all 17 symbols by reference in `backend/app/services/thermal_comfort.py` (mirroring ADR-0026 and ADR-0034).
- Add `backend/tests/test_thermal_lexicons.py` verifying identity re-exports and subset invariants.

## Consequences
- `thermal_comfort.py` drops by ~158 lines.
- Multilingual weather/garment vocab evolves separately from comfort physics with zero risk of circular imports.
