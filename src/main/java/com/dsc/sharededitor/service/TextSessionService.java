package com.dsc.sharededitor.service;

import com.dsc.sharededitor.model.TextSession;
import com.dsc.sharededitor.repository.TextSessionRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Service
public class TextSessionService {

    @Autowired
    private TextSessionRepository textSessionRepository;

    public TextSession createSession(String title, String createdBy) {
        TextSession session = new TextSession();
        session.setTitle(title);
        session.setContent("");
        session.setCreatedBy(createdBy);
        session.setCreatedAt(LocalDateTime.now());
        session.setUpdatedAt(LocalDateTime.now());
        return textSessionRepository.save(session);
    }

    public List<TextSession> getAllSessions() {
        return textSessionRepository.findAll();
    }

    public TextSession getSession(Long id) {
        return textSessionRepository.findById(id).orElse(null);
    }

    public TextSession updateContent(Long id, String content) {
        Optional<TextSession> session = textSessionRepository.findById(id);
        if (session.isPresent()) {
            TextSession s = session.get();
            s.setContent(content);
            return textSessionRepository.save(s);
        }
        return null;
    }

    public boolean deleteSession(Long id) {
        if (textSessionRepository.existsById(id)) {
            textSessionRepository.deleteById(id);
            return true;
        }
        return false;
    }

    /**
     * Get full session data for late-comer sync (requirement 3.2)
     */
    public TextSession getSessionForSync(Long id) {
        return textSessionRepository.findById(id).orElse(null);
    }
}
