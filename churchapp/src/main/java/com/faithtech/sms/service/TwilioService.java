package com.faithtech.sms.service;

import com.twilio.Twilio;
import com.twilio.rest.api.v2010.account.Message;
import com.twilio.type.PhoneNumber;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class TwilioService {

    private static final Logger log = LoggerFactory.getLogger(TwilioService.class);

    @Value("${twilio.account.sid:AC_PLACEHOLDER}")
    private String accountSid;

    @Value("${twilio.auth.token:AUTH_TOKEN_PLACEHOLDER}")
    private String authToken;

    @Value("${twilio.phone.number:+15555555555}")
    private String defaultFromNumber;

    private boolean configured;

    public record SmsSendResult(String sid, String status, String errorMessage) {
        public boolean isSuccess() {
            return "SENT".equals(status) || "MOCK_SENT".equals(status);
        }
    }

    @PostConstruct
    public void init() {
        configured = isValidCredential(accountSid, "AC_PLACEHOLDER")
                && isValidCredential(authToken, "AUTH_TOKEN_PLACEHOLDER");
        if (configured) {
            Twilio.init(accountSid, authToken);
            log.info("Twilio SMS client initialized.");
        } else {
            log.info("Twilio keys are missing or placeholders; running in dry-run/mock SMS mode.");
        }
    }

    public boolean isConfigured() {
        return configured;
    }

    public String getDefaultFromNumber() {
        return defaultFromNumber;
    }

    public SmsSendResult sendSms(String fromNumber, String toNumber, String body) {
        String effectiveFrom = (fromNumber != null && !fromNumber.isBlank())
                ? PhoneNumberUtils.normalize(fromNumber)
                : PhoneNumberUtils.normalize(defaultFromNumber);
        String effectiveTo = PhoneNumberUtils.normalize(toNumber);

        if (effectiveTo == null || effectiveTo.isBlank()) {
            return new SmsSendResult(null, "FAILED", "Recipient phone number is blank");
        }

        if (!configured) {
            String mockSid = "MOCK-" + UUID.randomUUID().toString().substring(0, 8);
            log.info("[MOCK SMS] sid={} from={} to={} body={}", mockSid, effectiveFrom, effectiveTo, body);
            return new SmsSendResult(mockSid, "MOCK_SENT", null);
        }

        try {
            Message message = Message.creator(
                    new PhoneNumber(effectiveTo),
                    new PhoneNumber(effectiveFrom),
                    body).create();
            log.info("[TWILIO SMS] sid={} to={} status={}", message.getSid(), effectiveTo, message.getStatus());
            return new SmsSendResult(message.getSid(), "SENT", null);
        } catch (Exception ex) {
            log.error("Failed to send Twilio SMS to {}: {}", effectiveTo, ex.getMessage(), ex);
            return new SmsSendResult(null, "FAILED", ex.getMessage());
        }
    }

    private boolean isValidCredential(String value, String placeholder) {
        return value != null && !value.isBlank() && !placeholder.equals(value);
    }
}
