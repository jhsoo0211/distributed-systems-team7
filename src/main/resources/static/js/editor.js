/**
 * Shared Editor - Main Editor Logic
 * Real-time collaborative text editing with WebSocket (STOMP)
 *
 * Requirements coverage:
 *   1.1 클라이언트 접속/로그인
 *   1.2 클라이언트 종료 시 접속 해제
 *   1.3 접속/해제 정보 타 클라이언트에 통보
 *   2.1 텍스트 추가  /  2.2 텍스트 삭제  /  2.3 기 작성 텍스트 수정
 *   2.4 실시간 결과 공유
 *   3.1 여러 세션 저장/로드
 *   3.2 Late-comer 동기화
 *   3.3 동시성 지원 (Ricart-Agrawala + Lamport clock)
 *   3.4 편집 과정 공유 (OT-style position transform)
 *
 * 원격 커서 드리프트 수정 3-Patch:
 *   [P1] applyRemoteEdit 끝에 sendCursorImmediate() 호출
 *        → 내 커서가 OT로 이동했으면 새 위치를 다른 사람들에게 즉시 전파
 *   [P2] adjustRemoteCursorsForLocalEdit() 추가
 *        → 내가 로컬 편집할 때, 내 remoteCursorData의 타 사용자 커서를
 *          내가 먼저 OT 보정 (상대 /cursor가 늦게 도착해도 흔들림 없음)
 *   [P3] /cursor 메시지에 version 포함 + stale version 가드
 *        → 상대가 내 최신 편집을 모르는 상태로 보낸 /cursor는 위치 적용 보류
 *
 * 분산시스템 논리 점검 후 추가 수정:
 *   [P4] receivedReplies Set 실사용
 *        → handleReply에서 sender-level dedup 수행
 *        → 중복 REPLY에 의한 premature CS 진입 차단 (mutual exclusion 강화)
 *   [R1] applyRemoteEdit 내부 OT 3-way 분류를 교재 용어로 명시
 *        (Editor / Observer / Third-party cursor)
 */

// ========== 잘못된 접속 방법 감지 ==========
if (window.location.protocol === 'file:') {
    document.body.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column;
                    font-family:Inter,sans-serif;background:#0f0f23;color:#e2e8f0;gap:20px;padding:20px;text-align:center;">
            <div style="font-size:56px;">⚠️</div>
            <h2 style="margin:0;color:#f59e0b;font-size:22px;">HTML 파일을 직접 열면 작동하지 않습니다</h2>
            <p style="color:#94a3b8;max-width:440px;line-height:1.7;">
                Spring Boot 서버를 먼저 실행한 후,<br>
                브라우저 주소창에 아래 주소를 입력하세요.
            </p>
            <a href="http://localhost:8080" style="color:white;font-size:18px;font-weight:600;text-decoration:none;
               background:#6366f1;padding:14px 36px;border-radius:10px;">
                🚀 http://localhost:8080 열기
            </a>
            <div style="background:#1a1a2e;border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:16px 24px;">
                <p style="color:#64748b;font-size:13px;margin-bottom:8px;">서버 실행 방법:</p>
                <code style="color:#4ECDC4;font-size:13px;">.\\gradlew.bat bootRun</code>
            </div>
        </div>
    `;
    throw new Error('file:// protocol not supported. Use http://localhost:8080');
}

// ========== Global State ==========
let currentUser         = null;
let stompClient         = null;
let currentSessionId    = null;
let isConnected         = false;
let saveTimeout         = null;
let lastContent         = '';
let subscriptions       = {};
let cursorThrottleTimer = null;
let lockUpdateTimer     = null;

// Ricart-Agrawala
let lamportClock    = 0;
let requestingCS    = false;
let insideCS        = false;
let myRequestTs     = null;
let replyCount      = 0;
let receivedReplies = new Set();
let sessionPeers    = new Set();
let deferredReplies = [];
let currentLockedLine = -1;
let pendingLine       = -1;

let currentLocks = [];

// IME
let isComposing        = false;
let pendingRemoteEdits = [];

// Version (3.2 latecomer + P3 stale guard)
let docVersion = 0;

// Remote cursors
const remoteCursors    = {};  // username → DOM el
const remoteCursorData = {};  // username → { username, color, line, col, position, version, editTs, timestamp }

const textarea      = document.getElementById('editor-textarea');
const lineNumbersEl = document.getElementById('lineNumbers');


// ========== Cursor Mirror ==========
let cursorMirror = null;

function createCursorMirror() {
    if (cursorMirror) return;
    cursorMirror = document.createElement('div');
    cursorMirror.style.cssText = [
        'position:fixed', 'top:-9999px', 'left:-9999px',
        'visibility:hidden', 'white-space:pre',
        'font-family:"JetBrains Mono","Fira Code",Consolas,monospace',
        'font-size:14px', 'line-height:1.6',
        'padding:0', 'tab-size:4', 'pointer-events:none'
    ].join(';');
    document.body.appendChild(cursorMirror);
}

function measureTextWidth(text) {
    if (!cursorMirror) createCursorMirror();
    const cs = window.getComputedStyle(textarea);
    cursorMirror.style.fontFamily    = cs.fontFamily;
    cursorMirror.style.fontSize      = cs.fontSize;
    cursorMirror.style.lineHeight    = cs.lineHeight;
    cursorMirror.style.tabSize       = cs.tabSize || '4';
    cursorMirror.style.letterSpacing = cs.letterSpacing;
    cursorMirror.textContent         = text;
    return cursorMirror.offsetWidth;
}

function getCaretPixelPosition(ta, position) {
    const cs         = window.getComputedStyle(ta);
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    const paddingTop = parseFloat(cs.paddingTop)  || 16;
    const paddingLeft= parseFloat(cs.paddingLeft) || 20;

    const before   = ta.value.substring(0, position);
    const lines    = before.split('\n');
    const lineIdx  = lines.length - 1;
    const lastLine = lines[lineIdx];
    const textW    = measureTextWidth(lastLine || '');

    return {
        top  : lineIdx * lineHeight + paddingTop  - ta.scrollTop,
        left : textW                + paddingLeft - ta.scrollLeft,
        line : lineIdx + 1,
        col  : lastLine.length + 1
    };
}

function getCaretPixelByLineCol(line, col) {
    const cs         = window.getComputedStyle(textarea);
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    const paddingTop = parseFloat(cs.paddingTop)  || 16;
    const paddingLeft= parseFloat(cs.paddingLeft) || 20;

    const lines = textarea.value.split('\n');
    const idx   = Math.min(Math.max(line - 1, 0), Math.max(lines.length - 1, 0));
    const target= lines[idx] || '';
    const upTo  = target.substring(0, Math.min(col - 1, target.length));
    const textW = measureTextWidth(upTo);

    return {
        top : idx * lineHeight + paddingTop  - textarea.scrollTop,
        left: textW            + paddingLeft - textarea.scrollLeft,
        lineHeight
    };
}


// ========== Initialization ==========
(function init() {
    const userData = sessionStorage.getItem('user');
    if (!userData) { window.location.href = 'index.html'; return; }

    try {
        currentUser = JSON.parse(userData);
    } catch (e) {
        sessionStorage.removeItem('user');
        window.location.href = 'index.html';
        return;
    }

    document.getElementById('myUsername').textContent = currentUser.username;
    document.getElementById('myRole').textContent     = currentUser.role;
    const avatar = document.getElementById('myAvatar');
    avatar.textContent      = currentUser.username.charAt(0).toUpperCase();
    avatar.style.background = currentUser.color || '#6366f1';

    if (currentUser.role === 'ADMIN') {
        document.getElementById('adminBtn').style.display = 'block';
    }

    createCursorMirror();
    connectWebSocket();
    loadSessions();
    loadOnlineUsers();
    setInterval(loadOnlineUsers, 5000);
    setInterval(loadSessions, 5000);
})();


// ========== Toast ==========
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons = { success: '✅', info: 'ℹ️', warning: '⚠️', error: '❌' };
    toast.innerHTML = `<span class="toast-icon">${icons[type] || 'ℹ️'}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}


