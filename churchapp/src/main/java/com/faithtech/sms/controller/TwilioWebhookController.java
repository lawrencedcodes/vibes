package com.faithtech.sms.controller;

import com.faithtech.sms.data.entity.SmsMessageLog;
import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.enums.MessageDirection;
import com.faithtech.sms.data.repository.SmsMessageLogRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import com.faithtech.sms.service.PhoneNumberUtils;
import com.faithtech.sms.service.WorkflowEngineService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@RestController
@RequestMapping("/webhooks/twilio")
public class TwilioWebhookController {

    private static final Set<String> STOP_KEYWORDS = Set.of(
            "STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT");
    private static final Set<String> START_KEYWORDS = Set.of("START", "UNSTOP", "YES");

    private final VisitorRepository visitorRepository;
    private final SmsMessageLogRepository messageLogRepository;
    private final WorkflowEngineService workflowEngineService;

    public TwilioWebhookController(VisitorRepository visitorRepository,
            SmsMessageLogRepository messageLogRepository,
            WorkflowEngineService workflowEngineService) {
        this.visitorRepository = visitorRepository;
        this.messageLogRepository = messageLogRepository;
        this.workflowEngineService = workflowEngineService;
    }

    @PostMapping(value = "/sms", produces = MediaType.APPLICATION_XML_VALUE)
    public ResponseEntity<String> receiveInboundSms(
            @RequestParam("From") String from,
            @RequestParam(value = "To", required = false) String to,
            @RequestParam("Body") String body,
            @RequestParam(value = "MessageSid", required = false) String messageSid) {

        String normalizedFrom = PhoneNumberUtils.normalize(from);
        String normalizedTo = PhoneNumberUtils.normalize(to);
        String trimmedBody = body != null ? body.trim() : "";
        String upperKeyword = trimmedBody.toUpperCase(Locale.ROOT);

        List<Visitor> matchingVisitors = visitorRepository.findByPhoneNumber(normalizedFrom);
        if (matchingVisitors.isEmpty() && !normalizedFrom.equals(from)) {
            matchingVisitors = visitorRepository.findByPhoneNumber(from);
        }

        Visitor primaryVisitor = matchingVisitors.isEmpty() ? null : matchingVisitors.get(0);

        SmsMessageLog inboundLog = new SmsMessageLog();
        inboundLog.setTenant(primaryVisitor != null ? primaryVisitor.getTenant() : null);
        inboundLog.setVisitor(primaryVisitor);
        inboundLog.setDirection(MessageDirection.INBOUND);
        inboundLog.setFromNumber(normalizedFrom);
        inboundLog.setToNumber(normalizedTo);
        inboundLog.setBody(trimmedBody);
        inboundLog.setTwilioSid(messageSid);
        inboundLog.setStatus("RECEIVED");
        inboundLog.setCreatedAt(LocalDateTime.now());
        messageLogRepository.save(inboundLog);

        if (STOP_KEYWORDS.contains(upperKeyword)) {
            for (Visitor visitor : matchingVisitors) {
                workflowEngineService.handleOptOut(visitor);
            }
            return ResponseEntity.ok()
                    .contentType(MediaType.APPLICATION_XML)
                    .body("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Message>You have been unsubscribed and will receive no further messages. Reply START to resubscribe.</Message></Response>");
        }

        if (START_KEYWORDS.contains(upperKeyword)) {
            for (Visitor visitor : matchingVisitors) {
                workflowEngineService.handleOptIn(visitor);
            }
            return ResponseEntity.ok()
                    .contentType(MediaType.APPLICATION_XML)
                    .body("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Message>You have been resubscribed to church updates. Reply STOP at any time to opt out.</Message></Response>");
        }

        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_XML)
                .body("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response/>");
    }
}
