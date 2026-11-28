package com.example.agent.tools;

import com.example.agent.config.AgentConfig;
import com.google.adk.agents.LlmAgent;
import com.google.adk.tools.AgentTool;
import com.google.adk.tools.GoogleSearchTool;

/**
 * Factory for wrapping ADK's built-in {@link GoogleSearchTool} inside an {@link AgentTool}.
 *
 * <p>Gemini 2.5 Flash rejects mixing the built-in {@code googleSearch} tool with custom
 * {@code FunctionTool} declarations on the same agent. Isolating {@link GoogleSearchTool} in a
 * dedicated search-only {@link LlmAgent} exposed via {@link AgentTool} avoids tool conflicts while
 * keeping model resolution lazy (so tests and graph construction work without an API key).
 */
public final class WebSearchToolFactory {

    private WebSearchToolFactory() {
    }

    public static AgentTool createSearchTool() {
        LlmAgent searchAgent = LlmAgent.builder()
                .name(AgentConfig.WEB_SEARCH_AGENT)
                .description("Searches the live web via Google Search and returns grounded facts, dates, and source URLs.")
                .model(AgentConfig.MODEL_NAME)
                .disallowTransferToParent(true)
                .disallowTransferToPeers(true)
                .instruction(
                        """
                                You are a focused web research assistant.
                                Use Google Search to find current, accurate information for the query you receive.
                                Return concise, well-structured findings including relevant dates, names, and source URLs.
                                Never fabricate facts, links, or job postings—only report what search results confirm.
                                """)
                .tools(GoogleSearchTool.INSTANCE)
                .build();

        return AgentTool.create(searchAgent);
    }
}
