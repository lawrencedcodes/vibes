package com.faithtech.sms;

import com.faithtech.sms.data.repository.TenantRepository;
import com.faithtech.sms.data.repository.UserRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestBuilders.formLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrlPattern;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class WebAndSecurityIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private TenantRepository tenantRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private VisitorRepository visitorRepository;

    @Test
    void startupSeedingPopulatesTenantAndUsers() {
        assertThat(tenantRepository.findBySlug("ebenezer")).isNotNull();
        assertThat(userRepository.findByUsername("admin")).isPresent();
        assertThat(userRepository.findByUsername("member")).isPresent();
    }

    @Test
    void publicRoutesAreAccessibleWithoutAuthentication() throws Exception {
        mockMvc.perform(get("/")).andExpect(status().isOk());
        mockMvc.perform(get("/login")).andExpect(status().isOk());
        mockMvc.perform(get("/connect/ebenezer"))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .string(org.hamcrest.Matchers.containsString("Ebenezer Baptist")));
        mockMvc.perform(get("/connect/unknown-church"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/connect/welcome")).andExpect(status().isOk());
        mockMvc.perform(get("/connect/success"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/connect/welcome"));
    }

    @Test
    void submitIntakePersistsVisitorAndRedirectsToWelcome() throws Exception {
        long before = visitorRepository.count();

        mockMvc.perform(post("/connect/submit")
                        .param("firstName", "Ada")
                        .param("lastName", "Lovelace")
                        .param("phoneNumber", "555-222-3333"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/connect/welcome"));

        assertThat(visitorRepository.count()).isEqualTo(before + 1);
        assertThat(visitorRepository.search("Lovelace"))
                .singleElement()
                .satisfies(v -> {
                    assertThat(v.getFirstName()).isEqualTo("Ada");
                    assertThat(v.getPhoneNumber()).isEqualTo("+15552223333");
                    assertThat(v.getStatus()).isEqualTo("ACTIVE");
                });
    }

    @Test
    void adminRoutesRedirectUnauthenticatedUsersToLogin() throws Exception {
        mockMvc.perform(get("/visitors"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrlPattern("**/login"));

        mockMvc.perform(get("/users"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrlPattern("**/login"));
    }

    @Test
    @WithMockUser(username = "member", roles = "USER")
    void memberRoleIsForbiddenFromAdminRoutes() throws Exception {
        mockMvc.perform(get("/visitors")).andExpect(status().isForbidden());
        mockMvc.perform(get("/users")).andExpect(status().isForbidden());
    }

    @Test
    void formLoginRedirectsByRoleAndRejectsInvalidCredentials() throws Exception {
        mockMvc.perform(formLogin("/login").user("admin").password("admin"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/users"));

        mockMvc.perform(formLogin("/login").user("member").password("password"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/connect/welcome"));

        mockMvc.perform(formLogin("/login").user("admin").password("wrong"))
                .andExpect(status().is3xxRedirection())
                .andExpect(redirectedUrl("/login?error"));
    }
}
