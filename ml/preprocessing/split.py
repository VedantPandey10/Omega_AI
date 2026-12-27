from collections import defaultdict
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class SubjectSplit:
    train: tuple[Any, ...]
    validation: tuple[Any, ...]
    test: tuple[Any, ...]


def subject_independent_split(
    samples: list[Any],
    subject_key: str = "subject_id",
    train_subjects: set[str] | None = None,
    validation_subjects: set[str] | None = None,
    test_subjects: set[str] | None = None,
) -> SubjectSplit:
    """Split samples by subject so a subject never crosses dataset partitions."""
    groups: dict[str, list[Any]] = defaultdict(list)
    for sample in samples:
        subject = sample.get(subject_key) if isinstance(sample, dict) else getattr(sample, subject_key)
        if not subject:
            raise ValueError(f"Every sample must provide {subject_key}")
        groups[str(subject)].append(sample)

    subjects = set(groups)
    train_subjects = train_subjects or set()
    validation_subjects = validation_subjects or set()
    test_subjects = test_subjects or set()
    assigned = train_subjects | validation_subjects | test_subjects
    if assigned != subjects or len(assigned) != len(train_subjects) + len(validation_subjects) + len(test_subjects):
        raise ValueError("Train, validation, and test subjects must partition all subjects exactly")

    def flatten(selected: set[str]) -> tuple[Any, ...]:
        return tuple(item for subject in sorted(selected) for item in groups[subject])

    return SubjectSplit(flatten(train_subjects), flatten(validation_subjects), flatten(test_subjects))
