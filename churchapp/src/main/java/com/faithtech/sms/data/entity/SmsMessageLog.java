package com.faithtech.sms.data.entity;

import com.faithtech.sms.data.enums.MessageDirection;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Entity
@Table(name = "sms_message_logs")
@Getter
@Setter
public class SmsMessageLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne
    @JoinColumn(name = "tenant_id")
    private Tenant tenant;

    @ManyToOne
    @JoinColumn(name = "visitor_id")
    private Visitor visitor;

    @Enumerated(EnumType.STRING)
    private MessageDirection direction;

    private String fromNumber;

    private String toNumber;

    @Column(length = 1600)
    private String body;

    private String twilioSid;

    private String status;

    private LocalDateTime createdAt;
}
