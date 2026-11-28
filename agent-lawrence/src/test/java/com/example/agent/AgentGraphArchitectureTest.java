package com.example.agent;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.example.agent.config.AgentConfig;
import com.example.agent.state.CollaborationState;
import com.example.agent.tools.CollaborationTools;
import com.example.agent.workflow.CollaborationDispatcherAgent;
import com.google.adk.agents.BaseAgent;
import com.google.adk.agents.LlmAgent;
import com.google.adk.agents.LoopAgent;
import com.google.adk.agents.SequentialAgent;
import com.google.adk.models.Model;
import com.google.adk.tools.AgentTool;
import com.google.adk.tools.BaseTool;
import com.google.adk.tools.FunctionTool;
import com.google.adk.tools.GoogleSearchTool;
import com.google.adk.web.AgentGraphGenerator;
import com.google.genai.types.FunctionDeclaration;
import com.google.genai.types.Schema;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/**
 * Verifies the multi-agent graph topology, model configuration, tool isolation,
 * and schema generation without requiring a live GOOGLE_API_KEY.
 */
class AgentGraphArchitectureTest {

    @Test
    void rootAgentConstructsWithoutApiKeyAndHasThreeStageSequentialPipeline() {
        BaseAgent root = ChiefOfStaffAgent.initAgent();
        assertNotNull(root);

        SequentialAgent rootSequential = assertInstanceOf(SequentialAgent.class, root);
        assertEquals(AgentConfig.CHIEF_OF_STAFF, rootSequential.name());

        List<? extends BaseAgent> stages = rootSequential.subAgents();
        assertEquals(3, stages.size(), "Root SequentialAgent must have exactly 3 stages");

        LlmAgent intake = assertInstanceOf(LlmAgent.class, stages.get(0));
        assertEquals(AgentConfig.CHIEF_OF_STAFF_INTAKE, intake.name());

        LoopAgent loop = assertInstanceOf(LoopAgent.class, stages.get(1));
        assertEquals(AgentConfig.COLLABORATION_LOOP, loop.name());
        assertNotNull(loop.maxIterations(), "LoopAgent must specify a bounded maxIterations");
        assertTrue(loop.maxIterations() > 0, "LoopAgent maxIterations must be positive");
        assertEquals(AgentConfig.MAX_LOOP_ITERATIONS, loop.maxIterations());

        LlmAgent presenter = assertInstanceOf(LlmAgent.class, stages.get(2));
        assertEquals(AgentConfig.CHIEF_OF_STAFF_PRESENTER, presenter.name());
        assertEquals(Optional.of(CollaborationState.FINAL_RESPONSE), presenter.outputKey());
    }

    @Test
    void collaborationLoopContainsDispatcherWithAllFiveParticipants() {
        BaseAgent root = ChiefOfStaffAgent.initAgent();
        LoopAgent loop = assertInstanceOf(LoopAgent.class, root.subAgents().get(1));
        assertEquals(1, loop.subAgents().size());

        CollaborationDispatcherAgent dispatcher =
                assertInstanceOf(CollaborationDispatcherAgent.class, loop.subAgents().get(0));
        assertEquals(AgentConfig.COLLABORATION_DISPATCHER, dispatcher.name());

        Set<String> participantNames =
                dispatcher.subAgents().stream().map(BaseAgent::name).collect(Collectors.toSet());

        Set<String> expectedParticipants =
                Set.of(
                        AgentConfig.SOCIAL_MEDIA_MANAGER,
                        AgentConfig.CONTENT_CREATION_MANAGER,
                        AgentConfig.JOB_SOURCER,
                        AgentConfig.JOB_PREPARER,
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER);

        assertEquals(expectedParticipants, participantNames);
    }

