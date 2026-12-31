"""Upper-tail means on completed careers. Percent always denotes the retained share."""
import numpy as np


LEVELS = (100, 80, 60, 40, 20)


def upper(scores, percent):
    """Exact empirical upper-tail mean, splitting the boundary observation if needed."""
    values = np.asarray(scores, dtype=np.float64)
    if (values.ndim != 1 or not len(values) or not np.isfinite(values).all()
            or not 0 < percent <= 100):
        raise ValueError("Expected finite one-dimensional scores and 0 < percent <= 100")
    n = len(values)
    k = n - int(np.ceil(n * percent / 100))
    cutoff = np.partition(values, k)[k]
    # The mean of these contributions equals the fractional top-k mean.
    return float(cutoff), cutoff + np.maximum(values - cutoff, 0.) * (100. / percent)


def compare(scores, baseline, percent):
    cutoff, value = upper(scores, percent)
    base_cutoff, base = upper(baseline, percent)
    if len(value) != len(base) or len(value) < 2:
        raise ValueError("Paired scores must cover the same two or more careers")
    # Each policy ranks its own outcomes. Paired influence-function interval
    # on all shared seeds, not on the intersection of the two retained sets.
    delta = value - base
    return dict(score=float(value.mean()), cutoff=cutoff, start=float(base.mean()),
                start_cutoff=base_cutoff, vs_start=float(delta.mean()),
                half95=float(1.96 * delta.std(ddof=1) / np.sqrt(len(value))))


def panel(scores, baseline):
    return {p: compare(scores, baseline, p) for p in LEVELS}
