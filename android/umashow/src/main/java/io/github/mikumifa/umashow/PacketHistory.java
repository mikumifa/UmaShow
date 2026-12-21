package io.github.mikumifa.umashow;

import java.io.*;
import java.util.Arrays;
import java.util.Comparator;

final class PacketHistory {
    private static long timestamp(File file) {
        String name = file.getName();
        return Long.parseLong(name.substring(0, name.indexOf('.')));
    }

    static File[] list(File dir) {
        File[] files = dir.listFiles((d, name) -> name.matches("[0-9]+[.]msgpack"));
        if (files == null)
            return new File[0];
        Arrays.sort(files, Comparator.comparingLong(PacketHistory::timestamp).reversed());
        return files;
    }

    static synchronized void record(File dir, long millis, byte[] packet) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs())
            throw new IOException("Cannot create packet directory");
        File[] old = list(dir);
        if (old.length != 0)
            millis = Math.max(millis, timestamp(old[0]) + 1);
        File output = new File(dir, millis + ".msgpack");
        File temp = new File(dir, "packet.tmp");
        try (var stream = new FileOutputStream(temp)) {
            stream.write(packet);
        }
        if (!temp.renameTo(output))
            throw new IOException("Cannot save packet");
        long bytes = packet.length;
        int count = 1;
        for (File f : old) {
            bytes += f.length();
            if (++count > 20 || bytes > 32L * 1024 * 1024)
                f.delete();
        }
    }
}
