package com.faithtech.sms.ui.views;

import com.faithtech.sms.data.entity.User;
import com.faithtech.sms.data.repository.UserRepository;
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
import com.vaadin.flow.component.notification.Notification;
import com.vaadin.flow.component.orderedlayout.HorizontalLayout;
import com.vaadin.flow.component.orderedlayout.VerticalLayout;
import com.vaadin.flow.component.textfield.PasswordField;
import com.vaadin.flow.component.textfield.TextField;
import com.vaadin.flow.data.value.ValueChangeMode;
import com.vaadin.flow.router.PageTitle;
import com.vaadin.flow.router.Route;
import com.vaadin.flow.shared.Registration;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Optional;

@PageTitle("Users | FaithTech SMS")
@Route(value = "users", layout = MainLayout.class)
@StyleSheet("/css/church-theme.css")
public class UserView extends VerticalLayout {

    public static final List<String> ROLE_OPTIONS = List.of("ROLE_ADMIN", "ROLE_USER");

    private final UserRepository repository;
    private final PasswordEncoder passwordEncoder;
    private final Grid<User> grid = new Grid<>(User.class, false);
    private final TextField filterText = new TextField();
    private final UserForm form = new UserForm();

    public UserView(UserRepository repository, PasswordEncoder passwordEncoder) {
        this.repository = repository;
        this.passwordEncoder = passwordEncoder;

        addClassName("user-view");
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
        grid.addClassName("user-grid");
        grid.setSizeFull();
        grid.addColumn(User::getUsername).setHeader("Username").setSortable(true);
        grid.addColumn(User::getRole).setHeader("Role").setSortable(true);
        grid.getColumns().forEach(col -> col.setAutoWidth(true));
        grid.addThemeVariants(GridVariant.LUMO_ROW_STRIPES);

        grid.asSingleSelect().addValueChangeListener(event -> editUser(event.getValue()));
    }

    private void configureForm() {
        form.setWidth("25em");
        form.addListener(UserForm.SaveEvent.class, this::saveUser);
        form.addListener(UserForm.DeleteEvent.class, this::deleteUser);
        form.addListener(UserForm.CloseEvent.class, e -> closeEditor());
    }

    private HorizontalLayout getToolbar() {
        filterText.setPlaceholder("Filter by username...");
        filterText.setClearButtonVisible(true);
        filterText.setValueChangeMode(ValueChangeMode.LAZY);
        filterText.addValueChangeListener(e -> updateList());

        Button addUserButton = new Button("Add User");
        addUserButton.addClickListener(click -> addUser());
        addUserButton.getStyle().set("background-color", "var(--primary-purple)");
        addUserButton.getStyle().set("color", "white");

        HorizontalLayout toolbar = new HorizontalLayout(filterText, addUserButton);
        toolbar.addClassName("toolbar");
        return toolbar;
    }

    private void saveUser(UserForm.SaveEvent event) {
        User user = event.getUser();
        String username = event.getUsername().trim();
        String rawPassword = event.getRawPassword();
        String role = event.getRole();

        Optional<User> existing = repository.findByUsername(username);
        if (existing.isPresent() && !existing.get().getId().equals(user.getId())) {
            Notification.show("Username '" + username + "' is already taken.");
            return;
        }

        if (user.getId() == null && (rawPassword == null || rawPassword.isBlank())) {
            Notification.show("Password is required for a new user.");
            return;
        }

        user.setUsername(username);
        user.setRole(role);
        if (rawPassword != null && !rawPassword.isBlank()) {
            user.setPassword(passwordEncoder.encode(rawPassword));
        }

        repository.save(user);
        updateList();
        closeEditor();
        Notification.show("User saved.");
    }

    private void deleteUser(UserForm.DeleteEvent event) {
        User user = event.getUser();
        if (user == null || user.getId() == null) {
            return;
        }
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getName().equals(user.getUsername())) {
            Notification.show("You cannot delete the currently signed-in account.");
            return;
        }
        repository.delete(user);
        updateList();
        closeEditor();
        Notification.show("User deleted.");
    }

    private void addUser() {
        grid.asSingleSelect().clear();
        User newUser = new User();
        newUser.setRole("ROLE_USER");
        editUser(newUser);
    }

    private void editUser(User user) {
        if (user == null) {
            closeEditor();
        } else {
            form.setUser(user);
            form.setVisible(true);
            addClassName("editing");
        }
    }

    private void closeEditor() {
        form.setUser(null);
        form.setVisible(false);
        removeClassName("editing");
    }

    private void updateList() {
        grid.setItems(repository.search(filterText.getValue()));
    }

    public static class UserForm extends FormLayout {
        TextField username = new TextField("Username");
        PasswordField password = new PasswordField("Password");
        ComboBox<String> role = new ComboBox<>("Role");

        Button save = new Button("Save");
        Button delete = new Button("Delete");
        Button cancel = new Button("Cancel");

        private User user;

        public UserForm() {
            addClassName("user-form");

            username.setRequiredIndicatorVisible(true);
            role.setItems(ROLE_OPTIONS);
            role.setAllowCustomValue(false);
            role.setRequiredIndicatorVisible(true);

            save.addThemeVariants(ButtonVariant.LUMO_PRIMARY);
            save.getStyle().set("background-color", "var(--primary-purple)");
            delete.addThemeVariants(ButtonVariant.LUMO_ERROR);
            cancel.addThemeVariants(ButtonVariant.LUMO_TERTIARY);

            add(username, password, role, createButtonsLayout());
        }

        private HorizontalLayout createButtonsLayout() {
            save.addClickListener(event -> validateAndSave());
            delete.addClickListener(event -> fireEvent(new DeleteEvent(this, user)));
            cancel.addClickListener(event -> fireEvent(new CloseEvent(this)));
            return new HorizontalLayout(save, delete, cancel);
        }

        public void setUser(User user) {
            this.user = user;
            if (user == null) {
                username.clear();
                password.clear();
                role.clear();
                delete.setVisible(false);
                return;
            }
            username.setValue(user.getUsername() != null ? user.getUsername() : "");
            password.clear();
            boolean isNew = user.getId() == null;
            password.setPlaceholder(isNew ? "Required for new user" : "Leave blank to keep current password");
            role.setValue(user.getRole() != null ? user.getRole() : "ROLE_USER");
            delete.setVisible(!isNew);
        }

        private void validateAndSave() {
            if (username.getValue() == null || username.getValue().isBlank()) {
                Notification.show("Username is required.");
                return;
            }
            if (role.getValue() == null || role.getValue().isBlank()) {
                Notification.show("Role is required.");
                return;
            }
            fireEvent(new SaveEvent(this, user, username.getValue(), password.getValue(), role.getValue()));
        }

        public static abstract class UserFormEvent extends ComponentEvent<UserForm> {
            private final User user;

            protected UserFormEvent(UserForm source, User user) {
                super(source, false);
                this.user = user;
            }

            public User getUser() {
                return user;
            }
        }

        public static class SaveEvent extends UserFormEvent {
            private final String username;
            private final String rawPassword;
            private final String role;

            SaveEvent(UserForm source, User user, String username, String rawPassword, String role) {
                super(source, user);
                this.username = username;
                this.rawPassword = rawPassword;
                this.role = role;
            }

            public String getUsername() {
                return username;
            }

            public String getRawPassword() {
                return rawPassword;
            }

            public String getRole() {
                return role;
            }
        }

        public static class DeleteEvent extends UserFormEvent {
            DeleteEvent(UserForm source, User user) {
                super(source, user);
            }
        }

        public static class CloseEvent extends UserFormEvent {
            CloseEvent(UserForm source) {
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
