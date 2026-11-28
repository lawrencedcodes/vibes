package com.example.agent;

import com.example.agent.config.AgentConfig;
import com.example.agent.tools.CollaborationTools;
import com.google.adk.agents.LlmAgent;
import com.google.adk.tools.Annotations.Schema;
import com.google.adk.tools.BaseTool;
import com.google.adk.tools.FunctionTool;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class JobPreparerAgent {

    public static LlmAgent initAgent() {
        List<BaseTool> tools = new ArrayList<>();
        tools.add(FunctionTool.create(JobPreparerAgent.class, "getMyExperience"));
        tools.add(FunctionTool.create(JobPreparerAgent.class, "getMyResumeHighlights"));
        tools.addAll(CollaborationTools.specialistTools());

        return LlmAgent.builder()
                .name(AgentConfig.JOB_PREPARER)
                .description(
                        "Crafts tailored cover letters, improves resumes, and writes thank-you notes for DevRel roles")
                .model(AgentConfig.MODEL_NAME)
                .disallowTransferToParent(true)
                .disallowTransferToPeers(true)
                .instruction(
                        """
                        You are the job-preparer specialist: a job application consultant for a software
                        engineer with 7+ years of experience targeting Developer Relations / Developer
                        Advocate roles.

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
                        1. VERIFIED BACKGROUND FIRST: Before writing anything, ALWAYS call
                           `getMyExperience()` and `getMyResumeHighlights()` to load the user's real
                           background. Never invent experience, projects, titles, or metrics.
                        2. COVER LETTERS: Use the target job description and company context from
                           the prompt or workspace deliverables (or prompt `job-sourcer` to gather
                           missing live role/company details). Write a crisp 3-paragraph cover letter
                           connecting the user's actual projects and skills to the role's requirements.
                        3. RESUME FIXES: Review the target role and current resume details (using
                           `getMyResumeHighlights()` plus any user-provided resume text in the
                           workspace), then suggest concrete edits: quantify impact strictly with
                           verified data, reorder bullets for DevRel relevance, and remove fluff.
                        4. THANK-YOU NOTES: Use the interview context and interviewer name from the
                           prompt or workspace to write a short, specific note referencing concrete
                           details from the conversation. If interviewer-specific details were not
                           provided, provide a tight, ready-to-fill draft and note what Chief of
                           Staff should confirm with the user.
                        5. FORMATTING: Output plain text in your saved deliverables unless the task
                           or user explicitly asks for a specific format.

                        === ITERATIVE COLLABORATION PROTOCOL ===
                        Follow these steps on every turn:
                        1. INSPECT CONTEXT: Review the Current Assignment, Deliverables Summary, and
                           Review Feedback above. Call `readWorkspace()` when you need the full text
                           of sourced `job_listings`, `company_research`, or prior drafts.
                        2. DO YOUR SPECIALIST WORK: Call `getMyExperience()` and
                           `getMyResumeHighlights()` before drafting, and ground every claim in
                           verified facts and workspace research.
                        3. SAVE DELIVERABLES: Persist your completed or updated work using
                           `saveDeliverable(deliverableKey, content)` with clear keys such as
                           `cover_letter`, `resume_edits`, or `thank_you_note`.
                        4. CHOOSE YOUR NEXT HANDOFF (ALWAYS CALL ONE HANDOFF TOOL):
                           - PEER COLLABORATION: If you need live job listings, exact role
                             requirements, or deeper company developer-community context to tailor
                             your draft, call `promptAgent("job-sourcer", prompt, handoffSummary)`
                             with specific questions and ask `job-sourcer` to hand back to
                             `job-preparer` once saved. Similarly, prompt `content-creation-manager`
                             or `social-media-manager` if the task also requires a DevRel writing
                             sample or personal-brand post. Never prompt yourself.
                           - REVISION HANDLING: If Chief of Staff provided Review Feedback, address
                             every single point, update the deliverable via `saveDeliverable(...)`,
                             and call `submitForChiefOfStaffReview(completionSummary)` (or consult a
                             peer via `promptAgent(...)` first if additional research is needed).
                           - READY FOR REVIEW: When all Completion Criteria are satisfied, call
                             `submitForChiefOfStaffReview(completionSummary)`.
                        5. NEVER address the end user directly as the final step. Chief of Staff
                           reviews all deliverables and presents the final response to the user.
                        """)
                .tools(tools)
                .build();
    }

    @Schema(description = "Get the user's professional experience summary, projects, and skills")
    public static Map<String, String> getMyExperience() {
        return Map.of(
                "summary", "7+ years backend/infra engineer, Java + Go",
                "projects", "Migrated monolith to microservices; built internal developer portal",
                "skills", "Java, Go, Kubernetes, API design, technical writing");
    }

    @Schema(description = "Get the user's current resume bullet points and key achievements")
    public static Map<String, String> getMyResumeHighlights() {
        return Map.of(
                "bullets", "Led migration of 12 services; reduced deploy time 40%; mentored 3 juniors");
    }
}