// ========== WebSocket ==========
function connectWebSocket() {
    const socket = new SockJS('/ws');
    stompClient = Stomp.over(socket);
    stompClient.debug = null;
    stompClient.connect({}, onWsConnected, onWsError);
}

function onWsConnected() {
    isConnected = true;
    updateConnectionStatus(true);
    showToast('서버에 연결되었습니다.', 'success');

    // 비정상 종료 시 서버가 정리할 수 있도록 websocket presence 등록
    if (currentUser && currentUser.username) {
        stompClient.send('/app/presence/register', {},
            JSON.stringify({ username: currentUser.username }));
    }

    stompClient.subscribe('/topic/notifications', (msg) => {
        handleNotification(JSON.parse(msg.body));
    });

    loadSessions();
    loadOnlineUsers();

    if (currentSessionId) {
        subscribeToSession(currentSessionId);
        stompClient.send('/app/session/' + currentSessionId + '/join', {},
            JSON.stringify({ username: currentUser.username, color: currentUser.color }));
    }
}

function onWsError() {
    isConnected = false;
    updateConnectionStatus(false);
    showToast('연결 끊김. 재연결 중...', 'error');
    setTimeout(connectWebSocket, 3000);
}

function updateConnectionStatus(connected) {
    const el = document.getElementById('connectionStatus');
    if (el) el.textContent = connected ? '🟢 연결됨' : '🔴 연결 끊김';
}

function handleNotification(data) {
    if (data.type === 'USER_JOINED' && data.username !== currentUser.username) {
        showToast(`${data.username}님이 접속했습니다.`, 'info');
        loadOnlineUsers();
    } else if (data.type === 'USER_LEFT') {
        showToast(`${data.username}님이 나갔습니다.`, 'info');
        loadOnlineUsers();
    } else if (data.type === 'SESSION_CHANGED') {
        loadSessions();
        if (data.action === 'CREATED') {
            showToast('새 문서가 추가되었습니다: ' + (data.title || ''), 'info');
        } else if (data.action === 'DELETED') {
            if (currentSessionId && data.sessionId == currentSessionId) {
                currentSessionId = null;
                document.getElementById('noSession').style.display = 'flex';
                document.getElementById('editorArea').style.display = 'none';
                showToast('현재 문서가 삭제되었습니다.', 'warning');
            } else {
                showToast('문서가 삭제되었습니다.', 'info');
            }
        }
    }
}


// ========== Sessions ==========
async function loadSessions() {
    try {
        const res = await fetch('/api/sessions');
        if (!res.ok) return;
        renderSessionList(await res.json());
    } catch (e) { console.error('[loadSessions]', e); }
}

function renderSessionList(sessions) {
    const list = document.getElementById('sessionList');
    list.innerHTML = '';
    sessions.forEach(s => {
        const li = document.createElement('li');
        li.className = 'session-item' + (s.id === currentSessionId ? ' active' : '');
        li.innerHTML = `<span class="session-icon">📄</span>
                        <span class="session-name">${escapeHtml(s.title)}</span>`;
        li.addEventListener('click', () => openSession(s.id));
        list.appendChild(li);
    });
}