    @Test
    void everyLlmAgentUsesGemini25FlashAndDisallowsImplicitTransfers() {
        BaseAgent root = ChiefOfStaffAgent.initAgent();
        List<LlmAgent> allLlmAgents = collectAllLlmAgents(root);

        assertFalse(allLlmAgents.isEmpty());
        Set<String> discoveredNames =
                allLlmAgents.stream().map(BaseAgent::name).collect(Collectors.toSet());

        assertTrue(discoveredNames.contains(AgentConfig.CHIEF_OF_STAFF_INTAKE));
        assertTrue(discoveredNames.contains(AgentConfig.CHIEF_OF_STAFF_REVIEWER));
        assertTrue(discoveredNames.contains(AgentConfig.CHIEF_OF_STAFF_PRESENTER));
        assertTrue(discoveredNames.contains(AgentConfig.SOCIAL_MEDIA_MANAGER));
        assertTrue(discoveredNames.contains(AgentConfig.CONTENT_CREATION_MANAGER));
        assertTrue(discoveredNames.contains(AgentConfig.JOB_SOURCER));
        assertTrue(discoveredNames.contains(AgentConfig.JOB_PREPARER));
        assertTrue(
                discoveredNames.contains(AgentConfig.WEB_SEARCH_AGENT),
                "web_search_agent wrapped inside AgentTool must be discovered in the graph");

        for (LlmAgent llmAgent : allLlmAgents) {
            String configuredModel = llmAgent.model().flatMap(Model::modelName).orElse(null);
            assertEquals(
                    AgentConfig.MODEL_NAME,
                    configuredModel,
                    "Agent " + llmAgent.name() + " must use " + AgentConfig.MODEL_NAME);
            assertTrue(
                    llmAgent.disallowTransferToParent(),
                    "Agent " + llmAgent.name() + " must set disallowTransferToParent(true)");
            assertTrue(
                    llmAgent.disallowTransferToPeers(),
                    "Agent " + llmAgent.name() + " must set disallowTransferToPeers(true)");
        }
    }

    @Test
    void noLlmAgentCombinesRawGoogleSearchToolWithFunctionOrAgentTools() {
        BaseAgent root = ChiefOfStaffAgent.initAgent();
        List<LlmAgent> allLlmAgents = collectAllLlmAgents(root);

        boolean foundSearchAgent = false;
        for (LlmAgent llmAgent : allLlmAgents) {
            List<BaseTool> tools = llmAgent.canonicalTools().toList().blockingGet();
            boolean hasRawGoogleSearch =
                    tools.stream().anyMatch(tool -> tool instanceof GoogleSearchTool);
            boolean hasFunctionOrAgentTool =
                    tools.stream()
                            .anyMatch(
                                    tool ->
                                            tool instanceof FunctionTool
                                                    || tool instanceof AgentTool);

            assertFalse(
                    hasRawGoogleSearch && hasFunctionOrAgentTool,
                    "Agent "
                            + llmAgent.name()
                            + " must not combine GoogleSearchTool with FunctionTool/AgentTool");

            if (AgentConfig.WEB_SEARCH_AGENT.equals(llmAgent.name())) {
                foundSearchAgent = true;
                assertTrue(hasRawGoogleSearch, "web_search_agent must have GoogleSearchTool");
                assertFalse(
                        hasFunctionOrAgentTool,
                        "web_search_agent must not have FunctionTool or AgentTool");
            }
        }
        assertTrue(foundSearchAgent, "Expected dedicated web_search_agent in tool graph");
    }

    @Test
    void jobPreparerRegistersPersonalExperienceToolsAlongsideSpecialistTools() {
        LlmAgent jobPreparer = JobPreparerAgent.initAgent();
        assertEquals(AgentConfig.JOB_PREPARER, jobPreparer.name());

        List<BaseTool> tools = jobPreparer.canonicalTools().toList().blockingGet();
        Set<String> toolNames = tools.stream().map(BaseTool::name).collect(Collectors.toSet());

        assertTrue(toolNames.contains("getMyExperience"), "Missing getMyExperience tool");
        assertTrue(
                toolNames.contains("getMyResumeHighlights"),
                "Missing getMyResumeHighlights tool");

        for (BaseTool specialistTool : CollaborationTools.specialistTools()) {
            assertTrue(
                    toolNames.contains(specialistTool.name()),
                    "Missing collaboration specialist tool: " + specialistTool.name());
        }
    }

