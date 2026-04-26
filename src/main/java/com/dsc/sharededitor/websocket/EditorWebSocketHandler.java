package com.dsc.sharededitor.websocket;

import com.dsc.sharededitor.model.TextSession;
import com.dsc.sharededitor.service.MutexService;
import com.dsc.sharededitor.service.TextSessionService;
import com.dsc.sharededitor.service.UserService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Controller;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * WebSocket message handler for real-time collaboration.
 *
 * ─── 프로토콜 개요 ──────────────────────────────────────────────
 *   /app/session/{id}/edit              → /topic/session/{id}/edit
 *   /app/session/{id}/cursor            → /topic/session/{id}/cursor
 *   /app/session/{id}/join              → /topic/session/{id}/users + /sync
 *   /app/session/{id}/leave             → /topic/session/{id}/users + /mutex (RELEASE)
 *   /app/session/{id}/save              → /topic/session/{id}/edit (SAVE_CONFIRMED)
 *
 *   /app/session/{id}/mutex/broadcast   → /topic/session/{id}/mutex  [NEW]
 *       Ricart-Agrawala 메시지(REQUEST/REPLY/HELD/RELEASE)를
 *       서버가 fan-out만 수행. 락 판정 로직 없음.
 *       HELD/RELEASE는 서버 메모리에 관찰 기록(Late-comer sync용).
 *
 *   /app/session/{id}/mutex/request     → (deprecated, 호환 유지)
 *   /app/session/{id}/mutex/release     → (deprecated, 호환 유지)
 */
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

    // 세션별 참가 사용자 추적 (username set)
    private final Map<Long, Set<String>> sessionUsers = new ConcurrentHashMap<>();


    /**
     * Handle edit operations (requirement 2.1~2.4, 3.4)
     * 편집 메시지를 모든 구독자에게 fan-out + 서버에 content 저장.
     */
    @MessageMapping("/session/{sessionId}/edit")
    public void handleEdit(@DestinationVariable Long sessionId, Map<String, Object> message) {
        message.put("timestamp", System.currentTimeMillis());
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/edit", message);

        // content 포함 시 서버 저장 (매번 UPDATE는 부하 크므로 실제로는
        // /save 엔드포인트에서만 저장하는 것이 권장. 여기서는 기존 호환 유지)
        if (message.containsKey("content")) {
            String content = (String) message.get("content");
            textSessionService.updateContent(sessionId, content);
        }
    }


    /**
     * Handle cursor movements for presence display.
     */
    @MessageMapping("/session/{sessionId}/cursor")
    public void handleCursor(@DestinationVariable Long sessionId, Map<String, Object> message) {
        message.put("timestamp", System.currentTimeMillis());
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/cursor", message);
    }


    /**
     * Handle user joining a session (requirement 3.2: late-comer support).
     *
     * 변경점:
     *   - SYNC 페이로드에 현재 HELD 락 스냅샷 `locks` 추가
     *   - SYNC 페이로드에 `version` 필드 추가 (현재 0, 클라이언트에서 관리)
     */
    @MessageMapping("/session/{sessionId}/join")
    public void handleJoin(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String username = (String) message.get("username");
        String color = userService.getUserColor(username);

        sessionUsers.computeIfAbsent(sessionId, k -> ConcurrentHashMap.newKeySet());
        sessionUsers.get(sessionId).add(username);

        // Late-comer SYNC (3.2) — 현재 content + 현재 락 스냅샷을 해당 유저에게만
        TextSession session = textSessionService.getSessionForSync(sessionId);
        if (session != null) {
            Map<String, Object> syncMessage = new HashMap<>();
            syncMessage.put("type", "SYNC");
            syncMessage.put("targetUsername", username);
            syncMessage.put("sessionId", sessionId);
            syncMessage.put("content", session.getContent());
            syncMessage.put("title", session.getTitle());
            syncMessage.put("version", 0L); // 서버는 version 관리 안 함, 클라이언트에서 관리

            // 현재 세션의 HELD 락 스냅샷 (editor.js handleSync에서 복원)
            List<Map<String, Object>> lockList = new ArrayList<>();
            for (MutexService.LockInfo lock : mutexService.getLocksForSession(sessionId)) {
                Map<String, Object> lockMap = new HashMap<>();
                lockMap.put("username", lock.username);
                lockMap.put("color", lock.color);
                lockMap.put("line", lock.line);
                lockList.add(lockMap);
            }
            syncMessage.put("locks", lockList);

            messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/sync", syncMessage);
        }

        // 세션 참가자 목록 broadcast
        broadcastSessionUsers(sessionId);

        // 세션 내 참가 알림
        Map<String, Object> joinMsg = new HashMap<>();
        joinMsg.put("type", "SESSION_USER_JOINED");
        joinMsg.put("username", username);
        joinMsg.put("color", color);
        joinMsg.put("sessionId", sessionId);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/users", joinMsg);
    }


    /**
     * Handle user leaving a session.
     * 해당 유저가 보유한 락을 강제 해제 (MutexService가 RELEASE broadcast 수행).
     */
    @MessageMapping("/session/{sessionId}/leave")
    public void handleLeave(@DestinationVariable Long sessionId, Map<String, Object> message) {
        String username = (String) message.get("username");

        Set<String> users = sessionUsers.get(sessionId);
        if (users != null) {
            users.remove(username);
            if (users.isEmpty()) sessionUsers.remove(sessionId);
        }

        // 해당 유저의 락 강제 해제 (내부적으로 RELEASE broadcast 수행)
        mutexService.releaseLock(sessionId, username);

        // 세션 참가자 목록 재전송 (클라이언트 sessionPeers 갱신)
        broadcastSessionUsers(sessionId);

        Map<String, Object> leaveMsg = new HashMap<>();
        leaveMsg.put("type", "SESSION_USER_LEFT");
        leaveMsg.put("username", username);
        leaveMsg.put("sessionId", sessionId);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/users", leaveMsg);
    }


    /**
     * [NEW] Ricart-Agrawala 분산 뮤텍스 메시지 라우터 (requirement 3.3).
     *
     * 클라이언트가 REQUEST/REPLY/HELD/RELEASE 중 하나의 타입으로 메시지를 보냄.
     * 서버는 내용 해석 없이 단순히 fan-out. 단, HELD/RELEASE는
     * late-comer sync용으로 서버 메모리에 관찰 기록.
     *
     * 메시지 포맷:
     *   REQUEST: { type:'REQUEST', from, color, clock, line }
     *   REPLY:   { type:'REPLY',   from, to, clock }
     *   HELD:    { type:'HELD',    from, color, clock, line }
     *   RELEASE: { type:'RELEASE', from, clock, line }
     */
    @MessageMapping("/session/{sessionId}/mutex/broadcast")
    public void handleMutexBroadcast(@DestinationVariable Long sessionId,
                                      Map<String, Object> message) {
        String type = (String) message.get("type");
        String from = (String) message.get("from");

        // HELD/RELEASE는 서버 메모리에 기록 (late-comer SYNC에 사용)
        if ("HELD".equals(type) && from != null) {
            String color = (String) message.get("color");
            Object lineObj = message.get("line");
            if (lineObj instanceof Number) {
                int line = ((Number) lineObj).intValue();
                mutexService.registerHeld(sessionId, from, color, line);
            }
        } else if ("RELEASE".equals(type) && from != null) {
            mutexService.registerRelease(sessionId, from);
        }

        // 모든 타입은 그대로 fan-out (판정 로직 없음)
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/mutex", message);
    }


    /**
     * [DEPRECATED] 기존 중앙집중식 락 요청 엔드포인트.
     * 새 editor.js는 사용하지 않지만 하위 호환 위해 남겨둠.
     * 호출되면 무시하거나 단순히 REQUEST broadcast로 전환.
     */
    @MessageMapping("/session/{sessionId}/mutex/request")
    public void handleMutexRequest(@DestinationVariable Long sessionId, Map<String, Object> message) {
        // deprecated: 새 프로토콜은 /mutex/broadcast 사용.
        // 호환성을 위해 no-op 또는 로그만.
        // System.out.println("[DEPRECATED] /mutex/request called: " + message);
    }


    /**
     * [DEPRECATED] 기존 중앙집중식 락 해제 엔드포인트.
     */
    @MessageMapping("/session/{sessionId}/mutex/release")
    public void handleMutexRelease(@DestinationVariable Long sessionId, Map<String, Object> message) {
        // deprecated. 새 프로토콜은 /mutex/broadcast 사용.
    }


    /**
     * Handle content save request.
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


    /**
     * 세션 참가자 목록 broadcast.
     * 클라이언트는 이 정보로 Ricart-Agrawala의 sessionPeers set을 갱신.
     */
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

    /**
     * 클라이언트가 비정상 종료되었을 때 disconnect 리스너가 호출
     * 해당 사용자를 모든 세션 참가자 목록에서 제거하고 남은 참여자에게 통보
     */
    public void handleUnexpectedDisconnect(String username) {
        if (username == null || username.isBlank()) return;

        List<Long> affectedSessions = new ArrayList<>();
        sessionUsers.forEach((sessionId, users) -> {
            if (users.remove(username)) {
                affectedSessions.add(sessionId);
                if (users.isEmpty()) {
                    sessionUsers.remove(sessionId);
                }
            }
        });

        for (Long sessionId : affectedSessions) {
            broadcastSessionUsers(sessionId);

            Map<String, Object> leaveMsg = new HashMap<>();
            leaveMsg.put("type", "SESSION_USER_LEFT");
            leaveMsg.put("username", username);
            leaveMsg.put("sessionId", sessionId);
            leaveMsg.put("abruptDisconnect", true);
            messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/users", leaveMsg);
        }
    }
}