async function openSession(sessionId) {
    if (currentSessionId && stompClient && isConnected) {
        stompClient.send('/app/session/' + currentSessionId + '/leave', {},
            JSON.stringify({ username: currentUser.username }));
        unsubscribeSession();
    }
    clearRemoteCursors();
    document.getElementById('lockOverlays').innerHTML  = '';
    document.getElementById('activeEditors').innerHTML = '';

    currentLocks        = [];
    currentLockedLine   = -1;
    pendingLine         = -1;
    requestingCS        = false;
    insideCS            = false;
    myRequestTs         = null;
    replyCount          = 0;
    receivedReplies     = new Set();
    deferredReplies     = [];
    sessionPeers        = new Set();
    pendingRemoteEdits  = [];
    docVersion          = 0;

    currentSessionId = sessionId;

    try {
        const res = await fetch('/api/sessions/' + sessionId);
        if (!res.ok) {
            showToast('세션 로드 실패 (' + res.status + ')', 'error');
            currentSessionId = null;
            return;
        }
        const session = await res.json();

        document.getElementById('noSession').style.display  = 'none';
        document.getElementById('editorArea').style.display = 'flex';
        document.getElementById('sessionTitleInput').value  = session.title || '';

        textarea.value = session.content || '';
        lastContent    = textarea.value;
        updateLineNumbers();
        updateCursorPosition();
        updateCharCount();

        if (stompClient && isConnected) {
            subscribeToSession(sessionId);
            stompClient.send('/app/session/' + sessionId + '/join', {},
                JSON.stringify({ username: currentUser.username, color: currentUser.color }));
        }

        loadSessions();
    } catch (e) {
        console.error('[openSession]', e);
        showToast('세션을 열 수 없습니다.', 'error');
        currentSessionId = null;
    }
}

function subscribeToSession(sessionId) {
    if (!stompClient || !isConnected) return;
    unsubscribeSession();

    subscriptions.edit = stompClient.subscribe(
        '/topic/session/' + sessionId + '/edit', (msg) => handleRemoteEdit(JSON.parse(msg.body)));
    subscriptions.cursor = stompClient.subscribe(
        '/topic/session/' + sessionId + '/cursor', (msg) => handleRemoteCursor(JSON.parse(msg.body)));
    subscriptions.users = stompClient.subscribe(
        '/topic/session/' + sessionId + '/users', (msg) => handleSessionUsers(JSON.parse(msg.body)));
    subscriptions.sync = stompClient.subscribe(
        '/topic/session/' + sessionId + '/sync', (msg) => handleSync(JSON.parse(msg.body)));
    subscriptions.mutex = stompClient.subscribe(
        '/topic/session/' + sessionId + '/mutex', (msg) => handleMutexMessage(JSON.parse(msg.body)));
}

function unsubscribeSession() {
    Object.values(subscriptions).forEach(sub => { try { sub.unsubscribe(); } catch(_) {} });
    subscriptions = {};
}


// ========== 실시간 편집 이벤트 ==========

textarea.addEventListener('compositionstart', () => { isComposing = true; });
textarea.addEventListener('compositionend',   () => {
    isComposing = false;
    // [P2] 조합 완료 시에도 로컬 편집 OT 보정 수행
    adjustRemoteCursorsForLocalEdit();
    broadcastEditAndCursor();
    lastContent = textarea.value;
    drainPendingRemoteEdits();
});

textarea.addEventListener('input', (e) => {
    // ════════════════════════════════════════════════════════════════
    // [P2] 핵심 패치: 내가 로컬 편집할 때 내 remoteCursorData의 다른
    //      사용자 커서 position/line/col을 OT로 보정한다.
    //
    //   이 로직이 없으면:
    //     - 내가 타이핑해서 textarea.value는 변했는데
    //     - 다른 사용자가 보낸 /cursor는 옛 content 기준의 line/col
    //     - 내가 바뀐 textarea 위에 옛 좌표를 그리면 → 위치 드리프트
    //
    //   broadcast보다 먼저 원격 커서를 선제적으로 보정해놓아야
    //   렌더 타이밍 race를 피할 수 있으므로 맨 앞에 배치.
    // ════════════════════════════════════════════════════════════════
    adjustRemoteCursorsForLocalEdit();

    if (isComposing || e.isComposing) {
        lastContent = textarea.value;
        updateLineNumbers();
        updateCharCount();
        updateCursorPosition();
        return;
    }

    broadcastEditAndCursor();
    lastContent = textarea.value;
    updateLineNumbers();
    updateCharCount();
    updateCursorPosition();
    throttledLineLockUpdate();

    clearTimeout(saveTimeout);
    updateSaveStatus('saving');
    saveTimeout = setTimeout(saveContent, 3000);
});

/**
 * [P2] 로컬 편집(내 타이핑) 발생 시 내 remoteCursorData의 타 사용자 커서들을
 *      OT transform으로 보정.
 *
 *   oldContent = lastContent (내 textarea 직전 상태)
 *   newContent = textarea.value (브라우저가 방금 업데이트한 현재 상태)
 *
 *   변경 구간 [editStart, diffOldEnd)에 대해 delta만큼 바뀜 →
 *   각 원격 커서의 position을 transformPosition으로 변환 →
 *   새 content 기준 line/col 재계산.
 */
