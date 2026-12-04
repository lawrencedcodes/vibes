package com.faithtech.sms;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AdminRoutesEndToEndTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Test
    void adminCanLoginAndLoadVaadinAdminViews() {
        HttpHeaders loginHeaders = new HttpHeaders();
        loginHeaders.setContentType(MediaType.APPLICATION_FORM_URLENCODED);
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("username", "admin");
        form.add("password", "admin");

        ResponseEntity<String> loginResponse = restTemplate.postForEntity(
                "/login", new HttpEntity<>(form, loginHeaders), String.class);

        assertThat(loginResponse.getStatusCode()).isEqualTo(HttpStatus.FOUND);
        assertThat(loginResponse.getHeaders().getLocation()).hasPath("/users");

        String sessionCookie = loginResponse.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
        assertThat(sessionCookie).isNotBlank();

        HttpHeaders authHeaders = new HttpHeaders();
        authHeaders.add(HttpHeaders.COOKIE, sessionCookie);

        ResponseEntity<String> usersPage = restTemplate.exchange(
                "/users", HttpMethod.GET, new HttpEntity<>(authHeaders), String.class);
        assertThat(usersPage.getStatusCode()).isEqualTo(HttpStatus.OK);

        ResponseEntity<String> visitorsPage = restTemplate.exchange(
                "/visitors", HttpMethod.GET, new HttpEntity<>(authHeaders), String.class);
        assertThat(visitorsPage.getStatusCode()).isEqualTo(HttpStatus.OK);
    }
}
