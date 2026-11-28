# Personal Assistant Multi-Agent System (Google ADK for Java)

A multi-agent personal assistant built with [Google's Agent Development Kit (ADK)](https://google.github.io/adk-docs/) in Java (`1.14.0`). You interact with a single **Chief of Staff** root pipeline through the local ADK Web UI at **`http://localhost:8000`**. Specialists collaborate iteratively—prompting each other back and forth across turns via shared session state—until the task is complete, and then hand off all deliverables to the **Chief of Staff** for mandatory final review, optional revision, and final presentation to you.

---

## Architecture Overview

```text
                           ┌──────────────────────┐
                           │   You (ADK Web UI)   │
                           │ http://localhost:8000│
                           └──────────┬───────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                   chief-of-staff (Root SequentialAgent)                     │
│                                                                             │
│  1. chief-of-staff-intake (LlmAgent)                                        │
│     • Resets per-turn collaboration control state                           │
│     • Calls startCollaboration(...) or markDirectReply(...)                 │
│                                     │                                       │
│                                     ▼                                       │
│  2. collaboration-loop (LoopAgent, maxIterations = 14)                      │
│     └── collaboration-dispatcher (CollaborationDispatcherAgent)             │
│           Routes dynamically from session state (`next_agent`, `task_status`)│
│           with safety guards (max 10 specialist turns, max 2 review rounds, │
│           and forgot-handoff auto-recovery):                                │
│           ┌─────────────────────────┼──────────────────────────┐            │
│           ▼                         ▼                          ▼            │
│   ┌───────────────┐       ┌───────────────────┐       ┌───────────────┐     │
│   │ social-media- │◄─────►│ content-creation- │◄─────►│  job-sourcer  │     │
│   │    manager    │       │      manager      │       │ (+web_search) │     │
│   │ (+web_search) │       │   (+web_search)   │       └───────┬───────┘     │
│   └───────┬───────┘       └─────────┬─────────┘               │             │
│           │                         │                         ▼             │
│           │                         │                 ┌───────────────┐     │
│           │                         │                 │ job-preparer  │     │
│           │                         │                 │ (resume tools)│     │
│           └─────────────────────────┼─────────────────────────┘             │
│                                     │ submitForChiefOfStaffReview(...)      │
│                                     ▼                                       │
│                       ┌───────────────────────────┐                         │
│                       │  chief-of-staff-reviewer  │                         │
│                       │ requestRevision / approve │                         │
│                       └─────────────┬─────────────┘                         │
│                                     │ escalate = true (APPROVED)            │
│                                     ▼                                       │
│  3. chief-of-staff-presenter (LlmAgent, outputKey = "final_response")       │
│     • Always runs after collaboration-loop exits                            │
│     • Synthesizes approved deliverables & review notes into the final reply │
└─────────────────────────────────────────────────────────────────────────────┘
```

All `LlmAgent`s (including the `web_search_agent` wrapped inside `AgentTool`) run on **`gemini-2.5-flash`** with `disallowTransferToParent(true)` and `disallowTransferToPeers(true)` so all routing is explicit, auditable, and driven by `CollaborationTools` + shared ADK session state. Live Google Search is isolated inside a dedicated `web_search_agent` via `WebSearchToolFactory` (`AgentTool`) so it never conflicts with custom `FunctionTool` declarations on Gemini 2.5 Flash.

### Agent Roster

| Agent Name | Type | Role & Tools | Best Used For |
| :--- | :--- | :--- | :--- |
| **`chief-of-staff`** | `SequentialAgent` | Root 3-stage pipeline (`intake` → `collaboration-loop` → `presenter`). | Entry point for every request in the ADK Web UI. |
| **`chief-of-staff-intake`** | `LlmAgent` | Stage 1 intake; tools: `startCollaboration`, `markDirectReply`, `readWorkspace`. | Scoping user intent, setting completion criteria, and picking the starting specialist (or bypassing directly to presenter for simple meta-questions). |
| **`collaboration-loop`** / **`collaboration-dispatcher`** | `LoopAgent` / `BaseAgent` | Stage 2 bounded orchestration loop (`maxIterations = 14`). | Deterministic multi-hop dispatching, turn-budget enforcement (`MAX_SPECIALIST_TURNS = 10`), and forgot-handoff recovery. |
| **`social-media-manager`** | `LlmAgent` | Social media specialist; tools: `web_search_agent`, `readWorkspace`, `saveDeliverable`, `promptAgent`, `submitForChiefOfStaffReview`. | Trend research, audience/profile analysis, social ideation, and drafting LinkedIn/X posts (cites sources; never publishes). |
| **`content-creation-manager`** | `LlmAgent` | Long-form & editorial content specialist; tools: `web_search_agent` + collaboration tools. | Outlining and drafting technical blogs, whitepapers, newsletters, LinkedIn articles, and tweet variations backed by current facts. |
| **`job-sourcer`** | `LlmAgent` | DevRel job search specialist; tools: `web_search_agent` + collaboration tools. | Searching live Developer Relations / Developer Advocate openings, gathering company dev-community context, and collaborating with `job-preparer`. |
| **`job-preparer`** | `LlmAgent` | Application & career specialist; tools: `getMyExperience`, `getMyResumeHighlights` + collaboration tools. | Tailored cover letters, resume bullet improvements, and post-interview thank-you notes grounded in your career profile. |
| **`chief-of-staff-reviewer`** | `LlmAgent` | Quality gate inside the loop; tools: `readWorkspace`, `requestRevision`, `approveDeliverables`. | Reviewing deliverables against completion criteria, requesting targeted revisions (up to `MAX_REVIEW_ROUNDS = 2`), or approving to exit the loop. |
| **`chief-of-staff-presenter`** | `LlmAgent` | Stage 3 final presenter (`outputKey = "final_response"`); tool: `readWorkspace`. | Delivering a cohesive, polished final response to the user from approved deliverables and review notes. |
| **`web_search_agent`** | `LlmAgent` (via `AgentTool`) | Dedicated search helper (`GoogleSearchTool.INSTANCE`). | Live web search for `social-media-manager`, `content-creation-manager`, and `job-sourcer` without tool-declaration conflicts. |

---

## Prerequisites

- **Java 17+**
- **Apache Maven 3.8+**
- **Google Gemini API Key** (from [Google AI Studio](https://aistudio.google.com/))

---

## Quick Start

### 1. Configure your API key

Open `.env` in the project root and replace `your_key_here` with your Gemini API key:

```dotenv
GOOGLE_GENAI_USE_VERTEXAI=0
GOOGLE_API_KEY=your_actual_api_key_here
```

> **Note:** Make sure `GOOGLE_API_KEY` and `GOOGLE_GENAI_USE_VERTEXAI` are exported in your terminal session if your shell does not automatically load `.env`:
>
> ```bash
> set -a && source .env && set +a
> ```

### 2. Launch the ADK Web Server

From the project root directory, run:

```bash
mvn compile exec:java -Dexec.mainClass=com.example.agent.ChiefOfStaffAgent
```

### 3. Open the Web UI

Navigate to **[http://localhost:8000](http://localhost:8000)** in your browser.

### 4. Run Automated Tests (Offline)

The JUnit 5 test suite verifies the agent graph topology, tool schemas, and full multi-hop collaboration workflow **completely offline** (no `GOOGLE_API_KEY` required):

```bash
mvn test
```

---

## Using the ADK Web UI (`localhost:8000`)

The ADK Web UI is split into two main areas: the **Chat Workspace** (right/center) where you talk to your agents, and the **Inspector Sidebar** (left) where you can watch the full multi-agent collaboration unfold step-by-step.

### Top Bar & Chat Controls

- **Agent Selector (top-left dropdown):** Choose **`chief-of-staff`**. Always chat with the root pipeline so intake, iterative specialist collaboration, Chief of Staff review, and final presentation run automatically.
- **Session ID & `+ New Session`:** Displays the active conversation's unique Session ID. Click **+ New Session** to start a fresh thread with clean memory and empty state.
- **Token Streaming toggle:** Controls whether responses stream word-by-word as the model generates them or appear all at once after completion.
- **Chat Input & Inline Badges:** Type your prompt at the bottom and press **Enter**. As agents collaborate, you'll see clickable badges inline in the chat for tool calls (`startCollaboration`, `web_search_agent`, `saveDeliverable`, `promptAgent`, `submitForChiefOfStaffReview`, `requestRevision`, `approveDeliverables`)—clicking any badge jumps straight to that step in the Inspector.

---

### Inspector Sidebar Tabs Explained

#### 1. **Trace**
Shows a hierarchical timing breakdown of every turn in your conversation—similar to a performance waterfall in browser DevTools.
- **What you'll see:** Each user message expands into nested spans for `chief-of-staff`, `chief-of-staff-intake`, `collaboration-loop`, `collaboration-dispatcher`, each specialist turn, `web_search_agent` lookups, `chief-of-staff-reviewer`, and `chief-of-staff-presenter`.
- **When to use it:** Click any span to inspect the exact prompt sent to Gemini, tool arguments/results, and where latency is being spent.

#### 2. **Events**
An immutable, chronological log of every discrete step that happened in the current session (user inputs, tool calls, tool responses, dispatcher state transitions, loop escalations, and final replies).
- **What you'll see:** A numbered sequence of events tagged with the authoring agent (for example: `chief-of-staff-intake` → `job-sourcer` → `job-preparer` → `job-sourcer` → `job-preparer` → `chief-of-staff-reviewer` → `chief-of-staff-presenter`).
- **Event Inspector sub-views:** Clicking an event lets you inspect:
  - **Event:** The structured ADK event payload (author, content, actions such as `stateDelta` and `escalate`).
  - **Request / Response:** The underlying LLM request and response payloads for that step.
  - **Graph:** A visual diagram of the 3-stage pipeline, dispatcher, specialists, reviewer, and `web_search_agent` highlighting the active node during that event.

#### 3. **State**
A mutable key-value store scoped to the active session that drives the collaboration workspace and is visible live in the ADK Web UI **State** tab:

| State Key | Purpose |
| :--- | :--- |
| **`task_goal`** | Normalized goal set by `chief-of-staff-intake` for the current request. |
| **`completion_criteria`** | Explicit definition of done that `chief-of-staff-reviewer` validates against. |
| **`task_status`** | Current workflow phase: `INTAKE`, `IN_PROGRESS`, `IN_REVIEW`, `REVISION_REQUESTED`, `APPROVED`, or `DIRECT_REPLY`. |
| **`next_agent`** | Canonical name of the participant `collaboration-dispatcher` will invoke on the next loop iteration. |
| **`from_agent`** | Agent that initiated the latest handoff or revision request. |
| **`pending_prompt`** | Targeted prompt/instructions passed to `next_agent` for the current hop. |
| **`turn_count`** / **`review_rounds`** | Counters enforcing bounded execution (`MAX_SPECIALIST_TURNS = 10`, `MAX_REVIEW_ROUNDS = 2`). |
| **`deliverables`** | Structured map (`deliverableKey → content`) of all drafts and research saved via `saveDeliverable(...)`. |
| **`deliverables_summary`** | Formatted view of `deliverables` injected into specialist, reviewer, and presenter prompts. |
| **`collaboration_transcript`** | Running chronological log of every inter-agent handoff, review request, revision, and approval. |
| **`review_feedback`** | Specific revision instructions sent by `chief-of-staff-reviewer` when calling `requestRevision(...)`. |
| **`review_notes`** | Final quality-check summary recorded by `chief-of-staff-reviewer` upon `approveDeliverables(...)`. |
| **`final_response`** | Final synthesized user-facing output written by `chief-of-staff-presenter` (`outputKey`). |

#### 4. **Artifacts**
A panel for binary or file-like outputs generated or uploaded during a session (such as Markdown drafts, PDFs, resumes, images, or JSON exports) tracked via ADK's artifact service.
- **Current status:** **Artifacts** will be empty until you attach tools or agent logic that save files as artifacts (e.g., exporting a tailored resume or cover letter to a downloadable file).

#### 5. **Sessions**
Lists all conversation threads created for the selected agent.
- **What it's for:** Switching back to an earlier conversation to continue where you left off, comparing how different prompts behaved, or deleting old test sessions.
- **Good to know:** `AdkWebServer` uses an in-memory session service by default, so sessions are cleared whenever you stop and restart the server.

#### 6. **Eval & Eval Sets**
Built-in regression testing tools for measuring whether changes to your agent instructions or tools improve—or accidentally break—your assistant.
- **Eval Sets:** Named collections of saved "golden" test cases recording prompts, expected tool/handoff trajectories, and reference responses.
- **Evals (Running Evaluations):** Runs your current agent configuration against every test case in an Eval Set and scores **Tool Trajectory** and **Response Match**.
- **How to use them in the UI:**
  1. Have a conversation with `chief-of-staff` that collaborates and responds the way you want.
  2. Open the **Eval** tab, create a new **Eval Set** (e.g., `collaboration-smoke-tests`), and click **Add current session** to save that conversation as a test case.
  3. After editing instructions or tools and restarting the server, return to the **Eval** tab, select your Eval Set, and click **Run Evaluation**.

---

## Multi-Agent Back-and-Forth Workflows

Unlike a single-step delegation router, a single user prompt can now trigger **autonomous multi-hop collaboration** among specialists before the Chief of Staff reviews and presents the final output:

1. **Job Discovery ↔ Application Prep (Back-and-Forth + Review)**
   - Prompt: *"Find a current Senior Developer Advocate opening focused on Java & AI, research their developer community, and draft a tailored cover letter using my background."*
   - Flow:
     1. `chief-of-staff-intake` scopes the goal and routes to `job-sourcer`.
     2. `job-sourcer` searches live openings via `web_search_agent`, saves `job_listings`, and calls `promptAgent("job-preparer", ...)`.
     3. `job-preparer` loads your profile (`getMyExperience`, `getMyResumeHighlights`), drafts the letter, and can prompt `job-sourcer` **back** if it needs deeper company dev-community research.
     4. Once all pieces are complete, the finishing specialist calls `submitForChiefOfStaffReview(...)`.
     5. `chief-of-staff-reviewer` checks everything against `completion_criteria`—requesting a targeted revision via `requestRevision(...)` if needed, or calling `approveDeliverables(...)`.
     6. `chief-of-staff-presenter` synthesizes the approved listings, research, and cover letter into one clean final response.

2. **Long-Form Content ↔ Social Media Promotion**
   - Prompt: *"Research current trends in Java AI agents, outline a 1,500-word technical blog post, and draft a matching LinkedIn post and X thread to promote it."*
   - Flow: `chief-of-staff-intake` → `content-creation-manager` (research + blog outline via `saveDeliverable`) ↔ `social-media-manager` (trend validation + LinkedIn/X drafts) → `chief-of-staff-reviewer` → `chief-of-staff-presenter`.

3. **Direct-Reply Bypass**
   - Simple meta-questions (e.g., *"What specialists do you manage?"*) are marked via `markDirectReply(...)` in intake, skipping the specialist loop immediately and going straight to `chief-of-staff-presenter`.

4. **Built-in Reliability Guards**
   - **Bounded turns:** After `MAX_SPECIALIST_TURNS` (10), `promptAgent` and `collaboration-dispatcher` force a handoff to `chief-of-staff-reviewer` so agents can never loop infinitely.
   - **Bounded revisions:** `chief-of-staff-reviewer` can request up to `MAX_REVIEW_ROUNDS` (2) revisions before finalizing.
   - **Forgot-handoff recovery:** If a specialist outputs plain text without calling a handoff tool, `collaboration-dispatcher` automatically captures its response into `deliverables` and routes to `chief-of-staff-reviewer`.

---

## How to Use Each Agent (With Example Prompts)

Because `chief-of-staff` orchestrates automatically based on your goal, simply describe the outcome you want in natural language.

### 1. Social Media Manager (`social-media-manager`)
- *"Research current developer discussions around Java AI agents and draft a LinkedIn post announcing my multi-agent ADK project. Keep it punchy and cite sources."*
- *"Turn these notes into a 4-post X/Twitter thread for developers, each under 280 characters: [paste notes]."*

### 2. Content Creation Manager (`content-creation-manager`)
- *"Create a detailed outline and introductory section for a technical blog post comparing single-agent and multi-agent architectures in Java with Google ADK."*
- *"Draft a technical whitepaper outline on deterministic state-driven agent loops, plus 3 tweet variations to promote it."*

### 3. Job Sourcer (`job-sourcer`)
- *"Find active remote Senior or Staff Developer Advocate roles focused on Java, cloud, or AI tooling, and summarize each company's developer community presence with links."*

### 4. Job Preparer (`job-preparer`)
- *"Using my experience and resume highlights, write a tailored cover letter for this Senior Developer Advocate JD: [paste JD]."*
- *"Review and tighten these 5 resume bullet points to emphasize measurable developer community impact, then draft a post-interview thank-you note."*

---

## Tips for Getting the Best Results

- **State the full end-to-end outcome:** Ask for multi-step goals in one prompt (e.g., *"Find a role AND write the cover letter"* or *"Outline the blog AND draft the LinkedIn promo"*) so the specialists collaborate automatically before Chief of Staff review.
- **Give clear constraints:** Mention target audience, platform (LinkedIn vs. X), desired length, and tone.
- **Inspect the State tab:** If you want to see every intermediate draft and handoff note, open the **State** tab in `http://localhost:8000` to inspect `deliverables`, `collaboration_transcript`, and `review_notes`.
- **Iterate in-place:** Ask for follow-up refinements in the same session to build on earlier context.

---

## Current Capabilities & Limitations

- **Live web search enabled:** `social-media-manager`, `content-creation-manager`, and `job-sourcer` can search the live web via the isolated `web_search_agent` (`AgentTool` wrapping `GoogleSearchTool`).
- **True iterative peer collaboration:** Any specialist can prompt any other specialist back and forth, share structured drafts via `saveDeliverable`, and inspect the workspace via `readWorkspace`.
- **Mandatory Chief of Staff review:** Completed outputs are reviewed by `chief-of-staff-reviewer` (with revision capability) and presented cohesively by `chief-of-staff-presenter`.
- **Personal career context:** `job-preparer` includes `getMyExperience` and `getMyResumeHighlights` tools to ground career deliverables.
- **Current limitations:**
  - Agents draft social posts and emails as text rather than publishing directly to X, LinkedIn, or external APIs.
  - Sessions are stored in memory by default when running `AdkWebServer`, so they reset when the server restarts.

---

## Project Structure

```text
.
├── .env                                                                 # API key & Vertex AI configuration
├── pom.xml                                                              # Maven config (Java 17, google-adk 1.14.0, -parameters, JUnit 5)
├── README.md                                                            # This guide
├── src/main/java/com/example/agent/
│   ├── ChiefOfStaffAgent.java                                           # Root 3-stage SequentialAgent (intake, loop, presenter) + AdkWebServer main
│   ├── SocialMediaManagerAgent.java                                     # Social media specialist (web_search_agent + collaboration tools)
│   ├── ContentCreationManagerAgent.java                                 # Long-form content specialist (web_search_agent + collaboration tools)
│   ├── JobSourcerAgent.java                                             # Live DevRel job sourcer (web_search_agent + collaboration tools)
│   ├── JobPreparerAgent.java                                            # Career specialist (getMyExperience/Highlights + collaboration tools)
│   ├── config/
│   │   └── AgentConfig.java                                             # Model name, canonical agent names, turn/review bounds, specialist roster
│   ├── state/
│   │   └── CollaborationState.java                                      # Session state keys, status constants, transcript & deliverable helpers
│   ├── tools/
│   │   ├── CollaborationTools.java                                      # Intake, specialist, reviewer & presenter FunctionTools
│   │   └── WebSearchToolFactory.java                                    # Isolated web_search_agent wrapped in AgentTool
│   └── workflow/
│       └── CollaborationDispatcherAgent.java                            # Deterministic BaseAgent dispatcher inside collaboration-loop
└── src/test/java/com/example/agent/
    ├── AgentGraphArchitectureTest.java                                  # Offline topology, model, tool-isolation, DOT graph & schema tests
    └── CollaborationWorkflowTest.java                                   # Offline InMemoryRunner multi-hop, bypass, recovery & budget tests
```

To customize any agent's behavior, edit its `.instruction(...)` in the corresponding Java file and restart the Maven command.

---

## Troubleshooting

| Issue | Fix |
| :--- | :--- |
| **API key / authentication errors** | Verify `GOOGLE_API_KEY` is set in `.env` and exported in your shell (`echo $GOOGLE_API_KEY`). Ensure `GOOGLE_GENAI_USE_VERTEXAI=0` when using a Google AI Studio key. |
| **Port `8000` already in use** | Stop any existing `ChiefOfStaffAgent` process (`Ctrl+C` in its terminal or `lsof -i :8000`) before restarting. |
| **Changes to Java files not taking effect** | Stop the running server (`Ctrl+C`) and re-run `mvn compile exec:java -Dexec.mainClass=com.example.agent.ChiefOfStaffAgent`. |
| **Workflow doesn't route as expected** | Open the **Events** and **State** tabs in `http://localhost:8000` to inspect `task_status`, `next_agent`, `pending_prompt`, and `collaboration_transcript`. |
| **Tool parameter binding errors after recompiling** | Run `mvn clean compile` so `maven-compiler-plugin` recompiles all classes with `<parameters>true</parameters>` enabled for ADK `ToolContext` injection. |