function adjustRemoteCursorsForLocalEdit() {
    const oldContent = lastContent;
    const newContent = textarea.value;
    if (oldContent === newContent) return;
    if (Object.keys(remoteCursorData).length === 0) return;

    // 내 커서 기준 역방향 스캔 먼저 → 반복 문자/동일 문자 삽입 시 diff 모호성 제거
    // 예: "Hello" → "HHello"에서 단순 diff는 editStart=1이라고 오판하여 원격 커서가
    //     한 칸 왼쪽으로 고정됨. caretPos 경계를 두면 editStart=0 (실제 삽입 위치) 확보.
    const caretPos = textarea.selectionStart;

    let diffOldEnd = oldContent.length;
    let diffNewEnd = newContent.length;
    while (diffOldEnd > 0 && diffNewEnd > caretPos
           && oldContent[diffOldEnd - 1] === newContent[diffNewEnd - 1]) {
        diffOldEnd--; diffNewEnd--;
    }

    let editStart = 0;
    while (editStart < diffOldEnd && editStart < diffNewEnd
           && oldContent[editStart] === newContent[editStart]) {
        editStart++;
    }

    const delta = newContent.length - oldContent.length;
    if (delta === 0 && editStart === diffOldEnd) return;

    Object.values(remoteCursorData).forEach(u => {
        if (u.username === currentUser.username) return;

        if (u.position == null) {
            u.position = lineColToPosition(oldContent, u.line || 1, u.col || 1);
        }
        u.position = transformPosition(u.position, editStart, diffOldEnd, delta);
        u.position = Math.max(0, Math.min(u.position, newContent.length));

        const before = newContent.substring(0, u.position);
        const ls = before.split('\n');
        u.line = ls.length;
        u.col  = ls[ls.length - 1].length + 1;
    });

    Object.keys(remoteCursorData).forEach(renderRemoteCursorFromData);
    renderLockOverlays();
}

function broadcastEditAndCursor() {
    if (!stompClient || !isConnected || !currentSessionId) return;
    docVersion++;
    stompClient.send('/app/session/' + currentSessionId + '/edit', {},
        JSON.stringify({
            type     : 'EDIT',
            username : currentUser.username,
            color    : currentUser.color,
            content  : textarea.value,
            position : textarea.selectionStart,
            version  : docVersion,
            timestamp: Date.now()
        }));
    sendCursorImmediate();
}

textarea.addEventListener('keyup',  () => {
    updateCursorPosition();
    sendCursorThrottled();
    throttledLineLockUpdate();
});
textarea.addEventListener('click',  () => {
    updateCursorPosition();
    sendCursorImmediate();
    throttledLineLockUpdate();
});
textarea.addEventListener('select', () => { sendCursorImmediate(); });

textarea.addEventListener('scroll', () => {
    lineNumbersEl.scrollTop = textarea.scrollTop;
    Object.keys(remoteCursorData).forEach(renderRemoteCursorFromData);
    if (currentLocks.length > 0) renderLockOverlays();
});

textarea.addEventListener('focus', throttledLineLockUpdate);
textarea.addEventListener('blur',  releaseLineLock);


// ========== 커서 전송 ==========
function sendCursorImmediate() {
    if (!stompClient || !isConnected || !currentSessionId) return;
    const pos   = textarea.selectionStart;
    const caret = getCaretPixelPosition(textarea, pos);
    stompClient.send('/app/session/' + currentSessionId + '/cursor', {},
        JSON.stringify({
            username : currentUser.username,
            color    : currentUser.color,
            line     : caret.line,
            col      : caret.col,
            position : pos,
            version  : docVersion,       // [P3] 내 현재 문서 버전 동봉
            timestamp: Date.now()
        }));
}

function sendCursorThrottled() {
    if (cursorThrottleTimer) return;
    cursorThrottleTimer = setTimeout(() => {
        sendCursorImmediate();
        cursorThrottleTimer = null;
    }, 50);
}


// ========== 원격 편집 수신 ==========
function handleRemoteEdit(data) {
    if (data.type === 'SAVE_CONFIRMED') {
        updateSaveStatus('saved');
        return;
    }
    if (!data.username || data.username === currentUser.username) return;

    if (isComposing) {
        pendingRemoteEdits.push(data);
        return;
    }
    applyRemoteEdit(data);
}

function drainPendingRemoteEdits() {
    const queue = pendingRemoteEdits;
    pendingRemoteEdits = [];
    queue.forEach(applyRemoteEdit);
}

