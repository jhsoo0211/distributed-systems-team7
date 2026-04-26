package com.dsc.sharededitor.websocket;

import com.dsc.sharededitor.service.MutexService;
import com.dsc.sharededitor.service.UserService;
import com.dsc.sharededitor.service.WebSocketPresenceService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

@Component
public class WebSocketDisconnectListener {

    @Autowired
    private WebSocketPresenceService webSocketPresenceService;

    @Autowired
    private UserService userService;

    @Autowired
    private MutexService mutexService;

    @Autowired
    private EditorWebSocketHandler editorWebSocketHandler;

    @EventListener
    public void handleDisconnect(SessionDisconnectEvent event) {
        String sessionId = event.getSessionId();
        String username = webSocketPresenceService.unregister(sessionId);
        if (username == null) return;

        // 비정상 종료 안전 정리:
        // 1) 남아 있는 락 전부 해제
        // 2) 사용자 오프라인 처리 + 전체 클라이언트 알림 (logout에서 중복 알림 방지)
        // 3) 세션 참가자 목록 메모리에서 제거 + 세션 참여자에게 퇴장 통보
        mutexService.releaseAllLocks(username);
        userService.logout(username);
        editorWebSocketHandler.handleUnexpectedDisconnect(username);
    }
}
