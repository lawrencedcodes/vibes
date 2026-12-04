package com.faithtech.sms.service;

import com.faithtech.sms.data.entity.SmsMessageLog;
import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.entity.VisitorWorkflowState;
import com.faithtech.sms.data.entity.Workflow;
import com.faithtech.sms.data.entity.WorkflowStep;
import com.faithtech.sms.data.enums.MessageDirection;
import com.faithtech.sms.data.enums.WorkflowStatus;
import com.faithtech.sms.data.repository.SmsMessageLogRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import com.faithtech.sms.data.repository.VisitorWorkflowStateRepository;
import com.faithtech.sms.data.repository.WorkflowRepository;
import com.faithtech.sms.data.repository.WorkflowStepRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Service
@EnableScheduling
public class WorkflowEngineService {

    private static final Logger log = LoggerFactory.getLogger(WorkflowEngineService.class);
    private static final List<WorkflowStatus> ACTIVE_STATUSES = List.of(
            WorkflowStatus.PENDING, WorkflowStatus.IN_PROGRESS);

    private final WorkflowRepository workflowRepository;
    private final WorkflowStepRepository workflowStepRepository;
    private final VisitorWorkflowStateRepository stateRepository;
    private final VisitorRepository visitorRepository;
    private final SmsMessageLogRepository messageLogRepository;
    private final TwilioService twilioService;

    public WorkflowEngineService(WorkflowRepository workflowRepository,
            WorkflowStepRepository workflowStepRepository,
            VisitorWorkflowStateRepository stateRepository,
            VisitorRepository visitorRepository,
            SmsMessageLogRepository messageLogRepository,
            TwilioService twilioService) {
        this.workflowRepository = workflowRepository;
        this.workflowStepRepository = workflowStepRepository;
        this.stateRepository = stateRepository;
        this.visitorRepository = visitorRepository;
        this.messageLogRepository = messageLogRepository;
        this.twilioService = twilioService;
    }

    @Transactional
    public Optional<VisitorWorkflowState> enrollVisitor(Visitor visitor) {
        if (visitor == null || visitor.getTenant() == null) {
            return Optional.empty();
        }
        if ("OPTED_OUT".equalsIgnoreCase(visitor.getStatus())) {
            return Optional.empty();
        }

        Optional<Workflow> defaultWorkflowOpt = workflowRepository
                .findFirstByTenantAndIsDefaultTrue(visitor.getTenant());
        if (defaultWorkflowOpt.isEmpty()) {
            return Optional.empty();
        }

        Workflow workflow = defaultWorkflowOpt.get();
        List<WorkflowStep> steps = workflowStepRepository.findByWorkflowOrderByStepOrderAsc(workflow);
        if (steps.isEmpty()) {
            return Optional.empty();
        }

        WorkflowStep firstStep = steps.get(0);
        LocalDateTime now = LocalDateTime.now();

        VisitorWorkflowState state = new VisitorWorkflowState();
        state.setVisitor(visitor);
        state.setWorkflow(workflow);
        state.setCurrentStepOrder(firstStep.getStepOrder());
        state.setStartedAt(now);
        state.setNextExecutionAt(now.plusHours(firstStep.getDelayHours()));
        state.setStatus(WorkflowStatus.PENDING);

        return Optional.of(stateRepository.save(state));
    }

    @Scheduled(fixedRate = 60000)
    @Transactional
    public void checkWorkflows() {
        int processed = processDueWorkflows(LocalDateTime.now());
        if (processed > 0) {
            log.info("Processed {} due workflow step(s).", processed);
        }
    }

