package com.faithtech.sms;

import com.faithtech.sms.data.entity.SmsMessageLog;
import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.entity.VisitorWorkflowState;
import com.faithtech.sms.data.enums.MessageDirection;
import com.faithtech.sms.data.enums.WorkflowStatus;
import com.faithtech.sms.data.repository.SmsMessageLogRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import com.faithtech.sms.data.repository.VisitorWorkflowStateRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class TwilioWebhookIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private VisitorRepository visitorRepository;

    @Autowired
    private VisitorWorkflowStateRepository stateRepository;

    @Autowired
    private SmsMessageLogRepository messageLogRepository;

    @Test
    void inboundStopOptsOutVisitorCancelsWorkflowAndLogsMessage() throws Exception {
        // Enroll a visitor via tenant intake
        mockMvc.perform(post("/connect/ebenezer/submit")
                        .param("firstName", "Marcus")
                        .param("lastName", "Aurelius")
                        .param("phoneNumber", "555-444-9999"))
                .andExpect(status().is3xxRedirection());

        Visitor visitor = visitorRepository.search("Aurelius").get(0);
        assertThat(stateRepository.findByVisitor(visitor))
                .singleElement()
                .extracting(VisitorWorkflowState::getStatus)
                .isEqualTo(WorkflowStatus.PENDING);

        // Send normal reply first
        mockMvc.perform(post("/webhooks/twilio/sms")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("From", "+15554449999")
                        .param("To", "+15550001111")
                        .param("Body", "Thanks for having me!")
                        .param("MessageSid", "SM_INBOUND_1"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_XML))
                .andExpect(content().string(containsString("<Response/>")));

        // Send STOP keyword
        mockMvc.perform(post("/webhooks/twilio/sms")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("From", "+15554449999")
                        .param("To", "+15550001111")
                        .param("Body", "stop")
                        .param("MessageSid", "SM_INBOUND_2"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("unsubscribed")));

        Visitor optedOut = visitorRepository.findById(visitor.getId()).orElseThrow();
        assertThat(optedOut.getStatus()).isEqualTo("OPTED_OUT");

        assertThat(stateRepository.findByVisitor(optedOut))
                .singleElement()
                .extracting(VisitorWorkflowState::getStatus)
                .isEqualTo(WorkflowStatus.CANCELLED);

        List<SmsMessageLog> logs = messageLogRepository.findByVisitorOrderByCreatedAtDesc(optedOut);
        assertThat(logs).hasSize(2);
        assertThat(logs).allMatch(l -> l.getDirection() == MessageDirection.INBOUND);

        // Send START keyword to resubscribe
        mockMvc.perform(post("/webhooks/twilio/sms")
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                        .param("From", "+15554449999")
                        .param("To", "+15550001111")
                        .param("Body", "START")
                        .param("MessageSid", "SM_INBOUND_3"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("resubscribed")));

        assertThat(visitorRepository.findById(visitor.getId()).orElseThrow().getStatus())
                .isEqualTo("ACTIVE");
    }
}