function applyRemoteEdit(data) {
    const oldContent = textarea.value;
    const newContent = data.content || '';
    if (oldContent === newContent) return;

    if (data.version) docVersion = Math.max(docVersion, data.version);

    // ══════════════════════════════════════════════════════════════════
    // OT (Operational Transformation) 핵심 3-way 커서 분류
    // ──────────────────────────────────────────────────────────────────
    // 분산시스템 교재 OT 이론에 따라 원격 편집 수신 시 커서를 3가지로
    // 분류하여 각각 다른 규칙으로 처리한다:
    //
    //   (1) Editor's cursor  (편집자 본인, data.username)
    //        → 편집자가 /edit 패킷의 position 필드로 ground truth 제공
    //        → 수신자는 data.position을 그대로 신뢰, transform하지 않음
    //
    //   (2) Observer's cursor (나 = 수신자 본인)
    //        → textarea.selectionStart/End가 ground truth
    //        → transformPosition으로 보정
    //
    //   (3) Third-party cursor (나도 편집자도 아닌 제3자)
    //        → transformPosition으로 (2)와 동일 규칙 적용
    //
    // 이 분류를 지키지 않으면 커서 드리프트 / race condition 발생.
    // ══════════════════════════════════════════════════════════════════

    // 편집자의 caretPos 기준 역방향 스캔 → 동일 문자 반복 시 diff 모호성 제거
    // data.position이 편집자의 캐럿(편집 지점)이므로 이를 경계로 뒤에서부터 좁혀 옴
    const caretPos = (data.position != null)
        ? Math.max(0, Math.min(data.position, newContent.length))
        : newContent.length;

    let diffOldEnd = oldContent.length;
    let diffNewEnd = newContent.length;
    while (diffOldEnd > 0 && diffNewEnd > caretPos
           && oldContent[diffOldEnd - 1] === newContent[diffNewEnd - 1]) {
        diffOldEnd--; diffNewEnd--;
    }

    let editStart = 0;
    while (editStart < diffOldEnd && editStart < diffNewEnd
           && oldContent[editStart] === newContent[editStart]) {
        editStart++;
    }

    const delta = newContent.length - oldContent.length;

    // ── (2) Observer's cursor: 나 자신의 커서 OT 보정 ──
    // textarea.selectionStart/End만 사용. remoteCursorData와 완전 분리.
    const prevStart = textarea.selectionStart;
    const prevEnd   = textarea.selectionEnd;
    const myStart = transformPosition(prevStart, editStart, diffOldEnd, delta);
    const myEnd   = transformPosition(prevEnd,   editStart, diffOldEnd, delta);
    textarea.value = newContent;
    textarea.selectionStart = myStart;
    textarea.selectionEnd   = myEnd;
    lastContent = newContent;

    // ── (3) Third-party cursors: 편집자도 나도 아닌 peer들의 커서 OT 보정 ──
    Object.values(remoteCursorData).forEach(u => {
        if (u.username === data.username)        return;  // (1)은 아래에서 별도
        if (u.username === currentUser.username) return;  // (2)는 위에서 처리

        if (u.position == null) {
            u.position = lineColToPosition(oldContent, u.line || 1, u.col || 1);
        }
        u.position = transformPosition(u.position, editStart, diffOldEnd, delta);
        u.position = Math.max(0, Math.min(u.position, newContent.length));

        const before = newContent.substring(0, u.position);
        const ls = before.split('\n');
        u.line = ls.length;
        u.col  = ls[ls.length - 1].length + 1;
    });

    // ── (1) Editor's cursor: data.position이 ground truth, transform 안 함 ──
    const editorPos = (data.position != null)
        ? Math.max(0, Math.min(data.position, newContent.length))
        : diffNewEnd;

    if (!remoteCursorData[data.username]) {
        remoteCursorData[data.username] = {
            username: data.username,
            color   : data.color || '#ff0000'
        };
    }
    const editorCursor = remoteCursorData[data.username];
    editorCursor.position = editorPos;
    editorCursor.editTs   = data.timestamp || Date.now();
    editorCursor.version  = data.version  || editorCursor.version || 0;
    const ebefore = newContent.substring(0, editorPos);
    const els = ebefore.split('\n');
    editorCursor.line = els.length;
    editorCursor.col  = els[els.length - 1].length + 1;

    // ── 편집자의 락 줄 번호도 편집자의 새 커서 줄로 동기화 ──
    currentLocks.forEach(lock => {
        if (lock.username === data.username) lock.line = editorCursor.line;
    });

    updateLineNumbers();
    updateCharCount();
    updateCursorPosition();  // 원격 편집으로 내 커서가 OT된 경우 상태바도 갱신
    Object.keys(remoteCursorData).forEach(renderRemoteCursorFromData);
    renderLockOverlays();

    // ════════════════════════════════════════════════════════════════
    // [P1] 핵심 패치: 내 커서가 OT로 실제 이동했다면 새 위치를 다른
    //      사람들에게 즉시 broadcast. 이게 있어야 다른 사람들이 내 커서
    //      좌표를 최신화할 수 있음.
    // ════════════════════════════════════════════════════════════════
    if (myStart !== prevStart || myEnd !== prevEnd) {
        sendCursorImmediate();
    }
}

function transformPosition(pos, editStart, diffOldEnd, delta) {
    if (pos <= editStart)  return pos;
    if (pos >= diffOldEnd) return pos + delta;
    return editStart;
}

function lineColToPosition(content, line, col) {
    const lines = content.split('\n');
    let pos = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) {
        pos += lines[i].length + 1;
    }
    pos += Math.min(col - 1, (lines[line - 1] || '').length);
    return pos;
}


// ========== 원격 커서 수신 ==========
function handleRemoteCursor(data) {
    if (!data.username || data.username === currentUser.username) return;

    const existing = remoteCursorData[data.username];

    // /edit에서 이미 더 최신 위치로 보정된 경우, 과거 /cursor 패킷 무시
    if (existing && existing.editTs && data.timestamp && data.timestamp < existing.editTs) {
        return;
    }

    // ════════════════════════════════════════════════════════════════
    // [P3] Stale version 가드:
    //   상대가 보낸 /cursor의 version이 내 docVersion보다 낮다 =
    //   상대는 내가 이미 본 변경을 아직 모르는 상태에서 좌표를 보낸 것.
    //   이 line/col을 내 textarea(더 최신 상태)에 그대로 적용하면 틀어짐.
    //   → 위치는 기존 값(내가 OT로 이미 보정해둔 값)을 유지하고
    //     color 같은 메타 정보만 갱신.
    // ════════════════════════════════════════════════════════════════
    const staleVersion = data.version != null && data.version < docVersion;

    if (staleVersion) {
        remoteCursorData[data.username] = Object.assign({}, existing, {
            color   : data.color || existing.color,
            username: data.username
            // position/line/col 유지
        });
    } else {
        remoteCursorData[data.username] = Object.assign({}, existing || {}, data, {
            editTs: existing ? existing.editTs : undefined
        });
    }

    renderRemoteCursorFromData(data.username);

}

function renderRemoteCursorFromData(username) {
    const data = remoteCursorData[username];
    if (!data) return;

    let el = remoteCursors[username];
    if (!el) {
        el = document.createElement('div');
        el.className = 'remote-cursor-container';
        el.innerHTML = `<div class="remote-cursor-bar"></div>
                        <div class="remote-cursor-label">${escapeHtml(data.username)}</div>`;
        document.getElementById('remoteCursors').appendChild(el);
        remoteCursors[username] = el;
    }

    const line = data.line || 1;
    const col  = data.col  || 1;
    const pos  = getCaretPixelByLineCol(line, col);

    el.style.cssText = `position:absolute;top:${pos.top}px;left:${pos.left}px;
                        pointer-events:none;z-index:10;
                        transition:top 0.06s ease,left 0.06s ease;`;

    const bar = el.querySelector('.remote-cursor-bar');
    bar.style.cssText = `width:2px;height:${pos.lineHeight}px;background:${data.color};
                         border-radius:1px;animation:blink 1.2s infinite;`;

    const label = el.querySelector('.remote-cursor-label');
    label.style.cssText = `position:absolute;top:-18px;left:0;font-size:10px;
                           padding:1px 6px;border-radius:3px;color:white;white-space:nowrap;
                           background:${data.color};font-family:'Inter',sans-serif;
                           font-weight:600;box-shadow:0 1px 4px rgba(0,0,0,0.3);`;
}

