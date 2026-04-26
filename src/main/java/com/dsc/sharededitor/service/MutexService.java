package com.dsc.sharededitor.service;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Mutex Service (Observer Pattern for Ricart-Agrawala Distributed Algorithm)
 *
 * ─── 설계 변경 요약 ──────────────────────────────────────────────
 * 기존: 서버가 중앙 집중식으로 락 판정 (Centralized Coordinator)
 * 변경: 클라이언트 측에서 Ricart-Agrawala 분산 알고리즘 수행
 *       → 서버는 "판정자"가 아닌 "관찰자"로 축소
 *       → 클라이언트가 보낸 HELD/RELEASE 메시지를 관찰하여
 *         현재 락 상태만 메모리에 유지 (Late-comer sync용)
 *
 * Requirement 3.3:
 *   "6장 mutual exclusion 방법 중 distributed algorithm 구현"
 *   → Ricart-Agrawala는 클라이언트 측에서 수행 (editor.js 참조)
 *   → 서버는 메시지 fan-out + 상태 관찰만 담당
 *
 * 이 서비스가 유지하는 정보:
 *   - sessionId → (username → LockInfo) : 현재 HELD 상태인 락들
 *   - Late-comer SYNC에 포함하여 늦게 참가한 클라이언트가 UI 복원하도록
 *   - 로그아웃/세션 이탈 시 해당 유저의 락을 강제 해제 + 통보
 */
@Service
public class MutexService {

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    /**
     * 현재 HELD 상태인 락들. 클라이언트의 HELD/RELEASE broadcast로 갱신.
     * Key: sessionId, Value: (username → LockInfo)
     */
    private final Map<Long, Map<String, LockInfo>> sessionLocks = new ConcurrentHashMap<>();

    public static class LockInfo {
        public String username;
        public String color;
        public int line;
        public long sessionId;
        public long timestamp;

        public LockInfo(String username, String color, int line, long sessionId) {
            this.username = username;
            this.color = color;
            this.line = line;
            this.sessionId = sessionId;
            this.timestamp = System.currentTimeMillis();
        }
    }

    /**
     * 클라이언트가 HELD broadcast를 보냈을 때 호출 (EditorWebSocketHandler.handleMutexBroadcast에서).
     * 해당 유저가 지정한 줄에 락을 획득했음을 서버 메모리에 기록.
     */
    public void registerHeld(long sessionId, String username, String color, int line) {
        sessionLocks
            .computeIfAbsent(sessionId, k -> new ConcurrentHashMap<>())
            .put(username, new LockInfo(username, color, line, sessionId));
    }

    /**
     * 클라이언트가 RELEASE broadcast를 보냈을 때 호출.
     * 해당 유저의 해당 세션 락 기록을 제거.
     */
    public void registerRelease(long sessionId, String username) {
        Map<String, LockInfo> map = sessionLocks.get(sessionId);
        if (map != null) {
            map.remove(username);
            if (map.isEmpty()) sessionLocks.remove(sessionId);
        }
    }

    /**
     * Late-comer SYNC용: 특정 세션의 현재 HELD 락 스냅샷 반환.
     * 새로 참가한 클라이언트가 현재 락 상태를 UI에 즉시 복원하는 데 사용.
     */
    public List<LockInfo> getLocksForSession(long sessionId) {
        Map<String, LockInfo> map = sessionLocks.get(sessionId);
        if (map == null) return Collections.emptyList();
        return new ArrayList<>(map.values());
    }

    /**
     * 특정 세션에서 특정 유저의 락 강제 해제 + 타 클라이언트에 RELEASE 통보.
     * (유저가 세션을 leave할 때 EditorWebSocketHandler.handleLeave에서 호출)
     */
    public void releaseLock(long sessionId, String username) {
        Map<String, LockInfo> map = sessionLocks.get(sessionId);
        if (map == null) return;
        LockInfo removed = map.remove(username);
        if (removed != null) {
            if (map.isEmpty()) sessionLocks.remove(sessionId);
            broadcastRelease(sessionId, username);
        }
    }

    /**
     * 모든 세션에서 특정 유저의 락 강제 해제 + 타 클라이언트에 RELEASE 통보.
     * (로그아웃 시 AuthController.logout에서 호출)
     */
    public void releaseAllLocks(String username) {
        Set<Long> affected = new HashSet<>();
        sessionLocks.forEach((sid, map) -> {
            if (map.remove(username) != null) {
                affected.add(sid);
            }
        });
        // 비어버린 세션 엔트리 정리
        affected.forEach(sid -> {
            Map<String, LockInfo> map = sessionLocks.get(sid);
            if (map != null && map.isEmpty()) sessionLocks.remove(sid);
        });
        // 각 세션에 RELEASE 통보
        affected.forEach(sid -> broadcastRelease(sid, username));
    }

    /**
     * RELEASE broadcast: 서버가 직접 fan-out.
     * 클라이언트는 handleMutexMessage에서 type='RELEASE'로 처리.
     */
    private void broadcastRelease(long sessionId, String username) {
        Map<String, Object> msg = new HashMap<>();
        msg.put("type", "RELEASE");
        msg.put("from", username);
        msg.put("clock", 0L);  // 서버 발신 — 클라이언트 Lamport는 max(local, 0)+1이므로 영향 없음
        msg.put("serverOrigin", true);  // 디버깅용 플래그
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/mutex", msg);
    }
}