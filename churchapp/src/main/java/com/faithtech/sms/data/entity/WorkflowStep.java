package com.faithtech.sms.data.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Table(name = "workflow_steps")
@Getter
@Setter
public class WorkflowStep {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false)
    @JoinColumn(name = "workflow_id")
    private Workflow workflow;

    private int stepOrder;

    private int delayHours;

    @Column(length = 1000, nullable = false)
    private String messageTemplate;
}
