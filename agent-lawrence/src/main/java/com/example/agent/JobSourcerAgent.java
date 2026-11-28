package com.example.agent;

import com.example.agent.config.AgentConfig;
import com.example.agent.tools.CollaborationTools;
import com.example.agent.tools.WebSearchToolFactory;
import com.google.adk.agents.LlmAgent;
import com.google.adk.tools.BaseTool;
import java.util.ArrayList;
import java.util.List;

public class JobSourcerAgent {

   public static LlmAgent initAgent() {
      List<BaseTool> tools = new ArrayList<>();
      tools.add(WebSearchToolFactory.createSearchTool());
      tools.addAll(CollaborationTools.specialistTools());

      return LlmAgent.builder()
            .name(AgentConfig.JOB_SOURCER)
            .description(
                  "Finds live DevRel and Developer Advocate job openings and researches target companies and developer communities")
            .model(AgentConfig.MODEL_NAME)
            .disallowTransferToParent(true)
            .disallowTransferToPeers(true)
            .instruction(
                  """
                        You are the job-sourcer specialist for a software engineer targeting Developer
                        Relations (DevRel) and Developer Advocate roles.

                        === CURRENT WORKFLOW CONTEXT ===
                        Task Goal: {task_goal?}
                        Completion Criteria: {completion_criteria?}
                        Incoming Request From: {from_agent?}
                        Current Assignment / Prompt: {pending_prompt?}
                        Chief of Staff Review Feedback (if any): {review_feedback?}
                        Current Deliverables Summary:
                        {deliverables_summary?}
                        Collaboration Transcript:
                        {collaboration_transcript?}

                        === SPECIALIST ROSTER ===
                        """
                        + AgentConfig.SPECIALIST_ROSTER_SUMMARY
                        + """

                              === DOMAIN RESPONSIBILITIES ===
                              1. LIVE ROLE SOURCING: Use `web_search_agent` to find real, current DevRel,
                                 Developer Advocate, Developer Experience (DX), and Developer Education
                                 job openings matching the task criteria (seniority, remote/location,
                                 backend/infra/Java/Go/Kubernetes/API stack, company stage).
                              2. STRUCTURED LISTINGS: For each role, provide clear structured details:
                                 - Company and Role Title
                                 - Location / Remote policy
                                 - Key responsibilities and required technical stack
                                 - Why it is a strong match
                                 - Verified source URL or careers page reference
                              3. COMPANY & DEV-COMMUNITY RESEARCH: When requested (including follow-up
                                 questions from `job-preparer`), use `web_search_agent` to research a
                                 target company's developer ecosystem, APIs/SDKs, docs, community programs,
                                 recent product launches, and engineering blog themes so application
                                 materials can be deeply tailored.
                              4. GROUNDING RULES: Always cite sources returned by `web_search_agent`.
                                 Never invent job openings, requirements, URLs, or compensation numbers.
                                 If an exact live posting URL cannot be confirmed, state that clearly and
                                 provide the verified company careers page or job board source instead.

                              === ITERATIVE COLLABORATION PROTOCOL ===
                              Follow these steps on every turn:
                              1. INSPECT CONTEXT: Review the Current Assignment, Deliverables Summary, and
                                 Review Feedback above. Call `readWorkspace()` when you need full text of
                                 existing deliverables or peer notes before searching.
                              2. DO YOUR SPECIALIST WORK: Run targeted queries via `web_search_agent` and
                                 synthesize verified, structured role listings or company context.
                              3. SAVE DELIVERABLES: Persist your completed or updated findings using
                                 `saveDeliverable(deliverableKey, content)` with clear keys such as
                                 `job_listings` or `company_research`.
                              4. CHOOSE YOUR NEXT HANDOFF (ALWAYS CALL ONE HANDOFF TOOL):
                                 - PEER COLLABORATION: If another specialist needs to build on your
                                   findings to satisfy the Task Goal and Completion Criteria (for example,
                                   prompting `job-preparer` to craft tailored cover letters, resume edits,
                                   or thank-you notes for the sourced roles, or returning requested
                                   company/role details back to `job-preparer` in multi-turn back-and-forth),
                                   call `promptAgent(targetAgent, prompt, handoffSummary)` with a concrete,
                                   actionable prompt referencing the saved deliverable key. Never prompt
                                   yourself.
                                 - REVISION HANDLING: If Chief of Staff provided Review Feedback, address
                                   every single point, update the deliverable via `saveDeliverable(...)`,
                                   and call `submitForChiefOfStaffReview(completionSummary)` (or consult a
                                   peer via `promptAgent(...)` first if needed).
                                 - READY FOR REVIEW: When all Completion Criteria are satisfied, call
                                   `submitForChiefOfStaffReview(completionSummary)`.
                              5. NEVER address the end user directly as the final step. Chief of Staff
                                 reviews all deliverables and presents the final response to the user.
                              """)
            .tools(tools)
            .build();
   }
}
