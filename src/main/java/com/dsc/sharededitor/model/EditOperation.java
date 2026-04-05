package com.dsc.sharededitor.model;

/**
 * Represents a single edit operation for real-time collaboration.
 */
public class EditOperation {

    public enum OpType {
        INSERT, DELETE, REPLACE, FULL_SYNC
    }

    private OpType type;
    private long sessionId;
    private String userId;
    private String username;
    private int position;      // character position
    private int length;        // for DELETE/REPLACE: number of chars affected
    private String text;       // for INSERT/REPLACE: new text
    private int lineNumber;    // line-level info for mutex
    private long timestamp;

    public EditOperation() {
        this.timestamp = System.currentTimeMillis();
    }

    // Getters and Setters
    public OpType getType() { return type; }
    public void setType(OpType type) { this.type = type; }

    public long getSessionId() { return sessionId; }
    public void setSessionId(long sessionId) { this.sessionId = sessionId; }

    public String getUserId() { return userId; }
    public void setUserId(String userId) { this.userId = userId; }

    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }

    public int getPosition() { return position; }
    public void setPosition(int position) { this.position = position; }

    public int getLength() { return length; }
    public void setLength(int length) { this.length = length; }

    public String getText() { return text; }
    public void setText(String text) { this.text = text; }

    public int getLineNumber() { return lineNumber; }
    public void setLineNumber(int lineNumber) { this.lineNumber = lineNumber; }

    public long getTimestamp() { return timestamp; }
    public void setTimestamp(long timestamp) { this.timestamp = timestamp; }
}
