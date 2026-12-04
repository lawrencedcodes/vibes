package com.faithtech.sms.data.repository;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Workflow;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface WorkflowRepository extends JpaRepository<Workflow, Long> {

    Optional<Workflow> findFirstByTenantAndIsDefaultTrue(Tenant tenant);
}