    @Transactional
    public int processDueWorkflows(LocalDateTime now) {
        List<VisitorWorkflowState> dueStates = stateRepository
                .findByStatusInAndNextExecutionAtLessThanEqual(ACTIVE_STATUSES, now);

        int processedCount = 0;
        for (VisitorWorkflowState state : dueStates) {
            Visitor visitor = state.getVisitor();
            if (visitor == null || "OPTED_OUT".equalsIgnoreCase(visitor.getStatus())) {
                state.setStatus(WorkflowStatus.CANCELLED);
                state.setNextExecutionAt(null);
                stateRepository.save(state);
                continue;
            }

            Optional<WorkflowStep> stepOpt = workflowStepRepository
                    .findByWorkflowAndStepOrder(state.getWorkflow(), state.getCurrentStepOrder());
            if (stepOpt.isEmpty()) {
                state.setStatus(WorkflowStatus.COMPLETED);
                state.setNextExecutionAt(null);
                stateRepository.save(state);
                continue;
            }

            WorkflowStep step = stepOpt.get();
            Tenant tenant = visitor.getTenant();
            String fromNumber = tenant != null && tenant.getTwilioPhoneNumber() != null
                    ? tenant.getTwilioPhoneNumber()
                    : twilioService.getDefaultFromNumber();
            String body = renderTemplate(step.getMessageTemplate(), visitor);

            TwilioService.SmsSendResult result = twilioService.sendSms(fromNumber, visitor.getPhoneNumber(), body);

            SmsMessageLog logEntry = new SmsMessageLog();
            logEntry.setTenant(tenant);
            logEntry.setVisitor(visitor);
            logEntry.setDirection(MessageDirection.OUTBOUND);
            logEntry.setFromNumber(fromNumber);
            logEntry.setToNumber(visitor.getPhoneNumber());
            logEntry.setBody(body);
            logEntry.setTwilioSid(result.sid());
            logEntry.setStatus(result.status());
            logEntry.setCreatedAt(now);
            messageLogRepository.save(logEntry);

            if (result.isSuccess()) {
                if ("ACTIVE".equalsIgnoreCase(visitor.getStatus())) {
                    visitor.setStatus("CONTACTED");
                    visitorRepository.save(visitor);
                }

                Optional<WorkflowStep> nextStepOpt = workflowStepRepository
                        .findByWorkflowAndStepOrder(state.getWorkflow(), state.getCurrentStepOrder() + 1);
                if (nextStepOpt.isPresent()) {
                    WorkflowStep nextStep = nextStepOpt.get();
                    state.setCurrentStepOrder(nextStep.getStepOrder());
                    state.setStatus(WorkflowStatus.IN_PROGRESS);
                    state.setNextExecutionAt(now.plusHours(nextStep.getDelayHours()));
                } else {
                    state.setStatus(WorkflowStatus.COMPLETED);
                    state.setNextExecutionAt(null);
                }
                stateRepository.save(state);
                processedCount++;
            }
        }
        return processedCount;
    }

    @Transactional
    public void handleOptOut(Visitor visitor) {
        if (visitor == null) {
            return;
        }
        visitor.setStatus("OPTED_OUT");
        visitorRepository.save(visitor);

        List<VisitorWorkflowState> activeStates = stateRepository
                .findByVisitorAndStatusIn(visitor, ACTIVE_STATUSES);
        for (VisitorWorkflowState state : activeStates) {
            state.setStatus(WorkflowStatus.CANCELLED);
            state.setNextExecutionAt(null);
            stateRepository.save(state);
        }
    }

    @Transactional
    public void handleOptIn(Visitor visitor) {
        if (visitor == null) {
            return;
        }
        visitor.setStatus("ACTIVE");
        visitorRepository.save(visitor);
    }

    public static String renderTemplate(String template, Visitor visitor) {
        if (template == null) {
            return "";
        }
        String firstName = visitor != null && visitor.getFirstName() != null ? visitor.getFirstName() : "Friend";
        String lastName = visitor != null && visitor.getLastName() != null ? visitor.getLastName() : "";
        String churchName = visitor != null && visitor.getTenant() != null && visitor.getTenant().getName() != null
                ? visitor.getTenant().getName()
                : "FaithTech Church";

        return template
                .replace("{{firstName}}", firstName)
                .replace("{{lastName}}", lastName)
                .replace("{{churchName}}", churchName);
    }
}
