package com.dsc.sharededitor.websocket;

import com.dsc.sharededitor.service.WebSocketPresenceService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.stereotype.Controller;

import java.util.Map;

@Controller
public class PresenceWebSocketController {

    @Autowired
    private WebSocketPresenceService webSocketPresenceService;

    @MessageMapping("/presence/register")
    public void registerPresence(@Header("simpSessionId") String sessionId,
                                 Map<String, Object> message) {
        String username = (String) message.get("username");
        webSocketPresenceService.register(sessionId, username);
    }
}
