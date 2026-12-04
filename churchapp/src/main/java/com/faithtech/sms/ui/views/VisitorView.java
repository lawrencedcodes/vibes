package com.faithtech.sms.ui.views;

import com.faithtech.sms.data.entity.Tenant;
import com.faithtech.sms.data.entity.Visitor;
import com.faithtech.sms.data.repository.TenantRepository;
import com.faithtech.sms.data.repository.VisitorRepository;
import com.faithtech.sms.ui.MainLayout;
import com.vaadin.flow.component.ComponentEvent;
import com.vaadin.flow.component.ComponentEventListener;
import com.vaadin.flow.component.button.Button;
import com.vaadin.flow.component.button.ButtonVariant;
import com.vaadin.flow.component.combobox.ComboBox;
import com.vaadin.flow.component.dependency.StyleSheet;
import com.vaadin.flow.component.formlayout.FormLayout;
import com.vaadin.flow.component.grid.Grid;
import com.vaadin.flow.component.grid.GridVariant;
import com.vaadin.flow.component.html.Anchor;
import com.vaadin.flow.component.notification.Notification;
import com.vaadin.flow.component.orderedlayout.HorizontalLayout;
import com.vaadin.flow.component.orderedlayout.VerticalLayout;
import com.vaadin.flow.component.textfield.TextField;
import com.vaadin.flow.data.binder.BeanValidationBinder;
import com.vaadin.flow.data.binder.Binder;
import com.vaadin.flow.data.binder.ValidationException;
import com.vaadin.flow.data.value.ValueChangeMode;
import com.vaadin.flow.router.PageTitle;
import com.vaadin.flow.router.Route;
import com.vaadin.flow.server.StreamResource;
import com.vaadin.flow.shared.Registration;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

@PageTitle("Visitors | FaithTech SMS")
@Route(value = "visitors", layout = MainLayout.class)
@StyleSheet("/css/church-theme.css")
public class VisitorView extends VerticalLayout {

    public static final List<String> STATUS_OPTIONS = List.of("ACTIVE", "CONTACTED", "ARCHIVED", "OPTED_OUT");

    private final VisitorRepository repository;
    private final TenantRepository tenantRepository;
    private final Grid<Visitor> grid = new Grid<>(Visitor.class, false);
    private final TextField filterText = new TextField();
    private final VisitorForm form;

    public VisitorView(VisitorRepository repository, TenantRepository tenantRepository) {
        this.repository = repository;
        this.tenantRepository = tenantRepository;
        this.form = new VisitorForm(tenantRepository.findAll());

        addClassName("visitor-view");
        setSizeFull();
        setPadding(true);
        setSpacing(true);

        configureGrid();
        configureForm();

        add(getToolbar(), getContent());
        updateList();
        closeEditor();
    }

    private HorizontalLayout getContent() {
        HorizontalLayout content = new HorizontalLayout(grid, form);
        content.setFlexGrow(2, grid);
        content.setFlexGrow(1, form);
        content.addClassNames("content");
        content.setSizeFull();
        return content;
    }

    private void configureGrid() {
        grid.addClassName("visitor-grid");
        grid.setSizeFull();
        grid.addColumn(Visitor::getFirstName).setHeader("First Name").setSortable(true);
        grid.addColumn(Visitor::getLastName).setHeader("Last Name").setSortable(true);
        grid.addColumn(Visitor::getPhoneNumber).setHeader("Phone");
        grid.addColumn(Visitor::getEmail).setHeader("Email");
        grid.addColumn(Visitor::getStatus).setHeader("Status").setSortable(true);
        grid.addColumn(v -> v.getTenant() != null ? v.getTenant().getName() : "—").setHeader("Tenant");

        grid.getColumns().forEach(col -> col.setAutoWidth(true));
        grid.addThemeVariants(GridVariant.LUMO_ROW_STRIPES);

        grid.asSingleSelect().addValueChangeListener(event -> editVisitor(event.getValue()));
    }

    private void configureForm() {
        form.setWidth("25em");
        form.addListener(VisitorForm.SaveEvent.class, this::saveVisitor);
        form.addListener(VisitorForm.DeleteEvent.class, this::deleteVisitor);
        form.addListener(VisitorForm.CloseEvent.class, e -> closeEditor());
    }

    private HorizontalLayout getToolbar() {
        filterText.setPlaceholder("Filter by name...");
        filterText.setClearButtonVisible(true);
        filterText.setValueChangeMode(ValueChangeMode.LAZY);
        filterText.addValueChangeListener(e -> updateList());

        Button addVisitorButton = new Button("Add Visitor");
        addVisitorButton.addClickListener(click -> addVisitor());
        addVisitorButton.getStyle().set("background-color", "var(--primary-purple)");
        addVisitorButton.getStyle().set("color", "white");

        StreamResource csvResource = new StreamResource("visitors.csv", () -> {
            String csv = buildCsv(repository.search(filterText.getValue()));
            return new ByteArrayInputStream(csv.getBytes(StandardCharsets.UTF_8));
        });
        csvResource.setContentType("text/csv");

        Button exportButton = new Button("Export CSV");
        exportButton.addThemeVariants(ButtonVariant.LUMO_TERTIARY);
        Anchor exportLink = new Anchor(csvResource, "");
        exportLink.getElement().setAttribute("download", true);
        exportLink.add(exportButton);

        HorizontalLayout toolbar = new HorizontalLayout(filterText, addVisitorButton, exportLink);
        toolbar.addClassName("toolbar");
        return toolbar;
    }

