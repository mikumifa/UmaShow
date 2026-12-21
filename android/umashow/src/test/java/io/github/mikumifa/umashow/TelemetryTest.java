package io.github.mikumifa.umashow;

import org.junit.Test;
import org.msgpack.core.MessagePack;
import org.msgpack.value.Value;
import static org.junit.Assert.*;
import static org.msgpack.value.ValueFactory.*;

public class TelemetryTest {
    private byte[] project(Value data) throws Exception {
        try (var out = MessagePack.newDefaultBufferPacker()) {
            out.packMapHeader(3);
            out.packString("response_code").packInt(1);
            out.packString("data_headers").packMapHeader(3);
            out.packString("viewer_id").packInt(7);
            out.packString("sid").packString("ignored");
            out.packString("buma_session_token").packString("ignored");
            out.packString("data").packValue(data);
            return Telemetry.select(out.toByteArray());
        }
    }

    @Test public void discardsLoginData() throws Exception {
        assertNull(project(newMap(newString("user_info"), newMap(new Value[0]))));
        byte[] result = project(newMap(newString("arc_data_set"), newMap(new Value[0]),
            newString("chara_info"), newMap(new Value[0]), newString("access_key"), newString("ignored")));
        try (var input = MessagePack.newDefaultUnpacker(result)) {
            Value packet = input.unpackValue();
            assertFalse(packet.toJson().contains("ignored"));
            assertEquals(7, packet.asMapValue().map().get(newString("data_headers"))
                .asMapValue().map().get(newString("viewer_id")).asIntegerValue().asInt());
        }
    }

    @Test public void preservesRaceEnvelopesAndMergeKeys() throws Exception {
        Value races = newArray(
            newMap(newString("race_scenario"), newString("test"), newString("race_horse_data_array"), newArray()),
            newMap(newString("race_history_info_array"), newArray(), newString("room_id"), newInteger(2)),
            newMap(newString("room_info"), newMap(new Value[0]), newString("race_horse_data_array"), newArray()),
            newMap(newString("room_user_array"), newArray(), newString("race_num"), newInteger(4),
                newString("race_result_info"), newMap(new Value[0])));
        try (var input = MessagePack.newDefaultUnpacker(project(races))) {
            assertEquals(races, input.unpackValue().asMapValue().map().get(newString("data")));
        }
    }
}
