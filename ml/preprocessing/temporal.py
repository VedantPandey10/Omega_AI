from collections import deque
from collections.abc import Iterable

from ml.features.schema import FeatureVector


class TemporalWindow:
    """Fixed-size rolling window; incomplete windows are never classified."""

    def __init__(self, size: int = 200):
        if size < 1:
            raise ValueError("Window size must be positive")
        self.size = size
        self._items: deque[FeatureVector] = deque(maxlen=size)

    def add(self, item: FeatureVector) -> None:
        self._items.append(item)

    def extend(self, items: Iterable[FeatureVector]) -> None:
        for item in items:
            self.add(item)

    @property
    def ready(self) -> bool:
        return len(self._items) == self.size

    def values(self) -> tuple[FeatureVector, ...]:
        return tuple(self._items)

    def mean_tracking_confidence(self) -> float:
        if not self._items:
            return 0.0
        return sum(item.tracking_confidence for item in self._items) / len(self._items)