function removeRemoteCursor(username) {
    const el = remoteCursors[username];
    if (el) { el.remove(); delete remoteCursors[username]; }
    delete remoteCursorData[username];
    currentLocks = currentLocks.filter(l => l.username !== username);
    renderLockOverlays();
}

function clearRemoteCursors() {
    Object.keys(remoteCursors).forEach(u => { if (remoteCursors[u]) remoteCursors[u].remove(); });
    for (const k in remoteCursors)    delete remoteCursors[k];
    for (const k in remoteCursorData) delete remoteCursorData[k];
}


// ========== 세션 유저 목록 ==========
function handleSessionUsers(data) {
    if (data.type === 'SESSION_USERS') {
        const users = data.users || [];
        renderActiveEditors(users);

        const newPeers = new Set(
            users.map(u => u.username).filter(u => u !== currentUser.username)
        );
        deferredReplies = deferredReplies.filter(p => newPeers.has(p));

        // [P4-bugfix] peer가 나갔으면 그 peer에게 받은 REPLY 기록도 제거.
        //   → replyCount가 sessionPeers.size와 동기화되지 않으면
        //     premature enterCS 위험 (mutual exclusion 깨짐)
        const filteredReplies = new Set();
        receivedReplies.forEach(p => { if (newPeers.has(p)) filteredReplies.add(p); });
        receivedReplies = filteredReplies;
        replyCount = receivedReplies.size;

        sessionPeers = newPeers;

        if (requestingCS && replyCount >= sessionPeers.size) enterCS();
    } else if (data.type === 'SESSION_USER_JOINED') {
        showToast(data.username + '님이 문서에 참가했습니다.', 'info');
    } else if (data.type === 'SESSION_USER_LEFT') {
        showToast(data.username + '님이 문서에서 나갔습니다.', 'info');
        removeRemoteCursor(data.username);
        sessionPeers.delete(data.username);
        receivedReplies.delete(data.username);
        // [P4-bugfix] replyCount는 handleReply에서만 갱신되므로 여기서 동기화
        replyCount = receivedReplies.size;
        if (requestingCS && replyCount >= sessionPeers.size) enterCS();
    }
}


// ========== Late-comer 동기화 ==========
function handleSync(data) {
    if (data.type !== 'SYNC' || data.targetUsername !== currentUser.username) return;

    textarea.value = data.content || '';
    lastContent    = textarea.value;
    docVersion     = data.version || 0;

    if (data.title) document.getElementById('sessionTitleInput').value = data.title;

    if (Array.isArray(data.locks)) {
        currentLocks = data.locks.map(l => ({
            username: l.username,
            color   : l.color,
            line    : l.line || l.lineStart || 1,
            state   : 'HELD'
        }));
        renderLockOverlays();
    }

    updateLineNumbers();
    updateCharCount();
}


// ==================================================================
// ========== Ricart-Agrawala (요구사항 3.3) ==========
// ==================================================================
function tick() { return ++lamportClock; }

function updateClock(receivedClock) {
    if (typeof receivedClock === 'number') {
        lamportClock = Math.max(lamportClock, receivedClock) + 1;
    } else {
        lamportClock++;
    }
}

function compareTs(a, b) {
    if (a.clock !== b.clock) return a.clock - b.clock;
    return a.username < b.username ? -1 : (a.username > b.username ? 1 : 0);
}

function broadcastMutex(msg) {
    if (!stompClient || !isConnected || !currentSessionId) return;
    stompClient.send('/app/session/' + currentSessionId + '/mutex/broadcast', {},
        JSON.stringify(msg));
}

function requestCS(line) {
    const clk = tick();
    myRequestTs  = { clock: clk, username: currentUser.username, line };
    requestingCS = true;
    replyCount   = 0;
    receivedReplies.clear();
    pendingLine  = line;

    addOrUpdateLocalLock('PENDING', line);
    updateLockStatus('⏳ 요청 중 (줄 ' + line + ')');

    broadcastMutex({
        type : 'REQUEST',
        from : currentUser.username,
        color: currentUser.color,
        clock: clk,
        line
    });

    if (sessionPeers.size === 0) enterCS();
}

function enterCS() {
    if (!requestingCS) return;
    requestingCS = false;
    insideCS     = true;
    currentLockedLine = pendingLine;
    pendingLine = -1;

    addOrUpdateLocalLock('HELD', currentLockedLine);
    updateLockStatus('🔒 편집 중 (줄 ' + currentLockedLine + ')');

    broadcastMutex({
        type : 'HELD',
        from : currentUser.username,
        color: currentUser.color,
        clock: tick(),
        line : currentLockedLine
    });
}

function exitCS() {
    if (!insideCS && !requestingCS) return;

    const releasedLine = insideCS ? currentLockedLine : pendingLine;
    insideCS          = false;
    requestingCS      = false;
    currentLockedLine = -1;
    pendingLine       = -1;
    myRequestTs       = null;
    receivedReplies.clear();

    currentLocks = currentLocks.filter(l => l.username !== currentUser.username);
    renderLockOverlays();
    updateLockStatus('🔓 잠금 없음');

    const toReply = deferredReplies.slice();
    deferredReplies = [];
    toReply.forEach(peer => {
        broadcastMutex({
            type : 'REPLY',
            from : currentUser.username,
            to   : peer,
            clock: tick()
        });
    });

    broadcastMutex({
        type : 'RELEASE',
        from : currentUser.username,
        clock: tick(),
        line : releasedLine
    });
}

