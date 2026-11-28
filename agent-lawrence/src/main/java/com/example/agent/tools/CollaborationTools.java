package com.example.agent.tools;

import com.example.agent.config.AgentConfig;
import com.example.agent.state.CollaborationState;
import com.google.adk.tools.Annotations.Schema;
import com.google.adk.tools.BaseTool;
import com.google.adk.tools.FunctionTool;
import com.google.adk.tools.ToolContext;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Shared collaboration, workspace, and Chief of Staff review tools backed by ADK session state.
 *
 * <p>Every non-context parameter uses {@link Schema} and every {@link ToolContext} parameter is
 * named literally {@code toolContext} so ADK 1.14.0 strips it from the function schema and injects
 * it at runtime.
 */
public final class CollaborationTools {

    private CollaborationTools() {
    }

    public static List<BaseTool> intakeTools() {
        return List.of(
                FunctionTool.create(CollaborationTools.class, "startCollaboration"),
                FunctionTool.create(CollaborationTools.class, "markDirectReply"),
                FunctionTool.create(CollaborationTools.class, "readWorkspace"));
    }

    public static List<BaseTool> specialistTools() {
        return List.of(
                FunctionTool.create(CollaborationTools.class, "readWorkspace"),
                FunctionTool.create(CollaborationTools.class, "saveDeliverable"),
                FunctionTool.create(CollaborationTools.class, "promptAgent"),
                FunctionTool.create(CollaborationTools.class, "submitForChiefOfStaffReview"));
    }

    public static List<BaseTool> reviewerTools() {
        return List.of(
                FunctionTool.create(CollaborationTools.class, "readWorkspace"),
                FunctionTool.create(CollaborationTools.class, "requestRevision"),
                FunctionTool.create(CollaborationTools.class, "approveDeliverables"));
    }

    public static List<BaseTool> presenterTools() {
        return List.of(
                FunctionTool.create(CollaborationTools.class, "readWorkspace"));
    }

    @Schema(
            name = "startCollaboration",
            description = "Starts a multi-agent collaboration session by setting the goal, completion criteria, and initial specialist agent to run.")
    public static Map<String, Object> startCollaboration(
            @Schema(name = "taskGoal", description = "Clear statement of what the user wants accomplished.")
            String taskGoal,
            @Schema(name = "initialAgent", description = "Exact name of the starting specialist agent: social-media-manager, content-creation-manager, job-sourcer, or job-preparer.")
            String initialAgent,
            @Schema(name = "initialPrompt", description = "Actionable instructions for the starting specialist, including any peer collaborations needed.")
            String initialPrompt,
            @Schema(name = "completionCriteria", description = "Checklist of what must be completed before the Chief of Staff approves the deliverables.")
            String completionCriteria,
            ToolContext toolContext) {
        String normalizedTarget = CollaborationState.normalizeAgentName(initialAgent);
        if (!AgentConfig.SPECIALIST_AGENTS.contains(normalizedTarget)) {
            return errorMap(
                    "Invalid initialAgent '" + initialAgent + "'. Choose one of: " + AgentConfig.SPECIALIST_AGENTS);
        }
        if (taskGoal == null || taskGoal.isBlank()) {
            return errorMap("taskGoal must not be blank.");
        }
        if (initialPrompt == null || initialPrompt.isBlank()) {
            return errorMap("initialPrompt must not be blank.");
        }

        Map<String, Object> state = toolContext.state();
        String trimmedGoal = taskGoal.trim();
        String trimmedPrompt = initialPrompt.trim();
        String trimmedCriteria = (completionCriteria == null || completionCriteria.isBlank())
                ? "Fully address the user's request with accurate, well-structured deliverables."
                : completionCriteria.trim();

        state.put(CollaborationState.TASK_GOAL, trimmedGoal);
        state.put(CollaborationState.COMPLETION_CRITERIA, trimmedCriteria);
        state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_PROGRESS);
        state.put(CollaborationState.FROM_AGENT, AgentConfig.CHIEF_OF_STAFF_INTAKE);
        state.put(CollaborationState.NEXT_AGENT, normalizedTarget);
        state.put(CollaborationState.PENDING_PROMPT, trimmedPrompt);
        state.put(CollaborationState.REVIEW_FEEDBACK, "");
        state.put(CollaborationState.DIRECT_REPLY_GUIDANCE, "");

