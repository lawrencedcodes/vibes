package com.faithtech.sms.data.repository;

import com.faithtech.sms.data.entity.Visitor;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface VisitorRepository extends JpaRepository<Visitor, Long> {

    List<Visitor> findByFirstNameContainingIgnoreCaseOrLastNameContainingIgnoreCase(
            String firstName, String lastName);

    List<Visitor> findByPhoneNumber(String phoneNumber);

    default List<Visitor> search(String searchTerm) {
        if (searchTerm == null || searchTerm.isBlank()) {
            return findAll();
        }
        String term = searchTerm.trim();
        return findByFirstNameContainingIgnoreCaseOrLastNameContainingIgnoreCase(term, term);
    }
}
