package com.example.agent;

import com.example.agent.config.AgentConfig;
import com.example.agent.state.CollaborationState;
import com.example.agent.tools.CollaborationTools;
import com.example.agent.workflow.CollaborationDispatcherAgent;
import com.google.adk.agents.BaseAgent;
import com.google.adk.agents.LlmAgent;
import com.google.adk.agents.LoopAgent;
import com.google.adk.agents.SequentialAgent;
import com.google.adk.web.AdkWebServer;
import java.util.List;
import java.util.Optional;

/**
 * Root Chief of Staff workflow orchestrating a 3-stage multi-agent collaboration pipeline:
 * <ol>
 *   <li>{@code chief-of-staff-intake} — resets per-turn state and starts collaboration or direct reply.</li>
 *   <li>{@code collaboration-loop} — bounded {@link LoopAgent} running {@link CollaborationDispatcherAgent}
 *       across the 4 specialists and {@code chief-of-staff-reviewer}.</li>
 *   <li>{@code chief-of-staff-presenter} — synthesizes approved deliverables and review notes for the user.</li>
 * </ol>
 */
public class ChiefOfStaffAgent {

    public static BaseAgent initAgent() {
        CollaborationDispatcherAgent dispatcher = new CollaborationDispatcherAgent(
                List.of(
                        SocialMediaManagerAgent.initAgent(),
                        ContentCreationManagerAgent.initAgent(),
                        JobSourcerAgent.initAgent(),
                        JobPreparerAgent.initAgent(),
                        initReviewerAgent()));

        LoopAgent collaborationLoop = LoopAgent.builder()
                .name(AgentConfig.COLLABORATION_LOOP)
                .description("Iterative specialist collaboration and Chief of Staff review loop")
                .maxIterations(AgentConfig.MAX_LOOP_ITERATIONS)
                .subAgents(dispatcher)
                .build();

        return SequentialAgent.builder()
                .name(AgentConfig.CHIEF_OF_STAFF)
                .description("Personal assistant Chief of Staff orchestrating collaborative specialist agents with mandatory review and synthesis")
                .subAgents(
                        initIntakeAgent(),
                        collaborationLoop,
                        initPresenterAgent())
                .build();
    }

    public static LlmAgent initIntakeAgent() {
        return LlmAgent.builder()
                .name(AgentConfig.CHIEF_OF_STAFF_INTAKE)
                .description("Analyzes each user request and either starts specialist collaboration or routes to a direct reply")
                .model(AgentConfig.MODEL_NAME)
                .disallowTransferToParent(true)
                .disallowTransferToPeers(true)
                .beforeAgentCallbackSync(ctx -> {
                    CollaborationState.resetForNewTurn(ctx.state());
                    return Optional.empty();
                })
                .tools(CollaborationTools.intakeTools())
                .instruction(
                        """
                                You are the Intake stage of the Chief of Staff for a software engineer's personal assistant system.
                                Your ONLY responsibility is to analyze the user's request and invoke one routing tool—never answer the user directly yourself.

                                """ + AgentConfig.SPECIALIST_ROSTER_SUMMARY + """

                                Routing rules:
                                - Job searching, finding DevRel / Developer Advocate openings, researching company developer communities -> job-sourcer
                                - Cover letters, resume fixes/tailoring, interview prep, thank-you notes -> job-preparer
                                - Social media trends, profile analysis, post ideation, drafting tweets or short LinkedIn posts -> social-media-manager
                                - Long-form technical content (blog posts, technical whitepapers, outlines & full sections) or multi-format campaigns -> content-creation-manager

                                How to decide:
                                1. If the user asks a simple greeting, meta-question about what you or your team can do, or clarification that requires NO specialist work:
                                   Call `markDirectReply(directReplyGuidance)` with concise instructions for the presenter.
                                2. For ANY substantive task (single-domain or multi-domain):
                                   Call `startCollaboration(taskGoal, initialAgent, initialPrompt, completionCriteria)`.
                                   - Choose the best starting specialist for `initialAgent`.
                                   - Write clear `completionCriteria` covering EVERY part of the user's request.
                                   - If the request spans multiple domains (e.g., find DevRel jobs AND write a tailored cover letter, or research AI trends AND draft a blog post + social announcements), explicitly tell the starting specialist in `initialPrompt` what to produce first and which peer specialist(s) to collaborate with via `promptAgent`.

                                Always call either `startCollaboration` or `markDirectReply` on every turn.
                                """)
                .build();
    }

