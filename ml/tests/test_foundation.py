from ml.evaluation.metrics import classification_metrics
from ml.features.extractor import extract_features
from ml.inference.pipeline import TemporalInferencePipeline
from ml.preprocessing.split import subject_independent_split


def test_subjects_never_cross_partitions():
    samples = [
        {"subject_id": "patient-a", "value": 1},
        {"subject_id": "patient-b", "value": 2},
        {"subject_id": "patient-c", "value": 3},
    ]
    split = subject_independent_split(
        samples,
        train_subjects={"patient-a"},
        validation_subjects={"patient-b"},
        test_subjects={"patient-c"},
    )
    assert {item["subject_id"] for item in split.train} == {"patient-a"}
    assert {item["subject_id"] for item in split.validation} == {"patient-b"}
    assert {item["subject_id"] for item in split.test} == {"patient-c"}


def test_incomplete_window_returns_uncertain():
    sample = extract_features({"tracking_confidence": 1.0})
    result = TemporalInferencePipeline(None, window_size=2).predict([sample])
    assert result.status == "UNCERTAIN"


def test_metrics_include_per_class_results():
    result = classification_metrics(["GOOD", "CRITICAL"], ["GOOD", "GOOD"])
    assert result["accuracy"] == 0.5
    assert set(result["labels"]) == {"GOOD", "CRITICAL"}
