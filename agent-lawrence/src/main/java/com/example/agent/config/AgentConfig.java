package com.example.agent.config;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Shared constants, agent names, collaboration bounds, and specialist roster metadata.
 */
public final class AgentConfig {

    public static final String MODEL_NAME = "gemini-2.5-flash";

    // Workflow & Chief of Staff agents
    public static final String CHIEF_OF_STAFF = "chief-of-staff";
    public static final String CHIEF_OF_STAFF_INTAKE = "chief-of-staff-intake";
    public static final String COLLABORATION_LOOP = "collaboration-loop";
    public static final String COLLABORATION_DISPATCHER = "collaboration-dispatcher";
    public static final String CHIEF_OF_STAFF_REVIEWER = "chief-of-staff-reviewer";
    public static final String CHIEF_OF_STAFF_PRESENTER = "chief-of-staff-presenter";

    // Specialist agents
    public static final String SOCIAL_MEDIA_MANAGER = "social-media-manager";
    public static final String CONTENT_CREATION_MANAGER = "content-creation-manager";
    public static final String JOB_SOURCER = "job-sourcer";
    public static final String JOB_PREPARER = "job-preparer";

    // Internal AgentTool helper for Google Search
    public static final String WEB_SEARCH_AGENT = "web_search_agent";

    // Collaboration loop bounds
    public static final int MAX_SPECIALIST_TURNS = 10;
    public static final int MAX_REVIEW_ROUNDS = 2;
    public static final int MAX_LOOP_ITERATIONS = 14;

    public static final Set<String> SPECIALIST_AGENTS = Collections.unmodifiableSet(
            new LinkedHashSet<>(List.of(
                    SOCIAL_MEDIA_MANAGER,
                    CONTENT_CREATION_MANAGER,
                    JOB_SOURCER,
                    JOB_PREPARER)));

    public static final String SPECIALIST_ROSTER_SUMMARY = """
            Available specialist agents (use these exact names):
            - social-media-manager: Social media trend research (X/Twitter, LinkedIn, Bluesky, Threads), profile/bio audits, content calendars & post ideation, and drafting short social posts (tweets < 280 chars, 3-5 paragraph LinkedIn posts). Uses live web search.
            - content-creation-manager: Long-form technical content (blog posts, technical whitepapers, deep-dive outlines and full draft sections), plus multi-format promotional tweets and LinkedIn posts grounded in live web research.
            - job-sourcer: Searches live Developer Advocate / DevRel job openings, researches company engineering blogs and developer-community context, and produces structured job leads with source URLs.
            - job-preparer: Tailors job application materials using the user's real career background and resume highlights (cover letters, resume bullet rewrites/fixes, interview prep talking points, and thank-you notes).""";

    private AgentConfig() {
    }
}
