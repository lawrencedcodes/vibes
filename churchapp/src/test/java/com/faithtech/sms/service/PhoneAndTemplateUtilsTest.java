package com.faithtech.sms.service;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Visitor;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PhoneAndTemplateUtilsTest {

    @Test
    void normalizeConvertsCommonFormatsToE164() {
        assertThat(PhoneNumberUtils.normalize("555-123-4567")).isEqualTo("+15551234567");
        assertThat(PhoneNumberUtils.normalize("(555) 123-4567")).isEqualTo("+15551234567");
        assertThat(PhoneNumberUtils.normalize("15551234567")).isEqualTo("+15551234567");
        assertThat(PhoneNumberUtils.normalize("+15551234567")).isEqualTo("+15551234567");
        assertThat(PhoneNumberUtils.normalize("  ")).isEmpty();
        assertThat(PhoneNumberUtils.normalize(null)).isNull();
    }

    @Test
    void renderTemplateSubstitutesVisitorAndChurchPlaceholders() {
        Tenant tenant = new Tenant();
        tenant.setName("Ebenezer Baptist");

        Visitor visitor = new Visitor();
        visitor.setFirstName("Grace");
        visitor.setLastName("Hopper");
        visitor.setTenant(tenant);

        String rendered = WorkflowEngineService.renderTemplate(
                "Hi {{firstName}} {{lastName}}, welcome to {{churchName}}!", visitor);

        assertThat(rendered).isEqualTo("Hi Grace Hopper, welcome to Ebenezer Baptist!");
    }
}
