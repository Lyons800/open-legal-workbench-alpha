"""Compatibility entry for the owned document-candidate runtime."""
from pathlib import Path
_implementation = Path(__file__).resolve().parents[3] / 'services/document-candidates/confined-candidate-proof/validation_bootstrap.py'
# Execute in the actual module namespace so imports and patched limits share one authority.
__file__ = str(_implementation)
exec(compile(_implementation.read_bytes(), __file__, 'exec'), globals())
