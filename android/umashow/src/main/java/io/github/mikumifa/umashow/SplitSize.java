package io.github.mikumifa.umashow;

/** Convert between the activity's virtual window and the physical split pane. */
final class SplitSize {
    final int width, height;

    SplitSize(int width, int height) {
        this.width = width;
        this.height = height;
    }

    SplitSize fit(int availableWidth, int availableHeight) {
        double scale = Math.min((double) availableWidth / width, (double) availableHeight / height);
        return new SplitSize((int) Math.round(width * scale), (int) Math.round(height * scale));
    }

    SplitSize fill(int paneWidth, int paneHeight) {
        double inverse = Math.max((double) width / paneWidth, (double) height / paneHeight);
        return new SplitSize((int) Math.round(paneWidth * inverse), (int) Math.round(paneHeight * inverse));
    }

    // In a larger pane the OS can stop scaling and center the same virtual display
    // between two side bars. Do not interpret ordinary system insets as letterboxing.
    SplitSize expandedFor(int left, int top, int paneWidth, int paneHeight) {
        if (width < 200 || height < 200 || paneWidth < 200 || paneHeight < 200)
            return null;
        boolean scaled = width > paneWidth + 8 || height > paneHeight + 8;
        SplitSize visible = fit(paneWidth, paneHeight);
        boolean centeredWidth = left > 0 && Math.abs(visible.width + 2 * left - paneWidth) <= 2
            && Math.abs(visible.height - paneHeight) <= 2;
        boolean centeredHeight = top > 0 && Math.abs(visible.height + 2 * top - paneHeight) <= 2
            && Math.abs(visible.width - paneWidth) <= 2;
        if (!scaled && !centeredWidth && !centeredHeight)
            return null;
        SplitSize result = fill(paneWidth, paneHeight);
        if (result.width > 8192 || result.height > 8192
            || (result.width <= width + 2 && result.height <= height + 2))
            return null;
        return result;
    }
}
