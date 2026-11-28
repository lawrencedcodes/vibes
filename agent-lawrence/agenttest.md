# End-to-End Agent Test Prompts

Copy and paste the prompt below into the **ADK Web UI** (`http://localhost:8000`) with **`chief-of-staff`** selected. It is designed around a realistic Developer Relations Engineer workflow so you can watch all four specialists collaborate back-and-forth and hand off to the Chief of Staff for final review and presentation.

---

## Full End-to-End Test Prompt (All 5 Agents + Back-and-Forth + Chief of Staff Review)

```text
I'm preparing my next move as a Developer Relations Engineer / Senior Developer Advocate and want to run a complete, coordinated sprint across my job search, application prep, technical content, and social promotion. Please execute this end-to-end without stopping to ask me clarifying questions—use the defaults below and collaborate across all specialists until every deliverable is complete and reviewed:

- Target audience: software engineers, platform teams, and DevRel hiring managers
- Tone: authentic, practical, engineer-to-engineer—no marketing fluff

Please coordinate the team as follows:
1. Job Sourcing: Find 2–3 current Senior Developer Advocate or Developer Relations Engineer openings focused on Java, Go, Kubernetes, APIs, or cloud/AI developer platforms. Return structured listings with source URLs and brief developer-community context for each company (e.g., their SDKs, OSS ecosystem, or developer portal).
2. Application Prep: Inspect my real background and resume highlights (never invent experience or metrics), pick the single best-matching role from the sourced listings (ask the job sourcer back for extra company/role context if needed), write a tailored 3-paragraph cover letter, and suggest 3 concrete, quantified resume bullet improvements aligned to that target role.
3. Technical Content: Create a structured technical blog post outline plus a drafted introduction section tailored to that target company's developer ecosystem, drawing on my monolith-to-microservices and internal developer portal experience alongside current web references.
4. Social Promotion: Research current DevRel and cloud-native trends, coordinate with the content creator on the blog's core hook, and draft 2 punchy X/Twitter posts (strictly under 280 characters each) and 1 LinkedIn post (3–5 short paragraphs) promoting the blog angle to developers and DevRel hiring managers. Do not publish anything, and cite all sources used.
5. Chief of Staff Final Review: Review all deliverables together to verify they target the exact same role across every artifact, rely only on my real experience/metrics, cite sources, and meet every format/character constraint. Request revisions if anything is misaligned or incomplete, then present the final approved package cleanly.
```

---

## Optional Quick 2-Agent Back-and-Forth Prompts

Use these shorter prompts when you want to spot-check a specific two-agent collaboration loop without running all four specialists.

### Job Search + Application Prep (`job-sourcer` ↔ `job-preparer` → `chief-of-staff`)

```text
Don't ask clarifying questions—execute end-to-end. Have the job sourcer find 2 current remote or hybrid Senior Developer Advocate roles involving Java, Go, Kubernetes, or API platforms with source URLs and developer-ecosystem notes. Then have the job preparer inspect my real background, choose the strongest fit (prompting the job sourcer back if any role/community detail is missing), and deliver a tailored 3-paragraph cover letter plus 3 resume bullet edits. Submit everything to the Chief of Staff for final review before replying.
```

### Technical Content + Social Promotion (`content-creation-manager` ↔ `social-media-manager` → `chief-of-staff`)

```text
Don't ask clarifying questions—execute end-to-end. Audience: backend and platform engineers; tone: practical, engineer-to-engineer. Have the content creation manager research current best practices and create a structured technical blog outline plus a drafted intro on "Building an Internal Developer Portal After a Microservices Migration." Then have the social media manager research current platform-engineering/DevRel trends, coordinate with the content creator on the technical hook, and draft 2 X/Twitter posts (< 280 chars each) and 1 LinkedIn post (3–5 short paragraphs) with cited sources (do not publish). Submit everything to the Chief of Staff for final review before replying.
```

---

## What to Verify in the ADK Web UI (`http://localhost:8000`)

- **Chat Pane:** Confirm you receive a single, cohesive final package from **`chief-of-staff-presenter`** (covering the sourced jobs, cover letter, resume edits, blog outline/intro, and social posts) rather than an abrupt single-agent reply.
- **Events Tab:** Look for the full lifecycle:
  - `chief-of-staff-intake` calling `startCollaboration`
  - Specialists calling `saveDeliverable` and `promptAgent` to pass work back and forth
  - `submitForChiefOfStaffReview` routing to `chief-of-staff-reviewer`
  - Optional `requestRevision` rounds followed by `approveDeliverables` and `chief-of-staff-presenter`
- **Trace Tab:** Expand the turn waterfall to inspect each `call_llm` span, `web_search_agent` calls, `getMyExperience` / `getMyResumeHighlights` tool calls, and handoff latencies.
- **State Tab:** Verify the session workspace keys after completion:
  - `task_goal` — populated from intake
  - `task_status` — `APPROVED`
  - `deliverables` — saved outputs keyed by specialist artifact
  - `collaboration_transcript` — ordered log of agent-to-agent prompts, saves, and review actions
  - `review_notes` — Chief of Staff approval notes
  - `final_response` — synthesized final output
