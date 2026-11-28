package com.example.agent.state;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Shared ADK session state keys, status constants, and deterministic state helpers
 * for multi-agent collaboration.
 */
public final class CollaborationState {

    // State keys
    public static final String TASK_GOAL = "task_goal";
    public static final String COMPLETION_CRITERIA = "completion_criteria";
    public static final String TASK_STATUS = "task_status";
    public static final String NEXT_AGENT = "next_agent";
    public static final String FROM_AGENT = "from_agent";
    public static final String PENDING_PROMPT = "pending_prompt";
    public static final String DIRECT_REPLY_GUIDANCE = "direct_reply_guidance";
    public static final String TURN_COUNT = "turn_count";
    public static final String LAST_HANDOFF_TURN = "last_handoff_turn";
    public static final String REVIEW_ROUNDS = "review_rounds";
    public static final String REVIEW_FEEDBACK = "review_feedback";
    public static final String REVIEW_NOTES = "review_notes";
    public static final String COLLABORATION_TRANSCRIPT = "collaboration_transcript";
    public static final String DELIVERABLES = "deliverables";
    public static final String DELIVERABLES_SUMMARY = "deliverables_summary";
    public static final String FINAL_RESPONSE = "final_response";

    // Task status values
    public static final String STATUS_INTAKE = "INTAKE";
    public static final String STATUS_IN_PROGRESS = "IN_PROGRESS";
    public static final String STATUS_IN_REVIEW = "IN_REVIEW";
    public static final String STATUS_REVISION_REQUESTED = "REVISION_REQUESTED";
    public static final String STATUS_APPROVED = "APPROVED";
    public static final String STATUS_DIRECT_REPLY = "DIRECT_REPLY";

    public static final String EMPTY_DELIVERABLES_PLACEHOLDER = "(none yet)";

    private CollaborationState() {
    }

    /**
     * Resets all per-turn workflow keys before intake runs on a new user message.
     */
    public static void resetForNewTurn(Map<String, Object> state) {
        if (state == null) {
            return;
        }
        state.put(TASK_GOAL, "");
        state.put(COMPLETION_CRITERIA, "");
        state.put(TASK_STATUS, STATUS_INTAKE);
        state.put(NEXT_AGENT, "");
        state.put(FROM_AGENT, "");
        state.put(PENDING_PROMPT, "");
        state.put(DIRECT_REPLY_GUIDANCE, "");
        state.put(TURN_COUNT, 0);
        state.put(LAST_HANDOFF_TURN, 0);
        state.put(REVIEW_ROUNDS, 0);
        state.put(REVIEW_FEEDBACK, "");
        state.put(REVIEW_NOTES, "");
        state.put(COLLABORATION_TRANSCRIPT, "");
        state.put(DELIVERABLES, new LinkedHashMap<String, String>());
        state.put(DELIVERABLES_SUMMARY, EMPTY_DELIVERABLES_PLACEHOLDER);
        state.put(FINAL_RESPONSE, "");
    }

    public static String getString(Map<String, Object> state, String key, String defaultValue) {
        if (state == null || key == null) {
            return defaultValue;
        }
        Object value = state.get(key);
        if (value == null) {
            return defaultValue;
        }
        return value instanceof String s ? s : String.valueOf(value);
    }

    public static int getInt(Map<String, Object> state, String key, int defaultValue) {
        if (state == null || key == null) {
            return defaultValue;
        }
        Object value = state.get(key);
        if (value instanceof Number number) {
            return number.intValue();
        }
        if (value instanceof String s && !s.isBlank()) {
            try {
                return Integer.parseInt(s.trim());
            } catch (NumberFormatException ignored) {
                return defaultValue;
            }
        }
        return defaultValue;
    }

    public static Map<String, String> getDeliverablesCopy(Map<String, Object> state) {
        Map<String, String> copy = new LinkedHashMap<>();
        if (state == null) {
            return copy;
        }
        Object raw = state.get(DELIVERABLES);
        if (raw instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null) {
                    copy.put(String.valueOf(entry.getKey()), String.valueOf(entry.getValue()));
                }
            }
        }
        return copy;
    }

    public static String formatDeliverables(Map<String, String> deliverables) {
        if (deliverables == null || deliverables.isEmpty()) {
            return EMPTY_DELIVERABLES_PLACEHOLDER;
        }
        StringBuilder sb = new StringBuilder();
        boolean first = true;
        for (Map.Entry<String, String> entry : deliverables.entrySet()) {
            if (!first) {
                sb.append("\n\n---\n\n");
            }
            first = false;
            sb.append("### ").append(entry.getKey()).append('\n')
                    .append(entry.getValue());
        }
        return sb.toString();
    }

    public static String appendTranscript(
            Map<String, Object> state,
            String from,
            String to,
            String action,
            String message) {
        String existing = getString(state, COLLABORATION_TRANSCRIPT, "");
        String safeFrom = (from == null || from.isBlank()) ? "system" : from.trim();
        String safeTo = (to == null || to.isBlank()) ? "workspace" : to.trim();
        String safeAction = (action == null || action.isBlank()) ? "event" : action.trim();
        String safeMessage = (message == null) ? "" : message.trim().replaceAll("\\s+", " ");

        String line = String.format("- [%s -> %s] (%s): %s", safeFrom, safeTo, safeAction, safeMessage);
        String updated = existing.isBlank() ? line : existing + "\n" + line;
        if (state != null) {
            state.put(COLLABORATION_TRANSCRIPT, updated);
        }
        return updated;
    }

    public static String normalizeAgentName(String raw) {
        if (raw == null) {
            return "";
        }
        return raw.trim()
                .toLowerCase(Locale.ROOT)
                .replace('_', '-')
                .replaceAll("\\s+", "-");
    }
}
