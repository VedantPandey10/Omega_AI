from collections import Counter


def classification_metrics(actual: list[str], predicted: list[str]) -> dict[str, object]:
    """Compute transparent multiclass metrics without a heavyweight dependency."""
    if len(actual) != len(predicted) or not actual:
        raise ValueError("actual and predicted must be non-empty and equally sized")

    labels = sorted(set(actual) | set(predicted))
    matrix = {label: Counter() for label in labels}
    for expected, observed in zip(actual, predicted):
        matrix[expected][observed] += 1

    accuracy = sum(expected == observed for expected, observed in zip(actual, predicted)) / len(actual)
    per_class: dict[str, dict[str, float]] = {}
    for label in labels:
        true_positive = matrix[label][label]
        false_positive = sum(matrix[other][label] for other in labels if other != label)
        false_negative = sum(matrix[label][other] for other in labels if other != label)
        precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
        recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[label] = {"precision": precision, "recall": recall, "f1": f1}

    return {"accuracy": accuracy, "labels": labels, "per_class": per_class, "confusion_matrix": matrix}