        CollaborationState.appendTranscript(
                state,
                AgentConfig.CHIEF_OF_STAFF_INTAKE,
                normalizedTarget,
                "start_collaboration",
                trimmedPrompt);

        toolContext.actions().setSkipSummarization(true);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "started");
        result.put("taskStatus", CollaborationState.STATUS_IN_PROGRESS);
        result.put("nextAgent", normalizedTarget);
        result.put("taskGoal", trimmedGoal);
        return result;
    }

    @Schema(
            name = "markDirectReply",
            description = "Marks the current request for a direct Chief of Staff reply without invoking specialist agents.")
    public static Map<String, Object> markDirectReply(
            @Schema(name = "directReplyGuidance", description = "Concise guidance or key points for the Chief of Staff presenter to use when answering the user directly.")
            String directReplyGuidance,
            ToolContext toolContext) {
        Map<String, Object> state = toolContext.state();
        String guidance = (directReplyGuidance == null || directReplyGuidance.isBlank())
                ? "Answer the user's question directly and helpfully."
                : directReplyGuidance.trim();

        state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_DIRECT_REPLY);
        state.put(CollaborationState.NEXT_AGENT, "");
        state.put(CollaborationState.FROM_AGENT, AgentConfig.CHIEF_OF_STAFF_INTAKE);
        state.put(CollaborationState.DIRECT_REPLY_GUIDANCE, guidance);

        CollaborationState.appendTranscript(
                state,
                AgentConfig.CHIEF_OF_STAFF_INTAKE,
                AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                "direct_reply",
                guidance);

        toolContext.actions().setSkipSummarization(true);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "direct_reply");
        result.put("taskStatus", CollaborationState.STATUS_DIRECT_REPLY);
        return result;
    }

    @Schema(
            name = "readWorkspace",
            description = "Reads the shared collaboration workspace including task goal, completion criteria, saved deliverables, review feedback, and collaboration transcript.")
    public static Map<String, Object> readWorkspace(ToolContext toolContext) {
        Map<String, Object> state = toolContext.state();
        Map<String, String> deliverables = CollaborationState.getDeliverablesCopy(state);

        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("taskGoal", CollaborationState.getString(state, CollaborationState.TASK_GOAL, ""));
        snapshot.put("completionCriteria",
                CollaborationState.getString(state, CollaborationState.COMPLETION_CRITERIA, ""));
        snapshot.put("taskStatus",
                CollaborationState.getString(state, CollaborationState.TASK_STATUS, CollaborationState.STATUS_INTAKE));
        snapshot.put("fromAgent", CollaborationState.getString(state, CollaborationState.FROM_AGENT, ""));
        snapshot.put("nextAgent", CollaborationState.getString(state, CollaborationState.NEXT_AGENT, ""));
        snapshot.put("pendingPrompt", CollaborationState.getString(state, CollaborationState.PENDING_PROMPT, ""));
        snapshot.put("turnCount", CollaborationState.getInt(state, CollaborationState.TURN_COUNT, 0));
        snapshot.put("maxSpecialistTurns", AgentConfig.MAX_SPECIALIST_TURNS);
        snapshot.put("reviewRounds", CollaborationState.getInt(state, CollaborationState.REVIEW_ROUNDS, 0));
        snapshot.put("maxReviewRounds", AgentConfig.MAX_REVIEW_ROUNDS);
        snapshot.put("reviewFeedback", CollaborationState.getString(state, CollaborationState.REVIEW_FEEDBACK, ""));
        snapshot.put("reviewNotes", CollaborationState.getString(state, CollaborationState.REVIEW_NOTES, ""));
        snapshot.put("directReplyGuidance",
                CollaborationState.getString(state, CollaborationState.DIRECT_REPLY_GUIDANCE, ""));
        snapshot.put("deliverables", deliverables);
        snapshot.put("deliverablesSummary", CollaborationState.formatDeliverables(deliverables));
        snapshot.put("collaborationTranscript",
                CollaborationState.getString(state, CollaborationState.COLLABORATION_TRANSCRIPT, ""));
        return snapshot;
    }

    @Schema(
            name = "saveDeliverable",
            description = "Saves or updates a named deliverable in the shared workspace so peer specialists and the Chief of Staff can inspect and build on it.")
    public static Map<String, Object> saveDeliverable(
            @Schema(name = "deliverableKey", description = "Short descriptive key for this deliverable, e.g. 'job_leads', 'cover_letter', 'trend_research', 'linkedin_post', or 'blog_draft'.")
            String deliverableKey,
            @Schema(name = "content", description = "Complete markdown/text content of the deliverable.")
            String content,
            ToolContext toolContext) {
        if (deliverableKey == null || deliverableKey.isBlank()) {
            return errorMap("deliverableKey must not be blank.");
        }
        if (content == null || content.isBlank()) {
            return errorMap("content must not be blank.");
        }

        Map<String, Object> state = toolContext.state();
        String key = deliverableKey.trim();
        String trimmedContent = content.trim();

        Map<String, String> deliverables = CollaborationState.getDeliverablesCopy(state);
        deliverables.put(key, trimmedContent);
        state.put(CollaborationState.DELIVERABLES, deliverables);
        state.put(CollaborationState.DELIVERABLES_SUMMARY, CollaborationState.formatDeliverables(deliverables));

        String caller = resolveCallerName(toolContext);
        CollaborationState.appendTranscript(
                state,
                caller,
                "workspace",
                "save_deliverable",
                "Saved '" + key + "' (" + trimmedContent.length() + " chars)");

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "saved");
        result.put("deliverableKey", key);
        result.put("deliverableKeys", new ArrayList<>(deliverables.keySet()));
        return result;
    }

    @Schema(
            name = "promptAgent",
            description = "Hands off control to another specialist agent with a targeted prompt and summary so they can contribute, critique, or follow up.")
    public static Map<String, Object> promptAgent(
            @Schema(name = "targetAgent", description = "Exact name of the peer specialist to invoke next: social-media-manager, content-creation-manager, job-sourcer, or job-preparer.")
            String targetAgent,
            @Schema(name = "prompt", description = "Specific request, questions, or instructions for the target specialist.")
            String prompt,
            @Schema(name = "handoffSummary", description = "Brief summary of what you completed or saved before handing off.")
            String handoffSummary,
            ToolContext toolContext) {
        String caller = resolveCallerName(toolContext);
        String normalizedTarget = CollaborationState.normalizeAgentName(targetAgent);

        if (!AgentConfig.SPECIALIST_AGENTS.contains(normalizedTarget)) {
            return errorMap(
                    "Invalid targetAgent '" + targetAgent + "'. Valid specialist agents: "
                            + AgentConfig.SPECIALIST_AGENTS
                            + ". To send completed work to the Chief of Staff, call submitForChiefOfStaffReview.");
        }
        if (normalizedTarget.equals(caller)) {
            return errorMap(
                    "Self-handoff is not allowed ('" + caller
                            + "'). Prompt a different specialist or call submitForChiefOfStaffReview.");
        }
        if (prompt == null || prompt.isBlank()) {
            return errorMap("prompt must not be blank.");
        }

        Map<String, Object> state = toolContext.state();
        int turnCount = CollaborationState.getInt(state, CollaborationState.TURN_COUNT, 0);
        String trimmedPrompt = prompt.trim();
        String summary = (handoffSummary == null || handoffSummary.isBlank())
                ? "Completed work and handing off."
                : handoffSummary.trim();

        state.put(CollaborationState.LAST_HANDOFF_TURN, turnCount);

        if (turnCount >= AgentConfig.MAX_SPECIALIST_TURNS) {
            String reviewPrompt = "Specialist turn limit reached (" + turnCount + "/"
                    + AgentConfig.MAX_SPECIALIST_TURNS + "). Last update from " + caller + ": " + summary;
            state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_REVIEW);
            state.put(CollaborationState.FROM_AGENT, caller);
            state.put(CollaborationState.NEXT_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
            state.put(CollaborationState.PENDING_PROMPT, reviewPrompt);

            CollaborationState.appendTranscript(
                    state,
                    caller,
                    AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                    "turn_limit_review",
                    reviewPrompt);

            toolContext.actions().setSkipSummarization(true);

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("status", "routed_to_review");
            result.put("reason", "max_specialist_turns_reached");
            result.put("nextAgent", AgentConfig.CHIEF_OF_STAFF_REVIEWER);
            result.put("turnCount", turnCount);
            return result;
        }

        state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_PROGRESS);
        state.put(CollaborationState.FROM_AGENT, caller);
        state.put(CollaborationState.NEXT_AGENT, normalizedTarget);
        state.put(CollaborationState.PENDING_PROMPT, trimmedPrompt);
        state.put(CollaborationState.REVIEW_FEEDBACK, "");

        CollaborationState.appendTranscript(
                state,
                caller,
                normalizedTarget,
                "prompt_agent",
                summary + " | Prompt: " + trimmedPrompt);

        toolContext.actions().setSkipSummarization(true);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "handed_off");
        result.put("fromAgent", caller);
        result.put("nextAgent", normalizedTarget);
        result.put("turnCount", turnCount);
        return result;
    }

    @Schema(
            name = "submitForChiefOfStaffReview",
            description = "Submits the current workspace deliverables to the Chief of Staff reviewer for quality verification and approval.")
    public static Map<String, Object> submitForChiefOfStaffReview(
            @Schema(name = "completionSummary", description = "Concise summary of all deliverables produced and how they satisfy the completion criteria.")
            String completionSummary,
            ToolContext toolContext) {
        Map<String, Object> state = toolContext.state();
        String caller = resolveCallerName(toolContext);
        int turnCount = CollaborationState.getInt(state, CollaborationState.TURN_COUNT, 0);
        String summary = (completionSummary == null || completionSummary.isBlank())
                ? "Deliverables are ready for Chief of Staff review."
                : completionSummary.trim();

        state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_REVIEW);
        state.put(CollaborationState.FROM_AGENT, caller);
        state.put(CollaborationState.NEXT_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
        state.put(CollaborationState.PENDING_PROMPT, summary);
        state.put(CollaborationState.LAST_HANDOFF_TURN, turnCount);

        CollaborationState.appendTranscript(
                state,
                caller,
                AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                "submit_for_review",
                summary);

        toolContext.actions().setSkipSummarization(true);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "submitted_for_review");
        result.put("taskStatus", CollaborationState.STATUS_IN_REVIEW);
        result.put("nextAgent", AgentConfig.CHIEF_OF_STAFF_REVIEWER);
        return result;
    }

    @Schema(
            name = "requestRevision",
            description = "Chief of Staff reviewer tool: sends specific revision feedback back to a specialist agent before final approval.")
    public static Map<String, Object> requestRevision(
            @Schema(name = "targetAgent", description = "Exact name of the specialist agent who should perform the revision.")
            String targetAgent,
            @Schema(name = "feedback", description = "Concrete, actionable revision instructions explaining what must be fixed or added.")
            String feedback,
            ToolContext toolContext) {
        String normalizedTarget = CollaborationState.normalizeAgentName(targetAgent);
        if (!AgentConfig.SPECIALIST_AGENTS.contains(normalizedTarget)) {
            return errorMap(
                    "Invalid targetAgent '" + targetAgent + "'. Valid specialist agents: "
                            + AgentConfig.SPECIALIST_AGENTS);
        }
        if (feedback == null || feedback.isBlank()) {
            return errorMap("feedback must not be blank.");
        }

        Map<String, Object> state = toolContext.state();
        int reviewRounds = CollaborationState.getInt(state, CollaborationState.REVIEW_ROUNDS, 0);
        int turnCount = CollaborationState.getInt(state, CollaborationState.TURN_COUNT, 0);
        String trimmedFeedback = feedback.trim();

        state.put(CollaborationState.LAST_HANDOFF_TURN, turnCount);

        if (reviewRounds >= AgentConfig.MAX_REVIEW_ROUNDS || turnCount >= AgentConfig.MAX_SPECIALIST_TURNS) {
            String notes = "Approved automatically after reaching collaboration limits (reviewRounds="
                    + reviewRounds + "/" + AgentConfig.MAX_REVIEW_ROUNDS
                    + ", turnCount=" + turnCount + "/" + AgentConfig.MAX_SPECIALIST_TURNS
                    + "). Reviewer note: " + trimmedFeedback;
            state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_APPROVED);
            state.put(CollaborationState.NEXT_AGENT, "");
            state.put(CollaborationState.FROM_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
            state.put(CollaborationState.REVIEW_NOTES, notes);

            CollaborationState.appendTranscript(
                    state,
                    AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                    AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                    "approve_limit_reached",
                    notes);

            toolContext.actions().setEscalate(true);
            toolContext.actions().setSkipSummarization(true);

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("status", "approved_due_to_limit");
            result.put("taskStatus", CollaborationState.STATUS_APPROVED);
            result.put("reviewNotes", notes);
            return result;
        }

        int nextReviewRound = reviewRounds + 1;
        state.put(CollaborationState.REVIEW_ROUNDS, nextReviewRound);
        state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_REVISION_REQUESTED);
        state.put(CollaborationState.FROM_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
        state.put(CollaborationState.NEXT_AGENT, normalizedTarget);
        state.put(CollaborationState.REVIEW_FEEDBACK, trimmedFeedback);
        state.put(CollaborationState.PENDING_PROMPT, "Revision requested by Chief of Staff: " + trimmedFeedback);

        CollaborationState.appendTranscript(
                state,
                AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                normalizedTarget,
                "request_revision",
                trimmedFeedback);

        toolContext.actions().setSkipSummarization(true);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "revision_requested");
        result.put("taskStatus", CollaborationState.STATUS_REVISION_REQUESTED);
        result.put("nextAgent", normalizedTarget);
        result.put("reviewRound", nextReviewRound);
        return result;
    }

    @Schema(
            name = "approveDeliverables",
            description = "Chief of Staff reviewer tool: approves the workspace deliverables and ends the collaboration loop so the presenter can respond to the user.")
    public static Map<String, Object> approveDeliverables(
            @Schema(name = "reviewNotes", description = "Summary of what the Chief of Staff review verified and any caveats to surface to the user.")
            String reviewNotes,
            ToolContext toolContext) {
        Map<String, Object> state = toolContext.state();
        int turnCount = CollaborationState.getInt(state, CollaborationState.TURN_COUNT, 0);
        String notes = (reviewNotes == null || reviewNotes.isBlank())
                ? "Deliverables reviewed and approved by Chief of Staff."
                : reviewNotes.trim();

        state.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_APPROVED);
        state.put(CollaborationState.NEXT_AGENT, "");
        state.put(CollaborationState.FROM_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
        state.put(CollaborationState.REVIEW_NOTES, notes);
        state.put(CollaborationState.LAST_HANDOFF_TURN, turnCount);

        CollaborationState.appendTranscript(
                state,
                AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                "approve_deliverables",
                notes);

        toolContext.actions().setEscalate(true);
        toolContext.actions().setSkipSummarization(true);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("status", "approved");
        result.put("taskStatus", CollaborationState.STATUS_APPROVED);
        result.put("reviewNotes", notes);
        return result;
    }

    private static String resolveCallerName(ToolContext toolContext) {
        if (toolContext == null) {
            return "unknown";
        }
        String name = CollaborationState.normalizeAgentName(toolContext.agentName());
        return name.isBlank() ? "unknown" : name;
    }

    private static Map<String, Object> errorMap(String message) {
        Map<String, Object> error = new LinkedHashMap<>();
        error.put("status", "error");
        error.put("error", message);
        error.put("validAgents", new ArrayList<>(AgentConfig.SPECIALIST_AGENTS));
        return error;
    }
}
