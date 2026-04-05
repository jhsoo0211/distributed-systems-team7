package com.dsc.sharededitor.repository;

import com.dsc.sharededitor.model.TextSession;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TextSessionRepository extends JpaRepository<TextSession, Long> {
}
