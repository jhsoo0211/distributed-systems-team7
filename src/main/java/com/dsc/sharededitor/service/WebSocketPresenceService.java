package com.dsc.sharededitor.service;

import org.springframework.stereotype.Service;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 비정상 종료 시 정리를 위해 websocket sessionId -> username 매핑을 관리한다.
 */
@Service
public class WebSocketPresenceService {

    private final Map<String, String> sessionToUser = new ConcurrentHashMap<>();

    public void register(String sessionId, String username) {
        if (sessionId == null || username == null || username.isBlank()) return;
        sessionToUser.put(sessionId, username);
    }

    public String unregister(String sessionId) {
        if (sessionId == null) return null;
        return sessionToUser.remove(sessionId);
    }
}
