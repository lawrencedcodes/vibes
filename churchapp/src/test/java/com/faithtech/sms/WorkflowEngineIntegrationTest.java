package com.faithtech.sms;

import com.faithtech.sms.data.entity.SmsMessageLog;
import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.entity.VisitorWorkflowState;
import com.faithtech.sms.data.enums.MessageDirection;
import com.faithtech.sms.data.enums.WorkflowStatus;
import com.faithtech.sms.data.repository.SmsMessageLogRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import com.faithtech.sms.data.repository.VisitorWorkflowStateRepository;
import com.faithtech.sms.service.WorkflowEngineService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class WorkflowEngineIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private VisitorRepository visitorRepository;

    @Autowired
    private VisitorWorkflowStateRepository stateRepository;

    @Autowired
    private SmsMessageLogRepository messageLogRepository;

    @Autowired
    private WorkflowEngineService workflowEngineService;

    @Test
    void tenantIntakeEnrollsVisitorAndProcessesAllThreeWorkflowSteps() throws Exception {
        mockMvc.perform(post("/connect/ebenezer/submit")
                        .param("firstName", "Katherine")
                        .param("lastName", "Johnson")
                        .param("phoneNumber", "555-777-8888"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/connect/ebenezer/welcome"));

        mockMvc.perform(get("/connect/ebenezer/welcome"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("Ebenezer Baptist")));

        Visitor visitor = visitorRepository.search("Johnson").get(0);
        assertThat(visitor.getTenant()).isNotNull();
        assertThat(visitor.getTenant().getSlug()).isEqualTo("ebenezer");
        assertThat(visitor.getPhoneNumber()).isEqualTo("+15557778888");

        List<VisitorWorkflowState> states = stateRepository.findByVisitor(visitor);
        assertThat(states).hasSize(1);
        VisitorWorkflowState state = states.get(0);
        assertThat(state.getStatus()).isEqualTo(WorkflowStatus.PENDING);
        assertThat(state.getCurrentStepOrder()).isEqualTo(1);

        // Step 1 (delay 0h) fires immediately
        LocalDateTime t1 = LocalDateTime.now().plusMinutes(1);
        int processed1 = workflowEngineService.processDueWorkflows(t1);
        assertThat(processed1).isEqualTo(1);

        Visitor updatedVisitor = visitorRepository.findById(visitor.getId()).orElseThrow();
        assertThat(updatedVisitor.getStatus()).isEqualTo("CONTACTED");

        VisitorWorkflowState afterStep1 = stateRepository.findById(state.getId()).orElseThrow();
        assertThat(afterStep1.getStatus()).isEqualTo(WorkflowStatus.IN_PROGRESS);
        assertThat(afterStep1.getCurrentStepOrder()).isEqualTo(2);

        List<SmsMessageLog> logsAfterStep1 = messageLogRepository.findByVisitorOrderByCreatedAtDesc(updatedVisitor);
        assertThat(logsAfterStep1).hasSize(1);
        assertThat(logsAfterStep1.get(0).getDirection()).isEqualTo(MessageDirection.OUTBOUND);
        assertThat(logsAfterStep1.get(0).getStatus()).isEqualTo("MOCK_SENT");
        assertThat(logsAfterStep1.get(0).getBody()).contains("Hi Katherine!").contains("Ebenezer Baptist");

        // Step 2 (delay 48h)
        LocalDateTime t2 = t1.plusHours(49);
        assertThat(workflowEngineService.processDueWorkflows(t2)).isEqualTo(1);
        assertThat(stateRepository.findById(state.getId()).orElseThrow().getCurrentStepOrder()).isEqualTo(3);

        // Step 3 (delay 120h) -> COMPLETED
        LocalDateTime t3 = t2.plusHours(121);
        assertThat(workflowEngineService.processDueWorkflows(t3)).isEqualTo(1);

        VisitorWorkflowState completed = stateRepository.findById(state.getId()).orElseThrow();
        assertThat(completed.getStatus()).isEqualTo(WorkflowStatus.COMPLETED);
        assertThat(completed.getNextExecutionAt()).isNull();
        assertThat(messageLogRepository.findByVisitorOrderByCreatedAtDesc(updatedVisitor)).hasSize(3);
    }
}
