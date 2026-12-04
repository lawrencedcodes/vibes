package com.faithtech.sms.controller;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.repository.TenantRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import com.faithtech.sms.service.PhoneNumberUtils;
import com.faithtech.sms.service.WorkflowEngineService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.server.ResponseStatusException;

@Controller
public class IntakeController {

    private final VisitorRepository visitorRepository;
    private final TenantRepository tenantRepository;
    private final WorkflowEngineService workflowEngineService;

    public IntakeController(VisitorRepository visitorRepository,
            TenantRepository tenantRepository,
            WorkflowEngineService workflowEngineService) {
        this.visitorRepository = visitorRepository;
        this.tenantRepository = tenantRepository;
        this.workflowEngineService = workflowEngineService;
    }

    @GetMapping("/connect/{slug}")
    public String intakeForm(@PathVariable("slug") String slug, Model model) {
        Tenant tenant = resolveActiveTenant(slug);
        model.addAttribute("tenant", tenant);
        return "visitor-intake";
    }

    @PostMapping("/connect/{slug}/submit")
    public String submitTenantForm(@PathVariable("slug") String slug,
            @RequestParam("firstName") String firstName,
            @RequestParam("lastName") String lastName,
            @RequestParam("phoneNumber") String phoneNumber) {
        Tenant tenant = resolveActiveTenant(slug);
        saveAndEnrollVisitor(firstName, lastName, phoneNumber, tenant);
        return "redirect:/connect/" + tenant.getSlug() + "/welcome";
    }

    @PostMapping("/connect/submit")
    public String submitForm(@RequestParam("firstName") String firstName,
            @RequestParam("lastName") String lastName,
            @RequestParam("phoneNumber") String phoneNumber,
            @RequestParam(value = "tenantSlug", required = false) String tenantSlug) {
        Tenant tenant = (tenantSlug != null && !tenantSlug.isBlank())
                ? resolveActiveTenant(tenantSlug)
                : null;
        saveAndEnrollVisitor(firstName, lastName, phoneNumber, tenant);
        if (tenant != null) {
            return "redirect:/connect/" + tenant.getSlug() + "/welcome";
        }
        return "redirect:/connect/welcome";
    }

    @GetMapping("/connect/{slug}/welcome")
    public String tenantWelcome(@PathVariable("slug") String slug, Model model) {
        Tenant tenant = resolveActiveTenant(slug);
        model.addAttribute("tenant", tenant);
        return "welcome";
    }

    @GetMapping("/connect/welcome")
    public String welcome(Model model) {
        model.addAttribute("tenant", null);
        return "welcome";
    }

    @GetMapping("/connect/success")
    public String success() {
        return "redirect:/connect/welcome";
    }

    private Tenant resolveActiveTenant(String slug) {
        Tenant tenant = tenantRepository.findBySlug(slug);
        if (tenant == null || !tenant.isActive()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Church not found: " + slug);
        }
        return tenant;
    }

    private Visitor saveAndEnrollVisitor(String firstName, String lastName, String phoneNumber, Tenant tenant) {
        Visitor visitor = new Visitor();
        visitor.setFirstName(firstName != null ? firstName.trim() : null);
        visitor.setLastName(lastName != null ? lastName.trim() : null);
        visitor.setPhoneNumber(PhoneNumberUtils.normalize(phoneNumber));
        visitor.setTenant(tenant);

        Visitor saved = visitorRepository.save(visitor);
        workflowEngineService.enrollVisitor(saved);
        return saved;
    }
}
