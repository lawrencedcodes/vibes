package com.example.agent.workflow;

import com.example.agent.config.AgentConfig;
import com.example.agent.state.CollaborationState;
import com.google.adk.agents.BaseAgent;
import com.google.adk.agents.InvocationContext;
import com.google.adk.events.Event;
import com.google.adk.events.EventActions;
import com.google.genai.types.Content;
import com.google.genai.types.Part;
import io.reactivex.rxjava3.core.Flowable;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Deterministic state-driven dispatcher inside the {@code collaboration-loop} {@code LoopAgent}.
 *
 * <p>On each loop iteration, inspects session state ({@code task_status}, {@code next_agent},
 * {@code turn_count}) and dispatches the next participant (one of the 4 specialists or
 * {@code chief-of-staff-reviewer}). Enforces turn limits, recovers cleanly if a participant forgets
 * to invoke a handoff tool, and emits {@code escalate=true} to exit the loop once approved or
 * marked for direct reply.
 */
public class CollaborationDispatcherAgent extends BaseAgent {

    private static final int HARD_MAX_TURNS =
            AgentConfig.MAX_SPECIALIST_TURNS + AgentConfig.MAX_REVIEW_ROUNDS + 2;

    private final Map<String, BaseAgent> participantsByName;

    public CollaborationDispatcherAgent(List<? extends BaseAgent> participants) {
        super(
                AgentConfig.COLLABORATION_DISPATCHER,
                "Dispatches collaboration turns across specialists and the Chief of Staff reviewer based on shared session state.",
                participants,
                null,
                null);
        Map<String, BaseAgent> map = new LinkedHashMap<>();
        if (participants != null) {
            for (BaseAgent agent : participants) {
                if (agent != null && agent.name() != null) {
                    map.put(CollaborationState.normalizeAgentName(agent.name()), agent);
                }
            }
        }
        this.participantsByName = Collections.unmodifiableMap(map);
    }

    @Override
    protected Flowable<Event> runAsyncImpl(InvocationContext ctx) {
        return Flowable.defer(() -> dispatchOneTurn(ctx));
    }

    @Override
    protected Flowable<Event> runLiveImpl(InvocationContext ctx) {
        return Flowable.error(
                new UnsupportedOperationException("runLive is not supported for CollaborationDispatcherAgent."));
    }

    private Flowable<Event> dispatchOneTurn(InvocationContext ctx) {
        Map<String, Object> sessionState = ctx.session().state();
        String status = CollaborationState.getString(
                sessionState, CollaborationState.TASK_STATUS, CollaborationState.STATUS_INTAKE);
        String nextAgentName = CollaborationState.normalizeAgentName(
                CollaborationState.getString(sessionState, CollaborationState.NEXT_AGENT, ""));
        int turnCount = CollaborationState.getInt(sessionState, CollaborationState.TURN_COUNT, 0);

        // 1. Already complete or bypassing collaboration loop
        if (CollaborationState.STATUS_DIRECT_REPLY.equals(status)
                || CollaborationState.STATUS_APPROVED.equals(status)) {
            return Flowable.just(buildDispatcherEvent(ctx, Map.of(), true));
        }

        // 2. Intake forgot to call startCollaboration / markDirectReply, or next_agent is blank/unknown
        if (CollaborationState.STATUS_INTAKE.equals(status)
                || nextAgentName.isBlank()
                || !participantsByName.containsKey(nextAgentName)) {
            Map<String, Object> delta = new LinkedHashMap<>();
            delta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_DIRECT_REPLY);
            delta.put(CollaborationState.NEXT_AGENT, "");
            String existingGuidance = CollaborationState.getString(
                    sessionState, CollaborationState.DIRECT_REPLY_GUIDANCE, "");
            if (existingGuidance.isBlank()) {
                delta.put(
                        CollaborationState.DIRECT_REPLY_GUIDANCE,
                        "No specialist delegation was started; answer the user's request directly.");
            }
            String transcript = CollaborationState.appendTranscript(
                    new LinkedHashMap<>(sessionState),
                    name(),
                    AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                    "fallback_direct_reply",
                    "Status was '" + status + "' with next_agent '" + nextAgentName
                            + "'; routing directly to presenter.");
            delta.put(CollaborationState.COLLABORATION_TRANSCRIPT, transcript);
            return Flowable.just(applyAndBuildEvent(ctx, sessionState, delta, true));
        }

