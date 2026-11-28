package com.example.agent;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.example.agent.config.AgentConfig;
import com.example.agent.state.CollaborationState;
import com.example.agent.tools.CollaborationTools;
import com.example.agent.workflow.CollaborationDispatcherAgent;
import com.google.adk.agents.BaseAgent;
import com.google.adk.agents.InvocationContext;
import com.google.adk.agents.LoopAgent;
import com.google.adk.agents.SequentialAgent;
import com.google.adk.events.Event;
import com.google.adk.events.EventActions;
import com.google.adk.runner.InMemoryRunner;
import com.google.adk.sessions.Session;
import com.google.adk.tools.ToolContext;
import com.google.genai.types.Content;
import com.google.genai.types.Part;
import io.reactivex.rxjava3.core.Flowable;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BiFunction;
import org.junit.jupiter.api.Test;

/**
 * Offline end-to-end workflow tests exercising ADK's real InMemoryRunner,
 * SequentialAgent, LoopAgent, CollaborationDispatcherAgent, and CollaborationTools
 * with deterministic BaseAgent stub participants.
 */
class CollaborationWorkflowTest {

    private static final String USER_ID = "test-user";

    @Test
    void multiHopBackAndForthWithRevisionApprovalAndPresentation() {
        List<String> executionOrder = new ArrayList<>();
        AtomicInteger sourcerCalls = new AtomicInteger();
        AtomicInteger preparerCalls = new AtomicInteger();
        AtomicInteger reviewerCalls = new AtomicInteger();

        BaseAgent intake =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_INTAKE);
                            CollaborationState.resetForNewTurn(toolContext.state());
                            CollaborationTools.startCollaboration(
                                    "Find a Staff DevRel opening and craft a tailored cover letter",
                                    AgentConfig.JOB_SOURCER,
                                    "Find top Staff DevRel openings matching Java and AI experience",
                                    "Verified DevRel role listing and tailored cover letter approved by Chief of Staff",
                                    toolContext);
                            return "Initialized job search + application collaboration.";
                        });

        BaseAgent jobSourcer =
                stubAgent(
                        AgentConfig.JOB_SOURCER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.JOB_SOURCER);
                            int call = sourcerCalls.incrementAndGet();
                            if (call == 1) {
                                CollaborationTools.saveDeliverable(
                                        "job_listings",
                                        "Role 1: Staff Developer Advocate at Acme Cloud (Java + AI SDKs)",
                                        toolContext);
                                CollaborationTools.promptAgent(
                                        AgentConfig.JOB_PREPARER,
                                        "Draft a tailored cover letter for the Acme Cloud Staff Developer Advocate role.",
                                        "Found matching Staff DevRel role at Acme Cloud",
                                        toolContext);
                                return "Handed Acme Cloud listing to job-preparer.";
                            }
                            assertEquals(
                                    AgentConfig.JOB_PREPARER,
                                    CollaborationState.getString(
                                            toolContext.state(),
                                            CollaborationState.FROM_AGENT,
                                            ""));
                            assertTrue(
                                    CollaborationState.getString(
                                                    toolContext.state(),
                                                    CollaborationState.PENDING_PROMPT,
                                                    "")
                                            .contains("community"));
                            CollaborationTools.saveDeliverable(
                                    "company_research",
                                    "Acme Cloud maintains acme-java-sdk and hosts AcmeDevConf.",
                                    toolContext);
                            CollaborationTools.promptAgent(
                                    AgentConfig.JOB_PREPARER,
                                    "Incorporate acme-java-sdk and AcmeDevConf into the cover letter.",
                                    "Completed Acme Cloud developer community research",
                                    toolContext);
                            return "Returned Acme Cloud developer community research to job-preparer.";
                        });

        BaseAgent jobPreparer =
                stubAgent(
                        AgentConfig.JOB_PREPARER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.JOB_PREPARER);
                            int call = preparerCalls.incrementAndGet();
                            Map<String, Object> workspace =
                                    CollaborationTools.readWorkspace(toolContext);
                            assertNotNull(workspace);
                            if (call == 1) {
                                CollaborationTools.saveDeliverable(
                                        "cover_letter_draft",
                                        "Initial cover letter draft for Acme Cloud.",
                                        toolContext);
                                CollaborationTools.promptAgent(
                                        AgentConfig.JOB_SOURCER,
                                        "Research Acme Cloud's recent developer community programs and open-source SDKs.",
                                        "Need Acme Cloud developer community context before finalizing cover letter",
                                        toolContext);
                                return "Requested company developer community context from job-sourcer.";
                            }
                            if (call == 2) {
                                CollaborationTools.saveDeliverable(
                                        "cover_letter",
                                        "Tailored cover letter referencing acme-java-sdk and AcmeDevConf.",
                                        toolContext);
                                CollaborationTools.submitForChiefOfStaffReview(
                                        "Completed job sourcing, company research, and tailored cover letter.",
                                        toolContext);
                                return "Submitted job listings and cover letter for Chief of Staff review.";
                            }
                            assertTrue(
                                    CollaborationState.getString(
                                                    toolContext.state(),
                                                    CollaborationState.REVIEW_FEEDBACK,
                                                    "")
                                            .contains("measurable metric"));
                            CollaborationTools.saveDeliverable(
                                    "cover_letter",
                                    "Final cover letter referencing acme-java-sdk, AcmeDevConf, and a 40% developer onboarding lift.",
                                    toolContext);
                            CollaborationTools.submitForChiefOfStaffReview(
                                    "Revised cover letter with concrete measurable onboarding impact.",
                                    toolContext);
                            return "Resubmitted revised cover letter to Chief of Staff.";
                        });

        BaseAgent reviewer =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_REVIEWER);
                            int call = reviewerCalls.incrementAndGet();
                            if (call == 1) {
                                CollaborationTools.requestRevision(
                                        AgentConfig.JOB_PREPARER,
                                        "Add a concrete measurable metric from past DevRel work to strengthen the cover letter.",
                                        toolContext);
                                return "Requested one revision from job-preparer.";
                            }
                            CollaborationTools.approveDeliverables(
                                    "All deliverables verified, tailored, and ready for user presentation.",
                                    toolContext);
                            return "Approved final deliverables.";
                        });

        BaseAgent presenter = presenterStub(executionOrder);

        BaseAgent root =
                buildTestRoot(
                        intake,
                        List.of(
                                unusedStub(AgentConfig.SOCIAL_MEDIA_MANAGER, executionOrder),
                                unusedStub(AgentConfig.CONTENT_CREATION_MANAGER, executionOrder),
                                jobSourcer,
                                jobPreparer,
                                reviewer),
                        presenter);

        Session session = runWorkflow(root, "Find a Staff DevRel role and write my cover letter");

        assertEquals(
                List.of(
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        AgentConfig.JOB_SOURCER,
                        AgentConfig.JOB_PREPARER,
                        AgentConfig.JOB_SOURCER,
                        AgentConfig.JOB_PREPARER,
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        AgentConfig.JOB_PREPARER,
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        AgentConfig.CHIEF_OF_STAFF_PRESENTER),
                executionOrder);

        Map<String, Object> state = session.state();
        assertEquals(
                CollaborationState.STATUS_APPROVED,
                CollaborationState.getString(state, CollaborationState.TASK_STATUS, ""));

        Map<String, String> deliverables = CollaborationState.getDeliverablesCopy(state);
        assertTrue(deliverables.containsKey("job_listings"));
        assertTrue(deliverables.containsKey("company_research"));
        assertTrue(deliverables.containsKey("cover_letter"));
        assertTrue(deliverables.get("cover_letter").contains("40% developer onboarding lift"));

        String transcript =
                CollaborationState.getString(
                        state, CollaborationState.COLLABORATION_TRANSCRIPT, "");
        assertFalse(transcript.isBlank(), "Collaboration transcript should record handoffs");
        assertTrue(transcript.contains(AgentConfig.JOB_SOURCER));
        assertTrue(transcript.contains(AgentConfig.JOB_PREPARER));
        assertTrue(transcript.contains(AgentConfig.CHIEF_OF_STAFF_REVIEWER));

        String reviewNotes =
                CollaborationState.getString(state, CollaborationState.REVIEW_NOTES, "");
        assertTrue(reviewNotes.contains("All deliverables verified"));

        String finalResponse =
                CollaborationState.getString(state, CollaborationState.FINAL_RESPONSE, "");
        assertFalse(finalResponse.isBlank(), "Presenter must populate final_response");
        assertTrue(finalResponse.contains("40% developer onboarding lift"));
        assertTrue(finalResponse.contains("All deliverables verified"));
    }

    @Test
    void directReplyBypassSkipsSpecialistsAndExitsLoopImmediately() {
        List<String> executionOrder = new ArrayList<>();

        BaseAgent intake =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_INTAKE);
                            CollaborationState.resetForNewTurn(toolContext.state());
                            CollaborationTools.markDirectReply(
                                    "Explain the four specialist agents and how Chief of Staff reviews their work.",
                                    toolContext);
                            return "Marked request for direct Chief of Staff reply.";
                        });

        BaseAgent root =
                buildTestRoot(
                        intake,
                        List.of(
                                unusedStub(AgentConfig.SOCIAL_MEDIA_MANAGER, executionOrder),
                                unusedStub(AgentConfig.CONTENT_CREATION_MANAGER, executionOrder),
                                unusedStub(AgentConfig.JOB_SOURCER, executionOrder),
                                unusedStub(AgentConfig.JOB_PREPARER, executionOrder),
                                unusedStub(AgentConfig.CHIEF_OF_STAFF_REVIEWER, executionOrder)),
                        presenterStub(executionOrder));

        Session session = runWorkflow(root, "What agents do you have?");

        assertEquals(
                List.of(AgentConfig.CHIEF_OF_STAFF_INTAKE, AgentConfig.CHIEF_OF_STAFF_PRESENTER),
                executionOrder);

        Map<String, Object> state = session.state();
        assertEquals(
                CollaborationState.STATUS_DIRECT_REPLY,
                CollaborationState.getString(state, CollaborationState.TASK_STATUS, ""));
        assertTrue(
                CollaborationState.getString(
                                state, CollaborationState.DIRECT_REPLY_GUIDANCE, "")
                        .contains("four specialist agents"));
        assertFalse(
                CollaborationState.getString(state, CollaborationState.FINAL_RESPONSE, "")
                        .isBlank());
    }

    @Test
    void forgotHandoffRecoveryCapturesPlainTextOutputAndRoutesToReviewer() {
        List<String> executionOrder = new ArrayList<>();
        String plainTextDraft =
                "Draft LinkedIn post: Building iterative multi-agent workflows in Java with ADK 1.14.0.";

        BaseAgent intake =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_INTAKE);
                            CollaborationState.resetForNewTurn(toolContext.state());
                            CollaborationTools.startCollaboration(
                                    "Draft a LinkedIn post about Java ADK",
                                    AgentConfig.SOCIAL_MEDIA_MANAGER,
                                    "Draft a concise LinkedIn post on Java ADK multi-agent systems",
                                    "Polished LinkedIn post approved by Chief of Staff",
                                    toolContext);
                            return "Routed to social-media-manager.";
                        });

        // Deliberately emits plain text WITHOUT calling saveDeliverable or any handoff tool.
        BaseAgent forgetfulSocialMedia =
                stubAgent(
                        AgentConfig.SOCIAL_MEDIA_MANAGER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.SOCIAL_MEDIA_MANAGER);
                            return plainTextDraft;
                        });

        BaseAgent reviewer =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_REVIEWER);
                            CollaborationTools.approveDeliverables(
                                    "Auto-captured social draft reviewed and approved.",
                                    toolContext);
                            return "Approved captured draft.";
                        });

        BaseAgent root =
                buildTestRoot(
                        intake,
                        List.of(
                                forgetfulSocialMedia,
                                unusedStub(AgentConfig.CONTENT_CREATION_MANAGER, executionOrder),
                                unusedStub(AgentConfig.JOB_SOURCER, executionOrder),
                                unusedStub(AgentConfig.JOB_PREPARER, executionOrder),
                                reviewer),
                        presenterStub(executionOrder));

        Session session = runWorkflow(root, "Write a LinkedIn post about Java ADK");

        assertEquals(
                List.of(
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        AgentConfig.SOCIAL_MEDIA_MANAGER,
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        AgentConfig.CHIEF_OF_STAFF_PRESENTER),
                executionOrder);

        Map<String, Object> state = session.state();
        assertEquals(
                CollaborationState.STATUS_APPROVED,
                CollaborationState.getString(state, CollaborationState.TASK_STATUS, ""));

        Map<String, String> deliverables = CollaborationState.getDeliverablesCopy(state);
        assertFalse(
                deliverables.isEmpty(),
                "Dispatcher must auto-capture plain-text output into deliverables");
        assertTrue(
                deliverables.values().stream().anyMatch(v -> v.contains(plainTextDraft)),
                "Captured deliverables should contain the specialist's plain text output: "
                        + deliverables);
        assertTrue(
                CollaborationState.getString(state, CollaborationState.FINAL_RESPONSE, "")
                        .contains(plainTextDraft));
    }

    @Test
    void turnBudgetExhaustionForcesChiefOfStaffReviewAndExitsCleanly() {
        List<String> executionOrder = new ArrayList<>();
        AtomicInteger specialistTurns = new AtomicInteger();

        BaseAgent intake =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_INTAKE);
                            CollaborationState.resetForNewTurn(toolContext.state());
                            CollaborationTools.startCollaboration(
                                    "Create a blog post and promotion campaign",
                                    AgentConfig.CONTENT_CREATION_MANAGER,
                                    "Draft blog outline and collaborate with social-media-manager",
                                    "Blog outline + social promo reviewed by Chief of Staff",
                                    toolContext);
                            return "Started content + social collaboration.";
                        });

        // Both specialists perpetually bounce work back and forth without ever submitting for review.
        BaseAgent endlessContent =
                stubAgent(
                        AgentConfig.CONTENT_CREATION_MANAGER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CONTENT_CREATION_MANAGER);
                            int n = specialistTurns.incrementAndGet();
                            CollaborationTools.saveDeliverable(
                                    "blog_outline", "Blog outline revision " + n, toolContext);
                            CollaborationTools.promptAgent(
                                    AgentConfig.SOCIAL_MEDIA_MANAGER,
                                    "Refine promo copy for revision " + n,
                                    "Updated blog outline revision " + n,
                                    toolContext);
                            return "Prompted social-media-manager on turn " + n;
                        });

        BaseAgent endlessSocial =
                stubAgent(
                        AgentConfig.SOCIAL_MEDIA_MANAGER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.SOCIAL_MEDIA_MANAGER);
                            int n = specialistTurns.incrementAndGet();
                            CollaborationTools.saveDeliverable(
                                    "social_promo", "Social promo revision " + n, toolContext);
                            CollaborationTools.promptAgent(
                                    AgentConfig.CONTENT_CREATION_MANAGER,
                                    "Tighten blog hook for revision " + n,
                                    "Updated social promo revision " + n,
                                    toolContext);
                            return "Prompted content-creation-manager on turn " + n;
                        });

        BaseAgent reviewer =
                stubAgent(
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        (ctx, toolContext) -> {
                            executionOrder.add(AgentConfig.CHIEF_OF_STAFF_REVIEWER);
                            CollaborationTools.approveDeliverables(
                                    "Turn budget reached; reviewed latest drafts and approved.",
                                    toolContext);
                            return "Approved after forced review.";
                        });

        BaseAgent root =
                buildTestRoot(
                        intake,
                        List.of(
                                endlessSocial,
                                endlessContent,
                                unusedStub(AgentConfig.JOB_SOURCER, executionOrder),
                                unusedStub(AgentConfig.JOB_PREPARER, executionOrder),
                                reviewer),
                        presenterStub(executionOrder));

        Session session = runWorkflow(root, "Write a blog post and social campaign");

        assertTrue(
                specialistTurns.get() <= AgentConfig.MAX_SPECIALIST_TURNS,
                "Specialist turns ("
                        + specialistTurns.get()
                        + ") must not exceed MAX_SPECIALIST_TURNS ("
                        + AgentConfig.MAX_SPECIALIST_TURNS
                        + ")");
        assertTrue(
                executionOrder.contains(AgentConfig.CHIEF_OF_STAFF_REVIEWER),
                "Turn-budget exhaustion must force routing to chief-of-staff-reviewer");
        assertEquals(
                AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                executionOrder.get(executionOrder.size() - 1),
                "Workflow must exit loop cleanly into chief-of-staff-presenter");

        Map<String, Object> state = session.state();
        assertEquals(
                CollaborationState.STATUS_APPROVED,
                CollaborationState.getString(state, CollaborationState.TASK_STATUS, ""));
        assertFalse(
                CollaborationState.getString(state, CollaborationState.FINAL_RESPONSE, "")
                        .isBlank());
    }

    private static BaseAgent buildTestRoot(
            BaseAgent intake, List<BaseAgent> participants, BaseAgent presenter) {
        CollaborationDispatcherAgent dispatcher = new CollaborationDispatcherAgent(participants);
        LoopAgent loop =
                LoopAgent.builder()
                        .name(AgentConfig.COLLABORATION_LOOP)
                        .description("Bounded multi-agent collaboration loop")
                        .maxIterations(AgentConfig.MAX_LOOP_ITERATIONS)
                        .subAgents(dispatcher)
                        .build();

        return SequentialAgent.builder()
                .name(AgentConfig.CHIEF_OF_STAFF)
                .description("Test Chief of Staff 3-stage pipeline")
                .subAgents(intake, loop, presenter)
                .build();
    }

    private static Session runWorkflow(BaseAgent root, String prompt) {
        InMemoryRunner runner = new InMemoryRunner(root);
        Session created =
                runner.sessionService().createSession(runner.appName(), USER_ID).blockingGet();

        Content userMessage =
                Content.builder()
                        .role("user")
                        .parts(List.of(Part.fromText(prompt)))
                        .build();

        List<Event> events =
                runner.runAsync(USER_ID, created.id(), userMessage).toList().blockingGet();
        assertFalse(events.isEmpty(), "Workflow run must emit at least one event");

        return runner.sessionService()
                .getSession(runner.appName(), USER_ID, created.id(), Optional.empty())
                .blockingGet();
    }

    private static BaseAgent presenterStub(List<String> executionOrder) {
        return stubAgent(
                AgentConfig.CHIEF_OF_STAFF_PRESENTER,
                (ctx, toolContext) -> {
                    executionOrder.add(AgentConfig.CHIEF_OF_STAFF_PRESENTER);
                    Map<String, Object> state = toolContext.state();
                    String status =
                            CollaborationState.getString(state, CollaborationState.TASK_STATUS, "");
                    String finalText;
                    if (CollaborationState.STATUS_DIRECT_REPLY.equals(status)) {
                        finalText =
                                "Direct reply: "
                                        + CollaborationState.getString(
                                                state,
                                                CollaborationState.DIRECT_REPLY_GUIDANCE,
                                                "");
                    } else {
                        String deliverablesFormatted =
                                CollaborationState.formatDeliverables(
                                        CollaborationState.getDeliverablesCopy(state));
                        String reviewNotes =
                                CollaborationState.getString(
                                        state, CollaborationState.REVIEW_NOTES, "");
                        finalText =
                                "Final Output:\n"
                                        + deliverablesFormatted
                                        + "\nReview Notes: "
                                        + reviewNotes;
                    }
                    state.put(CollaborationState.FINAL_RESPONSE, finalText);
                    return finalText;
                });
    }

    private static BaseAgent unusedStub(String name, List<String> executionOrder) {
        return stubAgent(
                name,
                (ctx, toolContext) -> {
                    executionOrder.add(name);
                    return "Unexpected invocation of " + name;
                });
    }

    private static BaseAgent stubAgent(
            String name, BiFunction<InvocationContext, ToolContext, String> behavior) {
        return new BaseAgent(name, "Deterministic test stub for " + name, List.of(), null, null) {
            @Override
            protected Flowable<Event> runAsyncImpl(InvocationContext ctx) {
                return Flowable.defer(
                        () -> {
                            EventActions actions = EventActions.builder().build();
                            ToolContext toolContext =
                                    ToolContext.builder(ctx).actions(actions).build();
                            String text = behavior.apply(ctx, toolContext);
                            Event event =
                                    Event.builder()
                                            .id(Event.generateEventId())
                                            .invocationId(ctx.invocationId())
                                            .author(name())
                                            .content(Content.fromParts(Part.fromText(text)))
                                            .actions(toolContext.actions())
                                            .build();
                            return Flowable.just(event);
                        });
            }

            @Override
            protected Flowable<Event> runLiveImpl(InvocationContext ctx) {
                return runAsyncImpl(ctx);
            }
        };
    }
}
