package com.faithtech.sms.ui.views;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Visitor;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class VisitorCsvExportTest {

    @Test
    void buildCsvFormatsHeaderRowsAndEscapesSpecialCharacters() {
        Tenant tenant = new Tenant();
        tenant.setName("Ebenezer, \"Historic\" Baptist");

        Visitor v1 = new Visitor();
        v1.setId(1L);
        v1.setFirstName("Grace");
        v1.setLastName("Hopper");
        v1.setPhoneNumber("555-123-4567");
        v1.setEmail("grace@example.com");
        v1.setStatus("ACTIVE");
        v1.setTenant(tenant);

        Visitor v2 = new Visitor();
        v2.setId(2L);
        v2.setFirstName("Alan");
        v2.setLastName("Turing");
        v2.setPhoneNumber("555-987-6543");
        v2.setStatus("CONTACTED");

        String csv = VisitorView.buildCsv(List.of(v1, v2));

        assertThat(csv).isEqualTo(
                "ID,First Name,Last Name,Phone Number,Email,Status,Tenant\n"
                        + "1,Grace,Hopper,555-123-4567,grace@example.com,ACTIVE,\"Ebenezer, \"\"Historic\"\" Baptist\"\n"
                        + "2,Alan,Turing,555-987-6543,,CONTACTED,\n"
        );
    }
}
