package com.dsc.sharededitor.websocket;

import com.dsc.sharededitor.model.EditOperation;
import com.dsc.sharededitor.model.TextSession;
import com.dsc.sharededitor.service.MutexService;
import com.dsc.sharededitor.service.TextSessionService;
import com.dsc.sharededitor.service.UserService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.SendTo;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Controller;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Controller
public class EditorWebSocketHandler {

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    @Autowired
    private TextSessionService textSessionService;

    @Autowired
    private UserService userService;

    @Autowired
    private MutexService mutexService;

    // Track which users are in which sessions
    private final Map<Long, Set<String>> sessionUsers = new ConcurrentHashMap<>();

    /**
     * Handle edit operations (requirement 2.1~2.4, 3.4)
     * Broadcasts the edit operation to all clients in the session for real-time sharing
     */
    @MessageMapping("/session/{sessionId}/edit")
    public void handleEdit(@DestinationVariable Long sessionId, Map<String, Object> message) {
        // Broadcast the edit operation to all subscribers (requirement 3.4: share editing process)
        message.put("timestamp", System.currentTimeMillis());
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/edit", message);

        // Persist content periodically (save on full content sync)
        if (message.containsKey("content")) {
            String content = (String) message.get("content");
            textSessionService.updateContent(sessionId, content);
        }
    }

    /**
     * Handle cursor movements for presence display
     */
    @MessageMapping("/session/{sessionId}/cursor")
    public void handleCursor(@DestinationVariable Long sessionId, Map<String, Object> message) {
        message.put("timestamp", System.currentTimeMillis());
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/cursor", message);
    }

    /**
     * Handle user joining a session (requirement 3.2: late-comer support)
     */
    @MessageMapping("/session/{sessionId}/join")
    public void handleJoin(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String username = (String) message.get("username");
        String color = userService.getUserColor(username);

        // Track session membership
        sessionUsers.computeIfAbsent(sessionId, k -> ConcurrentHashMap.newKeySet());
        sessionUsers.get(sessionId).add(username);

        // Send current session content to the joining user only (late-comer sync, req 3.2)
        // targetUsername is included so the client only applies SYNC to the joining user
        TextSession session = textSessionService.getSessionForSync(sessionId);
        if (session != null) {
            Map<String, Object> syncMessage = new HashMap<>();
            syncMessage.put("type", "SYNC");
            syncMessage.put("targetUsername", username);
            syncMessage.put("sessionId", sessionId);
            syncMessage.put("content", session.getContent());
            syncMessage.put("title", session.getTitle());
            messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/sync", syncMessage);
        }

        // Broadcast user list update
        broadcastSessionUsers(sessionId);

        // Notify all that user joined this session
        Map<String, Object> joinMsg = new HashMap<>();
        joinMsg.put("type", "SESSION_USER_JOINED");
        joinMsg.put("username", username);
        joinMsg.put("color", color);
        joinMsg.put("sessionId", sessionId);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/users", joinMsg);
    }

    /**
     * Handle user leaving a session
     */
    @MessageMapping("/session/{sessionId}/leave")
    public void handleLeave(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String username = (String) message.get("username");

        Set<String> users = sessionUsers.get(sessionId);
        if (users != null) {
            users.remove(username);
        }

        // Release any locks held by this user
        mutexService.releaseLock(sessionId, username);

        // Broadcast user list update
        broadcastSessionUsers(sessionId);

        Map<String, Object> leaveMsg = new HashMap<>();
        leaveMsg.put("type", "SESSION_USER_LEFT");
        leaveMsg.put("username", username);
        leaveMsg.put("sessionId", sessionId);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/users", leaveMsg);
    }

    /**
     * Handle mutex lock request (requirement 3.3)
     */
    @MessageMapping("/session/{sessionId}/mutex/request")
    public void handleMutexRequest(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String username = (String) message.get("username");
        String color = (String) message.get("color");
        int lineStart = ((Number) message.get("lineStart")).intValue();
        int lineEnd = ((Number) message.get("lineEnd")).intValue();

        boolean granted = mutexService.requestLock(sessionId, username, color, lineStart, lineEnd);

        Map<String, Object> reply = new HashMap<>();
        reply.put("type", "MUTEX_REPLY");
        reply.put("granted", granted);
        reply.put("sessionId", sessionId);
        reply.put("lineStart", lineStart);
        reply.put("lineEnd", lineEnd);
        reply.put("username", username);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/mutex", reply);
    }

    /**
     * Handle mutex lock release (requirement 3.3)
     */
    @MessageMapping("/session/{sessionId}/mutex/release")
    public void handleMutexRelease(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String username = (String) message.get("username");
        mutexService.releaseLock(sessionId, username);
    }

    /**
     * Handle content save request
     */
    @MessageMapping("/session/{sessionId}/save")
    public void handleSave(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String content = (String) message.get("content");
        textSessionService.updateContent(sessionId, content);

        Map<String, Object> saveConfirm = new HashMap<>();
        saveConfirm.put("type", "SAVE_CONFIRMED");
        saveConfirm.put("sessionId", sessionId);
        saveConfirm.put("timestamp", System.currentTimeMillis());
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/edit", saveConfirm);
    }

    private void broadcastSessionUsers(Long sessionId) {
        Set<String> users = sessionUsers.getOrDefault(sessionId, Collections.emptySet());
        List<Map<String, Object>> userList = new ArrayList<>();
        for (String username : users) {
            Map<String, Object> userInfo = new HashMap<>();
            userInfo.put("username", username);
            userInfo.put("color", userService.getUserColor(username));
            userList.add(userInfo);
        }

        Map<String, Object> msg = new HashMap<>();
        msg.put("type", "SESSION_USERS");
        msg.put("sessionId", sessionId);
        msg.put("users", userList);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/users", msg);
    }
}
