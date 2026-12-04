package com.faithtech.sms.data.repository;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Visitor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
class VisitorRepositoryTest {

    @Autowired
    private VisitorRepository visitorRepository;

    @Autowired
    private TenantRepository tenantRepository;

    private Tenant ebenezer;

    @BeforeEach
    void setUp() {
        ebenezer = new Tenant();
        ebenezer.setName("Ebenezer Baptist");
        ebenezer.setSlug("ebenezer");
        ebenezer = tenantRepository.save(ebenezer);

        Visitor v1 = new Visitor();
        v1.setFirstName("Grace");
        v1.setLastName("Hopper");
        v1.setPhoneNumber("555-111-2222");
        v1.setEmail("grace@example.com");
        v1.setTenant(ebenezer);
        visitorRepository.save(v1);

        Visitor v2 = new Visitor();
        v2.setFirstName("Alan");
        v2.setLastName("Turing");
        v2.setPhoneNumber("555-333-4444");
        v2.setStatus("CONTACTED");
        visitorRepository.save(v2);
    }

    @Test
    void searchReturnsAllWhenBlankOrNull() {
        assertThat(visitorRepository.search(null)).hasSize(2);
        assertThat(visitorRepository.search("   ")).hasSize(2);
    }

    @Test
    void searchMatchesFirstOrLastNameCaseInsensitively() {
        List<Visitor> byFirst = visitorRepository.search("grac");
        assertThat(byFirst).hasSize(1);
        assertThat(byFirst.get(0).getLastName()).isEqualTo("Hopper");
        assertThat(byFirst.get(0).getTenant().getSlug()).isEqualTo("ebenezer");

        List<Visitor> byLast = visitorRepository.search("TURING");
        assertThat(byLast).hasSize(1);
        assertThat(byLast.get(0).getFirstName()).isEqualTo("Alan");
        assertThat(byLast.get(0).getStatus()).isEqualTo("CONTACTED");
    }

    @Test
    void searchReturnsEmptyWhenNoMatch() {
        assertThat(visitorRepository.search("Nonexistent")).isEmpty();
    }
}
