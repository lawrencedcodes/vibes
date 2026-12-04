package com.faithtech.sms.data.repository;

import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.entity.VisitorWorkflowState;
import com.faithtech.sms.data.enums.WorkflowStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

@Repository
public interface VisitorWorkflowStateRepository extends JpaRepository<VisitorWorkflowState, Long> {

    List<VisitorWorkflowState> findByStatusInAndNextExecutionAtLessThanEqual(
            Collection<WorkflowStatus> statuses, LocalDateTime now);

    List<VisitorWorkflowState> findByVisitorAndStatusIn(
            Visitor visitor, Collection<WorkflowStatus> statuses);

    List<VisitorWorkflowState> findByVisitor(Visitor visitor);
}