    private void saveVisitor(VisitorForm.SaveEvent event) {
        repository.save(event.getVisitor());
        updateList();
        closeEditor();
        Notification.show("Visitor saved.");
    }

    private void deleteVisitor(VisitorForm.DeleteEvent event) {
        Visitor visitor = event.getVisitor();
        if (visitor != null && visitor.getId() != null) {
            repository.delete(visitor);
            updateList();
            closeEditor();
            Notification.show("Visitor deleted.");
        }
    }

    private void addVisitor() {
        grid.asSingleSelect().clear();
        editVisitor(new Visitor());
    }

    private void editVisitor(Visitor visitor) {
        if (visitor == null) {
            closeEditor();
        } else {
            form.setTenants(tenantRepository.findAll());
            form.setVisitor(visitor);
            form.setVisible(true);
            addClassName("editing");
        }
    }

    private void closeEditor() {
        form.setVisitor(null);
        form.setVisible(false);
        removeClassName("editing");
    }

    private void updateList() {
        grid.setItems(repository.search(filterText.getValue()));
    }

    public static String buildCsv(List<Visitor> visitors) {
        StringBuilder sb = new StringBuilder();
        sb.append("ID,First Name,Last Name,Phone Number,Email,Status,Tenant\n");
        for (Visitor v : visitors) {
            sb.append(csvEscape(v.getId() != null ? v.getId().toString() : "")).append(',')
                    .append(csvEscape(v.getFirstName())).append(',')
                    .append(csvEscape(v.getLastName())).append(',')
                    .append(csvEscape(v.getPhoneNumber())).append(',')
                    .append(csvEscape(v.getEmail())).append(',')
                    .append(csvEscape(v.getStatus())).append(',')
                    .append(csvEscape(v.getTenant() != null ? v.getTenant().getName() : ""))
                    .append('\n');
        }
        return sb.toString();
    }

    private static String csvEscape(String value) {
        if (value == null) {
            return "";
        }
        if (value.contains(",") || value.contains("\"") || value.contains("\n") || value.contains("\r")) {
            return "\"" + value.replace("\"", "\"\"") + "\"";
        }
        return value;
    }

    public static class VisitorForm extends FormLayout {
        TextField firstName = new TextField("First Name");
        TextField lastName = new TextField("Last Name");
        TextField phoneNumber = new TextField("Phone Number");
        TextField email = new TextField("Email");
        ComboBox<String> status = new ComboBox<>("Status");
        ComboBox<Tenant> tenant = new ComboBox<>("Tenant");

        Button save = new Button("Save");
        Button delete = new Button("Delete");
        Button cancel = new Button("Cancel");

        Binder<Visitor> binder = new BeanValidationBinder<>(Visitor.class);
        private Visitor visitor;

        public VisitorForm(List<Tenant> tenants) {
            addClassName("visitor-form");

            status.setItems(STATUS_OPTIONS);
            status.setAllowCustomValue(false);

            tenant.setItems(tenants);
            tenant.setItemLabelGenerator(Tenant::getName);
            tenant.setClearButtonVisible(true);

            binder.bindInstanceFields(this);

            save.addThemeVariants(ButtonVariant.LUMO_PRIMARY);
            save.getStyle().set("background-color", "var(--primary-purple)");

            delete.addThemeVariants(ButtonVariant.LUMO_ERROR);
            cancel.addThemeVariants(ButtonVariant.LUMO_TERTIARY);

            add(firstName,
                    lastName,
                    phoneNumber,
                    email,
                    status,
                    tenant,
                    createButtonsLayout());
        }

        public void setTenants(List<Tenant> tenants) {
            tenant.setItems(tenants);
        }

        private HorizontalLayout createButtonsLayout() {
            save.addClickListener(event -> validateAndSave());
            delete.addClickListener(event -> fireEvent(new DeleteEvent(this, visitor)));
            cancel.addClickListener(event -> fireEvent(new CloseEvent(this)));
            return new HorizontalLayout(save, delete, cancel);
        }

        public void setVisitor(Visitor visitor) {
            this.visitor = visitor;
            binder.readBean(visitor);
            delete.setVisible(visitor != null && visitor.getId() != null);
        }

        private void validateAndSave() {
            try {
                binder.writeBean(visitor);
                fireEvent(new SaveEvent(this, visitor));
            } catch (ValidationException e) {
                Notification.show("Please fix the validation errors before saving.");
            }
        }

        public static abstract class VisitorFormEvent extends ComponentEvent<VisitorForm> {
            private final Visitor visitor;

            protected VisitorFormEvent(VisitorForm source, Visitor visitor) {
                super(source, false);
                this.visitor = visitor;
            }

            public Visitor getVisitor() {
                return visitor;
            }
        }

        public static class SaveEvent extends VisitorFormEvent {
            SaveEvent(VisitorForm source, Visitor visitor) {
                super(source, visitor);
            }
        }

        public static class DeleteEvent extends VisitorFormEvent {
            DeleteEvent(VisitorForm source, Visitor visitor) {
                super(source, visitor);
            }
        }

        public static class CloseEvent extends VisitorFormEvent {
            CloseEvent(VisitorForm source) {
                super(source, null);
            }
        }

        public <T extends ComponentEvent<?>> Registration addListener(
                Class<T> eventType,
                ComponentEventListener<T> listener) {
            return getEventBus().addListener(eventType, listener);
        }
    }
}