        // 3. Hard-exit safety guard so the loop can never spin indefinitely
        if (turnCount >= HARD_MAX_TURNS) {
            Map<String, Object> delta = new LinkedHashMap<>();
            delta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_APPROVED);
            delta.put(CollaborationState.NEXT_AGENT, "");
            String existingNotes = CollaborationState.getString(
                    sessionState, CollaborationState.REVIEW_NOTES, "");
            String note = existingNotes.isBlank()
                    ? "Collaboration reached the maximum turn safety limit (" + HARD_MAX_TURNS
                            + ") and was finalized for presentation."
                    : existingNotes;
            delta.put(CollaborationState.REVIEW_NOTES, note);
            String transcript = CollaborationState.appendTranscript(
                    new LinkedHashMap<>(sessionState),
                    name(),
                    AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                    "hard_turn_limit_exit",
                    note);
            delta.put(CollaborationState.COLLABORATION_TRANSCRIPT, transcript);
            return Flowable.just(applyAndBuildEvent(ctx, sessionState, delta, true));
        }

        // 4. Enforce MAX_SPECIALIST_TURNS by force-routing to chief-of-staff-reviewer
        Map<String, Object> preDelta = new LinkedHashMap<>();
        String effectiveTargetName = nextAgentName;
        if (turnCount >= AgentConfig.MAX_SPECIALIST_TURNS
                && !AgentConfig.CHIEF_OF_STAFF_REVIEWER.equals(effectiveTargetName)) {
            if (participantsByName.containsKey(AgentConfig.CHIEF_OF_STAFF_REVIEWER)) {
                effectiveTargetName = AgentConfig.CHIEF_OF_STAFF_REVIEWER;
                String forceMsg = "Specialist turn budget reached (" + turnCount + "/"
                        + AgentConfig.MAX_SPECIALIST_TURNS
                        + "). Routing to Chief of Staff reviewer for final review.";
                preDelta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_REVIEW);
                preDelta.put(CollaborationState.FROM_AGENT, name());
                preDelta.put(CollaborationState.NEXT_AGENT, effectiveTargetName);
                preDelta.put(CollaborationState.PENDING_PROMPT, forceMsg);
                String transcript = CollaborationState.appendTranscript(
                        new LinkedHashMap<>(sessionState),
                        name(),
                        effectiveTargetName,
                        "force_review_turn_limit",
                        forceMsg);
                preDelta.put(CollaborationState.COLLABORATION_TRANSCRIPT, transcript);
            } else {
                // No reviewer registered: approve and exit safely
                Map<String, Object> delta = new LinkedHashMap<>();
                delta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_APPROVED);
                delta.put(CollaborationState.NEXT_AGENT, "");
                delta.put(CollaborationState.REVIEW_NOTES,
                        "Specialist turn budget reached and no reviewer participant was registered.");
                return Flowable.just(applyAndBuildEvent(ctx, sessionState, delta, true));
            }
        }

        BaseAgent targetAgent = participantsByName.get(effectiveTargetName);
        if (targetAgent == null) {
            Map<String, Object> delta = new LinkedHashMap<>();
            delta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_APPROVED);
            delta.put(CollaborationState.NEXT_AGENT, "");
            delta.put(CollaborationState.REVIEW_NOTES,
                    "Target participant '" + effectiveTargetName + "' was not found; exiting collaboration loop.");
            return Flowable.just(applyAndBuildEvent(ctx, sessionState, delta, true));
        }

        int currentTurn = turnCount + 1;
        preDelta.put(CollaborationState.TURN_COUNT, currentTurn);

        Event preEvent = applyAndBuildEvent(ctx, sessionState, preDelta, false);

        String dispatchedAgentName = effectiveTargetName;
        StringBuilder capturedText = new StringBuilder();
        AtomicBoolean childEscalated = new AtomicBoolean(false);
        Map<String, Object> observedStateDelta = new LinkedHashMap<>();

        Flowable<Event> childEvents = Flowable.defer(() -> targetAgent.runAsync(ctx))
                .doOnNext(event -> {
                    if (event == null) {
                        return;
                    }
                    if (event.actions() != null) {
                        if (Boolean.TRUE.equals(event.actions().escalate().orElse(null))) {
                            childEscalated.set(true);
                        }
                        if (event.actions().stateDelta() != null && !event.actions().stateDelta().isEmpty()) {
                            observedStateDelta.putAll(event.actions().stateDelta());
                        }
                    }
                    if (!Boolean.TRUE.equals(event.partial().orElse(false))) {
                        String text = extractTextContent(event);
                        if (!text.isBlank()) {
                            if (capturedText.length() > 0) {
                                capturedText.append('\n');
                            }
                            capturedText.append(text);
                        }
                    }
                });

        Flowable<Event> postRecovery = Flowable.defer(() -> recoverIfForgotHandoff(
                ctx,
                sessionState,
                observedStateDelta,
                dispatchedAgentName,
                currentTurn,
                capturedText.toString().trim(),
                childEscalated.get()));

        return Flowable.concat(Flowable.just(preEvent), childEvents, postRecovery);
    }

    private Flowable<Event> recoverIfForgotHandoff(
            InvocationContext ctx,
            Map<String, Object> sessionState,
            Map<String, Object> observedStateDelta,
            String dispatchedAgentName,
            int currentTurn,
            String capturedText,
            boolean childEscalated) {
        if (childEscalated) {
            return Flowable.empty();
        }

        // Merge session state with any stateDelta emitted by the participant in case the runner
        // applies deltas asynchronously after concat completes.
        Map<String, Object> effectiveState = new LinkedHashMap<>(sessionState);
        effectiveState.putAll(observedStateDelta);

        String postStatus = CollaborationState.getString(
                effectiveState, CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_PROGRESS);
        if (CollaborationState.STATUS_APPROVED.equals(postStatus)
                || CollaborationState.STATUS_DIRECT_REPLY.equals(postStatus)) {
            return Flowable.just(buildDispatcherEvent(ctx, Map.of(), true));
        }

        int lastHandoffTurn = CollaborationState.getInt(
                effectiveState, CollaborationState.LAST_HANDOFF_TURN, 0);
        if (lastHandoffTurn >= currentTurn) {
            // Participant invoked a handoff or review decision tool cleanly.
            return Flowable.empty();
        }

        // Forgot-handoff recovery
        if (AgentConfig.CHIEF_OF_STAFF_REVIEWER.equals(dispatchedAgentName)) {
            Map<String, Object> delta = new LinkedHashMap<>();
            String notes = capturedText.isBlank()
                    ? "Chief of Staff review completed without explicit tool call; auto-approved."
                    : capturedText;
            delta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_APPROVED);
            delta.put(CollaborationState.NEXT_AGENT, "");
            delta.put(CollaborationState.FROM_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
            delta.put(CollaborationState.REVIEW_NOTES, notes);
            delta.put(CollaborationState.LAST_HANDOFF_TURN, currentTurn);
            String transcript = CollaborationState.appendTranscript(
                    new LinkedHashMap<>(effectiveState),
                    name(),
                    AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                    "reviewer_forgot_handoff_auto_approve",
                    notes);
            delta.put(CollaborationState.COLLABORATION_TRANSCRIPT, transcript);
            return Flowable.just(applyAndBuildEvent(ctx, sessionState, delta, true));
        }

        // Specialist forgot to call promptAgent or submitForChiefOfStaffReview
        Map<String, Object> delta = new LinkedHashMap<>();
        if (!capturedText.isBlank()) {
            Map<String, String> deliverables = CollaborationState.getDeliverablesCopy(effectiveState);
            String outputKey = dispatchedAgentName + "_output";
            deliverables.put(outputKey, capturedText);
            delta.put(CollaborationState.DELIVERABLES, deliverables);
            delta.put(CollaborationState.DELIVERABLES_SUMMARY, CollaborationState.formatDeliverables(deliverables));
        }

        String recoveryPrompt = dispatchedAgentName
                + " produced output without calling a handoff tool. Its response was captured for Chief of Staff review.";
        delta.put(CollaborationState.TASK_STATUS, CollaborationState.STATUS_IN_REVIEW);
        delta.put(CollaborationState.FROM_AGENT, dispatchedAgentName);
        delta.put(CollaborationState.NEXT_AGENT, AgentConfig.CHIEF_OF_STAFF_REVIEWER);
        delta.put(CollaborationState.PENDING_PROMPT, recoveryPrompt);
        delta.put(CollaborationState.LAST_HANDOFF_TURN, currentTurn);

        String transcript = CollaborationState.appendTranscript(
                new LinkedHashMap<>(effectiveState),
                name(),
                AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                "specialist_forgot_handoff_recovery",
                recoveryPrompt);
        delta.put(CollaborationState.COLLABORATION_TRANSCRIPT, transcript);

        return Flowable.just(applyAndBuildEvent(ctx, sessionState, delta, false));
    }

    private Event applyAndBuildEvent(
            InvocationContext ctx,
            Map<String, Object> sessionState,
            Map<String, Object> delta,
            boolean escalate) {
        if (sessionState != null && delta != null && !delta.isEmpty()) {
            sessionState.putAll(delta);
        }
        return buildDispatcherEvent(ctx, delta, escalate);
    }

    private Event buildDispatcherEvent(
            InvocationContext ctx,
            Map<String, Object> delta,
            boolean escalate) {
        EventActions.Builder actionsBuilder = EventActions.builder();
        if (delta != null && !delta.isEmpty()) {
            actionsBuilder.stateDelta(delta);
        }
        if (escalate) {
            actionsBuilder.escalate(Boolean.TRUE);
        }
        return Event.builder()
                .id(Event.generateEventId())
                .invocationId(ctx.invocationId())
                .author(name())
                .actions(actionsBuilder.build())
                .build();
    }

    private static String extractTextContent(Event event) {
        if (event.content().isEmpty()) {
            return "";
        }
        Content content = event.content().get();
        if (content.parts().isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (Part part : content.parts().get()) {
            if (part.text().isPresent()) {
                String text = part.text().get();
                if (!text.isBlank()) {
                    if (sb.length() > 0) {
                        sb.append('\n');
                    }
                    sb.append(text);
                }
            }
        }
        return sb.toString();
    }
}
