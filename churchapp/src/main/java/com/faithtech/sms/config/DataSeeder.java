package com.faithtech.sms.config;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.User;
import com.faithtech.sms.data.entity.Workflow;
import com.faithtech.sms.data.entity.WorkflowStep;
import com.faithtech.sms.data.repository.TenantRepository;
import com.faithtech.sms.data.repository.UserRepository;
import com.faithtech.sms.data.repository.WorkflowRepository;
import com.faithtech.sms.data.repository.WorkflowStepRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
public class DataSeeder {

    @Bean
    public CommandLineRunner loadData(TenantRepository tenantRepository,
            WorkflowRepository workflowRepository,
            WorkflowStepRepository workflowStepRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder) {
        return args -> {
            Tenant tenant = tenantRepository.findBySlug("ebenezer");
            if (tenant == null) {
                tenant = new Tenant();
                tenant.setName("Ebenezer Baptist");
                tenant.setSlug("ebenezer");
                tenant.setTwilioPhoneNumber("+15550001111");
                tenant.setTimezone("America/New_York");
                tenant.setActive(true);
                tenant = tenantRepository.save(tenant);
            }

            Workflow defaultWorkflow = workflowRepository.findFirstByTenantAndIsDefaultTrue(tenant)
                    .orElse(null);
            if (defaultWorkflow == null) {
                defaultWorkflow = new Workflow();
                defaultWorkflow.setTenant(tenant);
                defaultWorkflow.setName("Default Workflow");
                defaultWorkflow.setDefault(true);
                defaultWorkflow = workflowRepository.save(defaultWorkflow);
            }

            if (workflowStepRepository.findByWorkflowOrderByStepOrderAsc(defaultWorkflow).isEmpty()) {
                WorkflowStep step1 = new WorkflowStep();
                step1.setWorkflow(defaultWorkflow);
                step1.setStepOrder(1);
                step1.setDelayHours(0);
                step1.setMessageTemplate(
                        "Hi {{firstName}}! Thanks for visiting {{churchName}} today. We're so glad you joined us! Reply STOP to opt out.");
                workflowStepRepository.save(step1);

                WorkflowStep step2 = new WorkflowStep();
                step2.setWorkflow(defaultWorkflow);
                step2.setStepOrder(2);
                step2.setDelayHours(48);
                step2.setMessageTemplate(
                        "Hey {{firstName}}, checking in from {{churchName}}! Have any prayer requests or questions we can help with?");
                workflowStepRepository.save(step2);

                WorkflowStep step3 = new WorkflowStep();
                step3.setWorkflow(defaultWorkflow);
                step3.setStepOrder(3);
                step3.setDelayHours(120);
                step3.setMessageTemplate(
                        "Hi {{firstName}}, we'd love to see you again this Sunday at {{churchName}} at 10:00 AM!");
                workflowStepRepository.save(step3);
            }

            if (userRepository.findByUsername("admin").isEmpty()) {
                User admin = new User();
                admin.setUsername("admin");
                admin.setPassword(passwordEncoder.encode("admin"));
                admin.setRole("ROLE_ADMIN");
                userRepository.save(admin);
            }

            if (userRepository.findByUsername("member").isEmpty()) {
                User member = new User();
                member.setUsername("member");
                member.setPassword(passwordEncoder.encode("password"));
                member.setRole("ROLE_USER");
                userRepository.save(member);
            }

            System.out.println("SYSTEM READY: Go to http://localhost:8080/connect/ebenezer");
            System.out.println("LOGINS: admin/admin or member/password");
        };
    }
}
