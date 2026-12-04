package com.faithtech.sms.config;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.User;
import com.faithtech.sms.data.entity.Workflow;
import com.faithtech.sms.data.repository.TenantRepository;
import com.faithtech.sms.data.repository.UserRepository;
import com.faithtech.sms.data.repository.WorkflowRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
public class DataSeeder {

    @Bean
    public CommandLineRunner loadData(TenantRepository tenantRepository,
            WorkflowRepository workflowRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder) {
        return args -> {
            if (tenantRepository.findBySlug("ebenezer") == null) {
                Tenant tenant = new Tenant();
                tenant.setName("Ebenezer Baptist");
                tenant.setSlug("ebenezer");
                tenantRepository.save(tenant);

                Workflow workflow = new Workflow();
                workflow.setTenant(tenant);
                workflow.setName("Default Workflow");
                workflow.setDefault(true);
                workflowRepository.save(workflow);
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
