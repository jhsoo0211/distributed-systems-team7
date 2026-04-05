package com.dsc.sharededitor.controller;

import com.dsc.sharededitor.model.TextSession;
import com.dsc.sharededitor.service.TextSessionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/sessions")
public class SessionController {

    @Autowired
    private TextSessionService textSessionService;

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    @GetMapping
    public ResponseEntity<?> getAllSessions() {
        List<TextSession> sessions = textSessionService.getAllSessions();
        List<Map<String, Object>> result = new ArrayList<>();
        for (TextSession s : sessions) {
            Map<String, Object> map = new HashMap<>();
            map.put("id", s.getId());
            map.put("title", s.getTitle());
            map.put("createdBy", s.getCreatedBy());
            map.put("createdAt", s.getCreatedAt().toString());
            map.put("updatedAt", s.getUpdatedAt().toString());
            result.add(map);
        }
        return ResponseEntity.ok(result);
    }

    @GetMapping("/{id}")
    public ResponseEntity<?> getSession(@PathVariable Long id) {
        TextSession session = textSessionService.getSession(id);
        if (session != null) {
            Map<String, Object> map = new HashMap<>();
            map.put("id", session.getId());
            map.put("title", session.getTitle());
            map.put("content", session.getContent());
            map.put("createdBy", session.getCreatedBy());
            map.put("createdAt", session.getCreatedAt().toString());
            map.put("updatedAt", session.getUpdatedAt().toString());
            return ResponseEntity.ok(map);
        }
        return ResponseEntity.notFound().build();
    }

    @PostMapping
    public ResponseEntity<?> createSession(@RequestBody Map<String, String> body) {
        String title = body.get("title");
        String createdBy = body.get("createdBy");
        if (title == null || title.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Title is required"));
        }
        TextSession session = textSessionService.createSession(title, createdBy);
        Map<String, Object> map = new HashMap<>();
        map.put("id", session.getId());
        map.put("title", session.getTitle());
        map.put("createdBy", session.getCreatedBy());
        map.put("createdAt", session.getCreatedAt().toString());

        // 다른 클라이언트에게 세션 변경 알림
        Map<String, Object> notification = new HashMap<>();
        notification.put("type", "SESSION_CHANGED");
        notification.put("action", "CREATED");
        notification.put("sessionId", session.getId());
        notification.put("title", session.getTitle());
        messagingTemplate.convertAndSend("/topic/notifications", notification);

        return ResponseEntity.ok(map);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteSession(@PathVariable Long id) {
        if (textSessionService.deleteSession(id)) {
            Map<String, Object> notification = new HashMap<>();
            notification.put("type", "SESSION_CHANGED");
            notification.put("action", "DELETED");
            notification.put("sessionId", id);
            messagingTemplate.convertAndSend("/topic/notifications", notification);
            return ResponseEntity.ok(Map.of("message", "Session deleted"));
        }
        return ResponseEntity.notFound().build();
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> updateSession(@PathVariable Long id, @RequestBody Map<String, String> body) {
        String content = body.get("content");
        TextSession session = textSessionService.updateContent(id, content);
        if (session != null) {
            return ResponseEntity.ok(Map.of("message", "Content updated"));
        }
        return ResponseEntity.notFound().build();
    }
}