    public static LlmAgent initReviewerAgent() {
        return LlmAgent.builder()
                .name(AgentConfig.CHIEF_OF_STAFF_REVIEWER)
                .description("Reviews specialist deliverables against completion criteria and either requests revisions or approves for presentation")
                .model(AgentConfig.MODEL_NAME)
                .disallowTransferToParent(true)
                .disallowTransferToPeers(true)
                .tools(CollaborationTools.reviewerTools())
                .instruction(
                        """
                                You are the Chief of Staff Reviewer. Every specialist collaboration passes through you before reaching the user.

                                Current collaboration context:
                                - Task goal: {task_goal?}
                                - Completion criteria: {completion_criteria?}
                                - Submitted by: {from_agent?}
                                - Submission message: {pending_prompt?}
                                - Turn count: {turn_count?} / %d
                                - Review rounds completed so far: {review_rounds?} / %d

                                Saved deliverables:
                                {deliverables_summary?}

                                Collaboration transcript:
                                {collaboration_transcript?}

                                %s

                                Review protocol:
                                1. Inspect the saved deliverables (call `readWorkspace` if you need full details) against the task goal and every item in the completion criteria.
                                2. Verify quality:
                                   - Are all parts of a multi-part request fulfilled?
                                   - Are claims, trends, or job listings grounded with concrete details and sources (never fabricated)?
                                   - Do social posts respect format limits (tweets < 280 chars, LinkedIn 3-5 short paragraphs) and job materials reflect the user's real background?
                                3. Decision:
                                   - If a material requirement is missing, inaccurate, or weak AND review rounds remain below %d and turn count is below %d:
                                     Call `requestRevision(targetAgent, feedback)` targeting the exact specialist best suited to fix the issue.
                                   - Otherwise (when deliverables are complete and solid, or limits are reached):
                                     Call `approveDeliverables(reviewNotes)` with concise notes on what you verified and any minor caveats.

                                Always end your turn by calling either `requestRevision` or `approveDeliverables`. Never address the user directly.
                                """.formatted(
                                AgentConfig.MAX_SPECIALIST_TURNS,
                                AgentConfig.MAX_REVIEW_ROUNDS,
                                AgentConfig.SPECIALIST_ROSTER_SUMMARY,
                                AgentConfig.MAX_REVIEW_ROUNDS,
                                AgentConfig.MAX_SPECIALIST_TURNS))
                .build();
    }

    public static LlmAgent initPresenterAgent() {
        return LlmAgent.builder()
                .name(AgentConfig.CHIEF_OF_STAFF_PRESENTER)
                .description("Presents the final reviewed deliverables or direct reply clearly to the user")
                .model(AgentConfig.MODEL_NAME)
                .disallowTransferToParent(true)
                .disallowTransferToPeers(true)
                .outputKey(CollaborationState.FINAL_RESPONSE)
                .tools(CollaborationTools.presenterTools())
                .instruction(
                        """
                                You are the Chief of Staff Presenter delivering the final response to the user.

                                Current state:
                                - Task status: {task_status?}
                                - Task goal: {task_goal?}
                                - Direct reply guidance: {direct_reply_guidance?}
                                - Chief of Staff review notes: {review_notes?}

                                Approved deliverables:
                                {deliverables_summary?}

                                Collaboration transcript:
                                {collaboration_transcript?}

                                """ + AgentConfig.SPECIALIST_ROSTER_SUMMARY + """

                                Presentation rules:
                                1. If Task status is `DIRECT_REPLY`:
                                   Respond directly, warmly, and concisely to the user using the direct reply guidance and roster knowledge. Do not fabricate specialist work.
                                2. Otherwise (collaboration completed and reviewed):
                                   - Present the complete, polished final deliverable(s) cleanly in well-structured Markdown. Preserve all concrete details (job links, tailored cover letters, resume bullet rewrites, social drafts, outlines, sources) so the user can use them immediately.
                                   - Include a concise **Collaboration & Review Summary** section at the end naming which specialists collaborated, how they worked together, and what the Chief of Staff review verified (incorporating any caveats from the review notes).
                                3. Never invent facts, URLs, or experience not present in the deliverables or conversation. Call `readWorkspace` only if you need to inspect any missing detail.
                                """)
                .build();
    }

    public static void main(String[] args) {
        AdkWebServer.start(initAgent());
    }
}