    @Test
    void agentGraphDotSourceGeneratesAndContainsKeyAgents() {
        BaseAgent root = ChiefOfStaffAgent.initAgent();
        Optional<String> dotOptional = AgentGraphGenerator.getAgentGraphDotSource(root, List.of());

        assertTrue(dotOptional.isPresent(), "DOT graph source should be generated");
        String dot = dotOptional.get();
        assertFalse(dot.isBlank(), "DOT graph source should not be blank");

        for (String expectedNode :
                List.of(
                        AgentConfig.CHIEF_OF_STAFF,
                        AgentConfig.CHIEF_OF_STAFF_INTAKE,
                        AgentConfig.COLLABORATION_LOOP,
                        AgentConfig.COLLABORATION_DISPATCHER,
                        AgentConfig.SOCIAL_MEDIA_MANAGER,
                        AgentConfig.CONTENT_CREATION_MANAGER,
                        AgentConfig.JOB_SOURCER,
                        AgentConfig.JOB_PREPARER,
                        AgentConfig.CHIEF_OF_STAFF_REVIEWER,
                        AgentConfig.CHIEF_OF_STAFF_PRESENTER)) {
            assertTrue(
                    dot.contains(expectedNode),
                    "DOT graph should contain node " + expectedNode + "\n" + dot);
        }
    }

    @Test
    void collaborationToolDeclarationsExcludeToolContextAndPreserveSchemaParameterNames() {
        Map<String, BaseTool> toolsByName = new HashMap<>();
        List<BaseTool> allBundles = new ArrayList<>();
        allBundles.addAll(CollaborationTools.intakeTools());
        allBundles.addAll(CollaborationTools.specialistTools());
        allBundles.addAll(CollaborationTools.reviewerTools());
        allBundles.addAll(CollaborationTools.presenterTools());

        for (BaseTool tool : allBundles) {
            toolsByName.put(tool.name(), tool);
        }

        Map<String, Set<String>> expectedParams =
                Map.of(
                        "startCollaboration",
                        Set.of(
                                "taskGoal",
                                "initialAgent",
                                "initialPrompt",
                                "completionCriteria"),
                        "markDirectReply",
                        Set.of("directReplyGuidance"),
                        "readWorkspace",
                        Set.of(),
                        "saveDeliverable",
                        Set.of("deliverableKey", "content"),
                        "promptAgent",
                        Set.of("targetAgent", "prompt", "handoffSummary"),
                        "submitForChiefOfStaffReview",
                        Set.of("completionSummary"),
                        "requestRevision",
                        Set.of("targetAgent", "feedback"),
                        "approveDeliverables",
                        Set.of("reviewNotes"));

        for (Map.Entry<String, Set<String>> entry : expectedParams.entrySet()) {
            String toolName = entry.getKey();
            BaseTool tool = toolsByName.get(toolName);
            assertNotNull(tool, "Expected CollaborationTools to expose " + toolName);

            FunctionDeclaration declaration =
                    tool.declaration()
                            .orElseThrow(
                                    () ->
                                            new AssertionError(
                                                    "Missing declaration for tool " + toolName));

            Map<String, Schema> props =
                    declaration
                            .parameters()
                            .flatMap(Schema::properties)
                            .orElse(Map.of());

            assertFalse(
                    props.containsKey("toolContext"),
                    "Tool " + toolName + " must exclude toolContext from FunctionDeclaration");
            assertEquals(
                    entry.getValue(),
                    props.keySet(),
                    "Unexpected schema parameter names for tool " + toolName);
        }
    }

    private static List<LlmAgent> collectAllLlmAgents(BaseAgent root) {
        List<LlmAgent> result = new ArrayList<>();
        Set<BaseAgent> visited = new HashSet<>();
        collectRecursive(root, visited, result);
        return result;
    }

    private static void collectRecursive(
            BaseAgent agent, Set<BaseAgent> visited, List<LlmAgent> out) {
        if (agent == null || !visited.add(agent)) {
            return;
        }
        if (agent instanceof LlmAgent llmAgent) {
            out.add(llmAgent);
            List<BaseTool> tools = llmAgent.canonicalTools().toList().blockingGet();
            for (BaseTool tool : tools) {
                if (tool instanceof AgentTool agentTool) {
                    collectRecursive(agentTool.getAgent(), visited, out);
                }
            }
        }
        for (BaseAgent child : agent.subAgents()) {
            collectRecursive(child, visited, out);
        }
    }
}
