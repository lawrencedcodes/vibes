package com.faithtech.sms.data.repository;

import com.faithtech.sms.data.entity.SmsMessageLog;
import com.faithtech.sms.data.entity.Visitor;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SmsMessageLogRepository extends JpaRepository<SmsMessageLog, Long> {

    List<SmsMessageLog> findByVisitorOrderByCreatedAtDesc(Visitor visitor);

    List<SmsMessageLog> findAllByOrderByCreatedAtDesc();
}
