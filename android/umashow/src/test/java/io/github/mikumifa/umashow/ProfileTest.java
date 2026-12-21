package io.github.mikumifa.umashow;

import org.junit.Test;
import org.junit.Rule;
import org.junit.rules.TemporaryFolder;
import java.io.*;
import static org.junit.Assert.*;

public class ProfileTest {
    @Test
    public void mapsSplitPaneThroughCompatibilityScaleWithoutStretching() {
        SplitSize base = new SplitSize(1144, 1440);
        SplitSize full = base.fill(763, 1440);
        assertEquals(1144, full.width);
        assertEquals(2159, full.height);
        SplitSize actual = full.fit(763, 1440);
        assertEquals(763, actual.width);
        assertEquals(1440, actual.height);
        SplitSize fallback = base.fit(763, 1440);
        assertEquals(763, fallback.width);
        assertEquals(960, fallback.height);
        SplitSize wide = new SplitSize(1440, 1144).fill(1440, 763);
        assertEquals(2159, wide.width);
        assertEquals(1144, wide.height);
    }

    @Test
    public void followsDividerAcrossScaledEqualAndCenteredPanes() {
        SplitSize base = new SplitSize(1144, 1440);
        for (int width : new int[] {763, 786, 947, 1060, 1144, 1342, 1526, 1144, 763}) {
            SplitSize expanded = base.expandedFor(Math.max(0, (width - 1144) / 2), 0, width, 1440);
            if (width == 1144) {
                assertNull(expanded);
                continue;
            }
            assertNotNull(expanded);
            SplitSize rendered = expanded.fit(width, 1440);
            assertEquals(width, rendered.width);
            assertEquals(1440, rendered.height);
        }
        assertNull(base.expandedFor(0, 0, 1342, 1440));
        assertNull(base.expandedFor(0, 0, 1144, 1520));
        assertNull(base.expandedFor(0, 0, 0, 0));
    }
    @Test
    public void recomputesFromVirtualDisplayAfterRotationInsteadOfScalingThePreviousFrame() {
        SplitSize rotated = new SplitSize(1440, 1144);
        SplitSize expanded = rotated.expandedFor(0, 114, 1526, 1440);
        assertNotNull(expanded);
        assertEquals(1440, expanded.width);
        assertEquals(1359, expanded.height);
        SplitSize full = new SplitSize(1440, 2304);
        for (int i = 0; i < 3; ++i) {
            assertEquals(2442, full.expandedFor(313, 0, 1526, 1440).width);
            assertEquals(2718, full.expandedFor(0, 110, 763, 1440).height);
        }
    }

    @Rule public TemporaryFolder temp = new TemporaryFolder();
    @Test
    public void boundsHistoryAndKeepsConcurrentTimestampsDistinct() throws Exception {
        File dir = temp.newFolder();
        for (int i = 0; i < 22; i++) PacketHistory.record(dir, 1000, new byte[] {1});
        File[] records = PacketHistory.list(dir);
        assertEquals(20, records.length);
        assertEquals("1021.msgpack", records[0].getName());
        assertEquals("1002.msgpack", records[19].getName());
    }
    @Test
    public void rejectsOversizedFiles() throws Exception {
        var bytes = new ByteArrayInputStream(new byte[100]);
        try {
            ProfileFiles.copy(bytes, new ByteArrayOutputStream(), 99);
            fail("oversized file was accepted");
        } catch (IOException expected) {
        }
    }
}
