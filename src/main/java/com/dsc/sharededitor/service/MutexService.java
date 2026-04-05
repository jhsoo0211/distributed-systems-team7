package com.dsc.sharededitor.service;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Ricart-Agrawala distributed mutual exclusion for line-level locking.
 * 
 * Each edit region (line range) acts as a critical section.
 * Clients request permission to edit a specific line range.
 * The server coordinates the distributed algorithm.
 * 
 * Requirement 3.3: distributed algorithm for mutual exclusion
 */
@Service
public class MutexService {

    @Autowired
    private SimpMessagingTemplate messagingTemplate;

    /**
     * Key: "sessionId:lineStart-lineEnd"
     * Value: username of the lock holder
     */
    private final Map<String, LockInfo> locks = new ConcurrentHashMap<>();

    /**
     * Pending requests queue per region
     */
    private final Map<String, Queue<MutexRequest>> pendingRequests = new ConcurrentHashMap<>();

    /**
     * Lamport logical clock for ordering requests
     */
    private final Map<String, Long> logicalClocks = new ConcurrentHashMap<>();

    public static class LockInfo {
        public String username;
        public String color;
        public long timestamp;
        public int lineStart;
        public int lineEnd;
        public long sessionId;

        public LockInfo(String username, String color, long timestamp, long sessionId, int lineStart, int lineEnd) {
            this.username = username;
            this.color = color;
            this.timestamp = timestamp;
            this.sessionId = sessionId;
            this.lineStart = lineStart;
            this.lineEnd = lineEnd;
        }
    }

    public static class MutexRequest {
        public String username;
        public String color;
        public long timestamp;
        public long sessionId;
        public int lineStart;
        public int lineEnd;

        public MutexRequest(String username, String color, long timestamp, long sessionId, int lineStart, int lineEnd) {
            this.username = username;
            this.color = color;
            this.timestamp = timestamp;
            this.sessionId = sessionId;
            this.lineStart = lineStart;
            this.lineEnd = lineEnd;
        }
    }

    /**
     * Request to acquire a lock on a line range in a session.
     * Returns true if lock granted immediately, false if queued.
     */
    public synchronized boolean requestLock(long sessionId, String username, String color, int lineStart, int lineEnd) {
        // Update logical clock
        String clockKey = username;
        long clock = logicalClocks.getOrDefault(clockKey, 0L) + 1;
        logicalClocks.put(clockKey, clock);

        // Check for overlapping locks
        String conflictHolder = findConflictingLock(sessionId, lineStart, lineEnd, username);

        if (conflictHolder == null) {
            // No conflict: grant the lock
            String lockKey = sessionId + ":" + lineStart + "-" + lineEnd;
            locks.put(lockKey, new LockInfo(username, color, clock, sessionId, lineStart, lineEnd));

            // Broadcast lock acquired
            broadcastLockState(sessionId);
            return true;
        } else {
            // Conflict exists: queue the request (Ricart-Agrawala deferred reply)
            String regionKey = sessionId + ":region";
            pendingRequests.computeIfAbsent(regionKey, k -> new ConcurrentLinkedQueue<>());
            pendingRequests.get(regionKey).add(new MutexRequest(username, color, clock, sessionId, lineStart, lineEnd));
            return false;
        }
    }

    /**
     * Release a lock held by a user
     */
    public synchronized void releaseLock(long sessionId, String username) {
        // Remove all locks held by this user in this session
        locks.entrySet().removeIf(entry ->
            entry.getValue().sessionId == sessionId &&
            entry.getValue().username.equals(username)
        );

        // Process pending requests
        String regionKey = sessionId + ":region";
        Queue<MutexRequest> queue = pendingRequests.get(regionKey);
        if (queue != null && !queue.isEmpty()) {
            MutexRequest next = queue.poll();
            if (next != null) {
                String lockKey = sessionId + ":" + next.lineStart + "-" + next.lineEnd;
                locks.put(lockKey, new LockInfo(next.username, next.color, next.timestamp, sessionId, next.lineStart, next.lineEnd));

                // Notify the user that their lock was granted
                Map<String, Object> reply = new HashMap<>();
                reply.put("type", "MUTEX_GRANTED");
                reply.put("granted", true);
                reply.put("username", next.username);
                reply.put("sessionId", sessionId);
                reply.put("lineStart", next.lineStart);
                reply.put("lineEnd", next.lineEnd);
                messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/mutex", reply);
            }
        }

        broadcastLockState(sessionId);
    }

    /**
     * Release all locks held by a user (when disconnecting)
     */
    public synchronized void releaseAllLocks(String username) {
        Set<Long> affectedSessions = new HashSet<>();
        locks.entrySet().removeIf(entry -> {
            if (entry.getValue().username.equals(username)) {
                affectedSessions.add(entry.getValue().sessionId);
                return true;
            }
            return false;
        });

        for (Long sessionId : affectedSessions) {
            broadcastLockState(sessionId);
        }
    }

    /**
     * Get all locks for a session
     */
    public List<LockInfo> getLocksForSession(long sessionId) {
        List<LockInfo> result = new ArrayList<>();
        for (Map.Entry<String, LockInfo> entry : locks.entrySet()) {
            if (entry.getValue().sessionId == sessionId) {
                result.add(entry.getValue());
            }
        }
        return result;
    }

    private String findConflictingLock(long sessionId, int lineStart, int lineEnd, String requester) {
        for (Map.Entry<String, LockInfo> entry : locks.entrySet()) {
            LockInfo lock = entry.getValue();
            if (lock.sessionId == sessionId && !lock.username.equals(requester)) {
                // Check overlap
                if (lineStart <= lock.lineEnd && lineEnd >= lock.lineStart) {
                    return lock.username;
                }
            }
        }
        return null;
    }

    private void broadcastLockState(long sessionId) {
        List<Map<String, Object>> lockList = new ArrayList<>();
        for (Map.Entry<String, LockInfo> entry : locks.entrySet()) {
            LockInfo lock = entry.getValue();
            if (lock.sessionId == sessionId) {
                Map<String, Object> lockMap = new HashMap<>();
                lockMap.put("username", lock.username);
                lockMap.put("color", lock.color);
                lockMap.put("lineStart", lock.lineStart);
                lockMap.put("lineEnd", lock.lineEnd);
                lockList.add(lockMap);
            }
        }

        Map<String, Object> msg = new HashMap<>();
        msg.put("type", "LOCK_STATE");
        msg.put("sessionId", sessionId);
        msg.put("locks", lockList);
        messagingTemplate.convertAndSend("/topic/session/" + sessionId + "/mutex", msg);
    }
}