function handleMutexMessage(data) {
    updateClock(data.clock);

    if (data.type === 'REQUEST') {
        if (data.from === currentUser.username) return;
        handleRequest(data);
    }
    else if (data.type === 'REPLY') {
        if (data.to !== currentUser.username) return;
        handleReply(data);
    }
    else if (data.type === 'HELD') {
        if (data.from === currentUser.username) return;
        upsertRemoteLock(data.from, data.color, data.line, 'HELD');
        renderLockOverlays();
    }
    else if (data.type === 'RELEASE') {
        if (data.from === currentUser.username) return;
        currentLocks = currentLocks.filter(l => l.username !== data.from);
        renderLockOverlays();
    }
    else if (data.type === 'LOCK_STATE') {
        currentLocks = (data.locks || []).map(l => ({
            username: l.username,
            color   : l.color,
            line    : l.line || l.lineStart || 1,
            state   : 'HELD'
        }));
        renderLockOverlays();
    }
}

function handleRequest(data) {
    const theirTs = { clock: data.clock, username: data.from };
    const sameLine = (insideCS && currentLockedLine === data.line)
                  || (requestingCS && pendingLine === data.line);

    let shouldDefer = false;
    if (sameLine) {
        if (insideCS) {
            shouldDefer = true;
        } else if (requestingCS && myRequestTs) {
            shouldDefer = compareTs(myRequestTs, theirTs) < 0;
        }
    }

    if (shouldDefer) {
        if (!deferredReplies.includes(data.from)) deferredReplies.push(data.from);
    } else {
        broadcastMutex({
            type : 'REPLY',
            from : currentUser.username,
            to   : data.from,
            clock: tick()
        });
    }
}

function handleReply(data) {
    if (!requestingCS) return;
    if (receivedReplies.has(data.from)) return;
    receivedReplies.add(data.from);
    replyCount = receivedReplies.size;
    if (replyCount >= sessionPeers.size) enterCS();
}

function throttledLineLockUpdate() {
    if (lockUpdateTimer) return;
    lockUpdateTimer = setTimeout(() => {
        lockUpdateTimer = null;
        doLineLockUpdate();
    }, 80);
}

function doLineLockUpdate() {
    if (!stompClient || !isConnected || !currentSessionId) return;
    const line = getCurrentLine();

    if (insideCS) {
        if (line === currentLockedLine) return;
        exitCS();
        requestCS(line);
    } else if (requestingCS) {
        if (line === pendingLine) return;
        exitCS();
        requestCS(line);
    } else {
        requestCS(line);
    }
}

function releaseLineLock() {
    if (insideCS || requestingCS) exitCS();
}

function getCurrentLine() {
    return textarea.value.substring(0, textarea.selectionStart).split('\n').length;
}

function addOrUpdateLocalLock(state, line) {
    const mine = currentLocks.find(l => l.username === currentUser.username);
    if (mine) {
        mine.state = state;
        mine.line  = line;
    } else {
        currentLocks.push({
            username: currentUser.username,
            color   : currentUser.color || '#6366f1',
            line,
            state
        });
    }
    renderLockOverlays();
}

function upsertRemoteLock(username, color, line, state) {
    const existing = currentLocks.find(l => l.username === username);
    if (existing) {
        existing.line  = line;
        existing.state = state;
        existing.color = color || existing.color;
    } else {
        currentLocks.push({ username, color: color || '#ff0000', line, state });
    }
}


// ========== 락 오버레이 ==========
function renderLockOverlays() {
    const container = document.getElementById('lockOverlays');
    container.innerHTML = '';

    const lineNums   = lineNumbersEl.querySelectorAll('.line-num');
    const cs         = window.getComputedStyle(textarea);
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    const paddingTop = parseFloat(cs.paddingTop)  || 16;

    lineNums.forEach(ln => {
        ln.classList.remove('locked');
        ln.style.borderLeft = '';
    });

    currentLocks.forEach(lock => {
        const isMine  = lock.username === currentUser.username;
        const line    = lock.line;
        const pending = lock.state === 'PENDING';

        if (lineNums[line - 1]) {
            lineNums[line - 1].classList.add('locked');
            lineNums[line - 1].style.borderLeft =
                `3px ${pending ? 'dashed' : 'solid'} ${lock.color}`;
        }

        const overlay = document.createElement('div');
        const top = (line - 1) * lineHeight + paddingTop - textarea.scrollTop;

        const opacity = isMine ? (pending ? 0.08 : 0.20) : 0.12;
        const border  = `3px ${pending ? 'dashed' : 'solid'} ${lock.color}`;

        overlay.style.cssText =
            `position:absolute;top:${top}px;left:0;right:0;` +
            `height:${lineHeight}px;background:${lock.color};` +
            `opacity:${opacity};border-left:${border};` +
            `pointer-events:none;`;

        overlay.title = isMine
            ? (pending ? '요청 중...' : '내가 편집 중')
            : (lock.username + '이(가) 편집 중');
        container.appendChild(overlay);
    });
}


// ========== 활성 편집자 ==========
function renderActiveEditors(users) {
    const container = document.getElementById('activeEditors');
    container.innerHTML = '';
    users.forEach(u => {
        const avatar = document.createElement('div');
        avatar.className = 'user-avatar user-avatar-sm';
        avatar.style.background = u.color || '#6366f1';
        avatar.textContent = (u.username || '?').charAt(0).toUpperCase();
        avatar.setAttribute('data-username', u.username);
        avatar.title = u.username;
        container.appendChild(avatar);
    });
}


// ========== 줄번호 / 상태바 ==========
function updateLineNumbers() {
    const count = textarea.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= Math.max(count, 1); i++) {
        html += '<div class="line-num">' + i + '</div>';
    }
    lineNumbersEl.innerHTML = html;
    lineNumbersEl.scrollTop = textarea.scrollTop;
}

