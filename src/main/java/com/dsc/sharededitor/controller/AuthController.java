package com.dsc.sharededitor.controller;

import com.dsc.sharededitor.model.User;
import com.dsc.sharededitor.service.MutexService;
import com.dsc.sharededitor.service.UserService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    @Autowired
    private UserService userService;

    @Autowired
    private MutexService mutexService;

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> credentials) {
        String username = credentials.get("username");
        String password = credentials.get("password");

        if (username == null || username.isBlank() || password == null || password.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "아이디와 비밀번호를 모두 입력해주세요."));
        }

        User user = userService.authenticate(username, password);
        if (user != null) {
            Map<String, Object> response = new HashMap<>();
            response.put("userId", user.getId());
            response.put("username", user.getUsername());
            response.put("role", user.getRole());
            response.put("color", user.getColor());
            return ResponseEntity.ok(response);
        }

        return ResponseEntity.status(401).body(Map.of("error", "아이디 또는 비밀번호가 올바르지 않습니다."));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(@RequestBody Map<String, String> body) {
        String username = body.get("username");
        if (username != null) {
            mutexService.releaseAllLocks(username);
            userService.logout(username);
            return ResponseEntity.ok(Map.of("message", "로그아웃 되었습니다."));
        }
        return ResponseEntity.badRequest().body(Map.of("error", "사용자 정보가 필요합니다."));
    }

    @GetMapping("/online")
    public ResponseEntity<?> getOnlineUsers() {
        return ResponseEntity.ok(userService.getOnlineUsers());
    }

    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody Map<String, String> body) {
        String username = body.get("username");
        String password = body.get("password");

        if (username == null || username.isBlank() || password == null || password.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "아이디와 비밀번호를 모두 입력해주세요."));
        }

        if (username.length() < 4) {
            return ResponseEntity.badRequest().body(Map.of("error", "아이디는 4자 이상 입력해주세요."));
        }

        if (username.length() > 20) {
            return ResponseEntity.badRequest().body(Map.of("error", "아이디는 20자 이하로 입력해주세요."));
        }

        if (password.length() < 5) {
            return ResponseEntity.badRequest().body(Map.of("error", "비밀번호는 5자 이상 입력해주세요."));
        }

        if (password.length() > 30) {
            return ResponseEntity.badRequest().body(Map.of("error", "비밀번호는 30자 이하로 입력해주세요."));
        }

        User user = userService.createUser(username, password, "USER");
        if (user != null) {
            Map<String, Object> response = new HashMap<>();
            response.put("userId", user.getId());
            response.put("username", user.getUsername());
            response.put("role", user.getRole());
            return ResponseEntity.ok(response);
        }

        return ResponseEntity.badRequest().body(Map.of("error", "이미 사용 중인 아이디입니다."));
    }
}
