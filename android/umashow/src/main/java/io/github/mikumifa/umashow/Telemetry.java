package io.github.mikumifa.umashow;

import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.msgpack.core.MessagePack;
import org.msgpack.value.Value;
import org.msgpack.value.ValueFactory;

// Project before crossing the process boundary. Never forward arbitrary headers,
// login responses, or request data. Keep all three race envelopes intact.
final class Telemetry {
    private static final Set<String> FIELDS = new HashSet<>(Arrays.asList(
        "chara_info", "home_info", "arc_data_set", "arc_data_set_load", "single_mode_load_common", "command_result", "race_start_info",
        "unchecked_event_array", "race_condition_array", "race_result", "race_result_info",
        "result_info", "race_scenario", "race_horse_data_array", "room_info", "room_id", "race_num",
        "room_user_array", "race_history_info_array", "practice_partner_owner_info_array",
        "random_seed", "race_instance_id", "weather", "ground_condition", "season", "race_time",
        "entry_num", "current_entry_num", "start_time",
        "trained_chara", "trained_chara_array", "succession_trained_chara_data",
        "league_ranking_array", "team_ranking_array", "user_ranking_array"
    ));

    private static Value project(Value value, boolean headers) {
        Map<Value, Value> out = new LinkedHashMap<>();
        if (value != null && value.isMapValue()) {
            for (Map.Entry<Value, Value> entry : value.asMapValue().entrySet()) {
                String key = entry.getKey().toString();
                if (headers ? key.equals("viewer_id") || key.equals("servertime")
                        : FIELDS.contains(key) || key.matches("ranking_array[0-9]*")) {
                    out.put(entry.getKey(), entry.getValue());
                }
            }
        }
        return ValueFactory.newMap(out);
    }

    static byte[] select(byte[] packet) throws IOException {
        try (var input = MessagePack.newDefaultUnpacker(packet);
             var output = MessagePack.newDefaultBufferPacker()) {
            Value root = input.unpackValue();
            if (!root.isMapValue()) return null;
            Map<Value, Value> map = root.asMapValue().map();
            Value raw = map.get(ValueFactory.newString("data"));
            if (raw == null) return null;
            Value data;
            if (raw.isArrayValue()) {
                var list = new java.util.ArrayList<Value>();
                for (Value item : raw.asArrayValue()) {
                    Value nested = item.isMapValue() ? item.asMapValue().map().get(ValueFactory.newString("data")) : null;
                    Value selected = project(nested == null ? item : nested, false);
                    if (selected.asMapValue().size() > 0) list.add(selected);
                }
                if (list.isEmpty()) return null;
                data = ValueFactory.newArray(list);
            } else {
                data = project(raw, false);
                if (data.asMapValue().size() == 0) return null;
                // Generic metadata alone is not a game event.
                if (data.asMapValue().keySet().stream().noneMatch(k -> {
                    String name = k.toString();
                    return name.contains("chara") || name.contains("ranking") || name.startsWith("arc_")
                        || name.startsWith("single_mode_") || name.startsWith("race_") || name.equals("result_info")
                        || name.equals("room_info") || name.equals("unchecked_event_array");
                })) return null;
            }
            output.packMapHeader(3);
            output.packString("response_code").packValue(map.getOrDefault(
                ValueFactory.newString("response_code"), ValueFactory.newInteger(0)));
            output.packString("data_headers").packValue(project(map.get(ValueFactory.newString("data_headers")), true));
            output.packString("data").packValue(data);
            return output.toByteArray();
        }
    }
}