function updateCursorPosition() {
    const pos  = textarea.selectionStart;
    const text = textarea.value.substring(0, pos);
    const line = text.split('\n').length;
    const col  = pos - text.lastIndexOf('\n');
    document.getElementById('cursorPosition').textContent = '줄 ' + line + ', 열 ' + col;
}

function updateCharCount() {
    document.getElementById('charCount').textContent = textarea.value.length + ' 자';
}

function updateSaveStatus(status) {
    const el = document.getElementById('saveStatus');
    if (status === 'saving') {
        el.innerHTML = '<span>⏳</span> 저장 중...';
        el.className = 'save-status';
    } else {
        el.innerHTML = '<span>✅</span> 저장됨';
        el.className = 'save-status saved';
    }
}

function updateLockStatus(text) {
    const el = document.getElementById('lockStatus');
    if (el) el.textContent = text;
}


// ========== 저장 ==========
function saveContent() {
    if (!currentSessionId) return;

    if (stompClient && isConnected) {
        stompClient.send('/app/session/' + currentSessionId + '/save', {},
            JSON.stringify({ content: textarea.value, version: docVersion }));
    }

    fetch('/api/sessions/' + currentSessionId, {
        method : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body   : JSON.stringify({ content: textarea.value })
    }).then(res => { if (res.ok) updateSaveStatus('saved'); })
      .catch(e => console.error('[saveContent]', e));
}


// ========== 온라인 사용자 ==========
async function loadOnlineUsers() {
    try {
        const res = await fetch('/api/auth/online');
        if (!res.ok) return;
        renderOnlineUsers(await res.json());
    } catch { /* silent */ }
}

function renderOnlineUsers(users) {
    const list = document.getElementById('onlineUsersList');
    list.innerHTML = '';
    users.forEach(u => {
        const li = document.createElement('li');
        li.className = 'online-user';
        const color = u.color || '#6366f1';
        li.innerHTML = `
            <div class="user-avatar user-avatar-sm" style="background:${color}">
                ${escapeHtml((u.username || '?').charAt(0).toUpperCase())}
            </div>
            <span class="user-name">${escapeHtml(u.username || '')}</span>
            <span class="online-indicator"></span>
        `;
        list.appendChild(li);
    });
}


// ========== 새 세션 모달 ==========
document.getElementById('newSessionBtn').addEventListener('click', () => {
    document.getElementById('newSessionModal').classList.add('active');
    document.getElementById('newSessionTitle').value = '';
    document.getElementById('newSessionTitle').focus();
});

document.getElementById('noSessionNewBtn').addEventListener('click', () => {
    document.getElementById('newSessionModal').classList.add('active');
    document.getElementById('newSessionTitle').value = '';
    document.getElementById('newSessionTitle').focus();
});

document.getElementById('cancelNewSession').addEventListener('click', () => {
    document.getElementById('newSessionModal').classList.remove('active');
});

document.getElementById('newSessionModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.classList.remove('active');
});

document.getElementById('createNewSession').addEventListener('click', async () => {
    const titleInput = document.getElementById('newSessionTitle');
    const title = titleInput.value.trim();
    if (!title) {
        showToast('제목을 입력해주세요.', 'warning');
        titleInput.focus();
        return;
    }

    const btn = document.getElementById('createNewSession');
    btn.disabled = true;
    btn.textContent = '생성 중...';

    try {
        const res = await fetch('/api/sessions', {
            method : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body   : JSON.stringify({ title: title, createdBy: currentUser.username })
        });

        if (!res.ok) {
            const err = await res.text();
            console.error('[createNewSession] server error:', res.status, err);
            showToast('문서 생성 실패 (' + res.status + ')', 'error');
            return;
        }

        const session = await res.json();
        document.getElementById('newSessionModal').classList.remove('active');
        titleInput.value = '';
        showToast('새 문서가 생성되었습니다.', 'success');
        await loadSessions();
        openSession(session.id);
    } catch (e) {
        console.error('[createNewSession] error:', e);
        showToast('문서 생성 실패', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '만들기';
    }
});

document.getElementById('newSessionTitle').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('createNewSession').click();
});


// ========== 네비게이션 ==========
document.getElementById('logoutBtn').addEventListener('click', async () => {
    if (currentSessionId && stompClient && isConnected) {
        if (insideCS || requestingCS) exitCS();
        stompClient.send('/app/session/' + currentSessionId + '/leave', {},
            JSON.stringify({ username: currentUser.username }));
    }
    try {
        await fetch('/api/auth/logout', {
            method : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body   : JSON.stringify({ username: currentUser.username })
        });
    } catch (_) {}
    if (stompClient) try { stompClient.disconnect(); } catch (_) {}
    sessionStorage.removeItem('user');
    window.location.href = 'index.html';
});

document.getElementById('adminBtn').addEventListener('click', () => {
    window.location.href = 'admin.html';
});

document.getElementById('saveBtn').addEventListener('click', () => {
    saveContent();
    showToast('저장되었습니다.', 'success');
});


// ========== 페이지 종료 ==========
window.addEventListener('beforeunload', () => {
    if (currentSessionId && stompClient && isConnected) {
        if (insideCS || requestingCS) exitCS();
        stompClient.send('/app/session/' + currentSessionId + '/leave', {},
            JSON.stringify({ username: currentUser.username }));
    }
    if (currentUser) {
        fetch('/api/auth/logout', {
            method   : 'POST',
            headers  : { 'Content-Type': 'application/json' },
            body     : JSON.stringify({ username: currentUser.username }),
            keepalive: true
        });
    }
});


// ========== Utility ==========
function escapeHtml(str) {
    if (str == null) return '';
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
}
