package com.dsc.sharededitor.controller;

import com.dsc.sharededitor.model.User;
import com.dsc.sharededitor.model.TextSession;
import com.dsc.sharededitor.service.UserService;
import com.dsc.sharededitor.service.TextSessionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api/admin")
public class AdminController {

    @Autowired
    private UserService userService;

    @Autowired
    private TextSessionService textSessionService;

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    @GetMapping("/users")
    public ResponseEntity<?> getAllUsers() {
        List<User> users = userService.getAllUsers();
        List<Map<String, Object>> result = new ArrayList<>();
        for (User u : users) {
            Map<String, Object> map = new HashMap<>();
            map.put("id", u.getId());
            map.put("username", u.getUsername());
            map.put("role", u.getRole());
            map.put("online", u.isOnline());
            result.add(map);
        }
        return ResponseEntity.ok(result);
    }

    @PostMapping("/users")
    public ResponseEntity<?> createUser(@RequestBody Map<String, String> body) {
        String username = body.get("username");
        String password = body.get("password");
        String role = body.getOrDefault("role", "USER");

        if (username == null || password == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Username and password required"));
        }

        User user = userService.createUser(username, password, role);
        if (user != null) {
            Map<String, Object> response = new HashMap<>();
            response.put("id", user.getId());
            response.put("username", user.getUsername());
            response.put("role", user.getRole());
            return ResponseEntity.ok(response);
        }

        return ResponseEntity.badRequest().body(Map.of("error", "Username already exists"));
    }

    @DeleteMapping("/users/{id}")
    public ResponseEntity<?> deleteUser(@PathVariable Long id) {
        if (userService.deleteUser(id)) {
            return ResponseEntity.ok(Map.of("message", "User deleted"));
        }
        return ResponseEntity.notFound().build();
    }

    @PutMapping("/users/{id}/role")
    public ResponseEntity<?> updateRole(@PathVariable Long id, @RequestBody Map<String, String> body) {
        String role = body.get("role");
        User user = userService.updateUserRole(id, role);
        if (user != null) {
            Map<String, Object> response = new HashMap<>();
            response.put("id", user.getId());
            response.put("username", user.getUsername());
            response.put("role", user.getRole());
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.notFound().build();
    }

    @GetMapping("/sessions")
    public ResponseEntity<?> getAllSessions() {
        List<TextSession> sessions = textSessionService.getAllSessions();
        List<Map<String, Object>> result = new ArrayList<>();
        for (TextSession s : sessions) {
            Map<String, Object> map = new HashMap<>();
            map.put("id", s.getId());
            map.put("title", s.getTitle());
            map.put("content", s.getContent() != null ? s.getContent().substring(0, Math.min(s.getContent().length(), 100)) : "");
            map.put("createdBy", s.getCreatedBy());
            map.put("createdAt", s.getCreatedAt().toString());
            map.put("updatedAt", s.getUpdatedAt().toString());
            result.add(map);
        }
        return ResponseEntity.ok(result);
    }

    @DeleteMapping("/sessions/{id}")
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

    @GetMapping("/stats")
    public ResponseEntity<?> getStats() {
        Map<String, Object> stats = new HashMap<>();
        stats.put("totalUsers", userService.getAllUsers().size());
        stats.put("onlineUsers", userService.getOnlineUsers().size());
        stats.put("totalSessions", textSessionService.getAllSessions().size());
        return ResponseEntity.ok(stats);
    }
}
