package com.dsc.sharededitor.service;

import com.dsc.sharededitor.model.User;
import com.dsc.sharededitor.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class UserService {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    // Track online users with their assigned colors
    private final Map<String, String> userColors = new ConcurrentHashMap<>();
    private final String[] COLORS = {
        "#FF6B6B", "#4ECDC4", "#45B7D1", "#96CEB4", "#FFEAA7",
        "#DDA0DD", "#98D8C8", "#F7DC6F", "#BB8FCE", "#85C1E9",
        "#F1948A", "#82E0AA", "#F8C471", "#AED6F1", "#D2B4DE"
    };
    private int colorIndex = 0;

    public User authenticate(String username, String password) {
        Optional<User> user = userRepository.findByUsernameAndPassword(username, password);
        if (user.isPresent()) {
            User u = user.get();
            u.setOnline(true);
            userRepository.save(u);

            // Assign a color
            String color = COLORS[colorIndex % COLORS.length];
            colorIndex++;
            userColors.put(u.getUsername(), color);
            u.setColor(color);

            // Notify other clients
            Map<String, Object> notification = new HashMap<>();
            notification.put("type", "USER_JOINED");
            notification.put("userId", u.getId());
            notification.put("username", u.getUsername());
            notification.put("color", color);
            notification.put("timestamp", System.currentTimeMillis());
            messagingTemplate.convertAndSend("/topic/notifications", notification);

            return u;
        }
        return null;
    }

    public void logout(String username) {
        Optional<User> user = userRepository.findByUsername(username);
        if (user.isPresent()) {
            User u = user.get();
            // 이미 오프라인인 경우 USER_LEFT 중복 알림을 보내지 않음.
            if (!u.isOnline()) {
                userColors.remove(u.getUsername());
                return;
            }
            u.setOnline(false);
            userRepository.save(u);
            userColors.remove(u.getUsername());

            // 다른 클라이언트에게 접속 해제 알림
            Map<String, Object> notification = new HashMap<>();
            notification.put("type", "USER_LEFT");
            notification.put("userId", u.getId());
            notification.put("username", u.getUsername());
            notification.put("timestamp", System.currentTimeMillis());
            messagingTemplate.convertAndSend("/topic/notifications", notification);
        }
    }

    public List<Map<String, Object>> getOnlineUsers() {
        List<User> onlineUsers = userRepository.findByOnlineTrue();
        List<Map<String, Object>> result = new ArrayList<>();
        for (User u : onlineUsers) {
            Map<String, Object> info = new HashMap<>();
            info.put("userId", u.getId());
            info.put("username", u.getUsername());
            info.put("color", userColors.getOrDefault(u.getUsername(), "#CCCCCC"));
            info.put("role", u.getRole());
            result.add(info);
        }
        return result;
    }

    public String getUserColor(String username) {
        return userColors.getOrDefault(username, "#CCCCCC");
    }

    public List<User> getAllUsers() {
        return userRepository.findAll();
    }

    public User createUser(String username, String password, String role) {
        if (userRepository.findByUsername(username).isPresent()) {
            return null;
        }
        User user = new User();
        user.setUsername(username);
        user.setPassword(password);
        user.setRole(role != null ? role : "USER");
        user.setOnline(false);
        return userRepository.save(user);
    }

    public boolean deleteUser(Long id) {
        if (userRepository.existsById(id)) {
            userRepository.deleteById(id);
            return true;
        }
        return false;
    }

    public User updateUserRole(Long id, String role) {
        Optional<User> user = userRepository.findById(id);
        if (user.isPresent()) {
            User u = user.get();
            u.setRole(role);
            return userRepository.save(u);
        }
        return null;
    }

    public User getUserByUsername(String username) {
        return userRepository.findByUsername(username).orElse(null);
    }
}
