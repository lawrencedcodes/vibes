package com.faithtech.sms.data.repository;

import com.faithtech.sms.data.entity.Workflow;
import com.faithtech.sms.data.entity.WorkflowStep;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface WorkflowStepRepository extends JpaRepository<WorkflowStep, Long> {

    List<WorkflowStep> findByWorkflowOrderByStepOrderAsc(Workflow workflow);

    Optional<WorkflowStep> findByWorkflowAndStepOrder(Workflow workflow, int stepOrder);
}
