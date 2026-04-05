/**
 * Shared Editor - Main Editor Logic
 * Real-time collaborative text editing with WebSocket (STOMP)
 * Requirements: 1.1~1.3, 2.1~2.4, 3.1~3.4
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
let currentUser      = null;
let stompClient      = null;
let currentSessionId = null;
let isConnected      = false;
let saveTimeout      = null;
let lastContent      = '';
let subscriptions    = {};
let cursorThrottleTimer = null;
let currentLocks     = [];

// Remote cursor state
const remoteCursors    = {};  // username → DOM el
const remoteCursorData = {};  // username → data

// DOM refs — script is deferred to bottom of <body>, DOM is ready
const textarea      = document.getElementById('editor-textarea');
const lineNumbersEl = document.getElementById('lineNumbers');

// ========== Cursor Mirror (pixel-accurate caret measurement) ==========
let cursorMirror = null;

function createCursorMirror() {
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

/**
 * 텍스트에어리어 position 오프셋 → 뷰포트 기준 픽셀 좌표 (스크롤 반영)
 */
function getCaretPixelPosition(ta, position) {
    if (!cursorMirror) createCursorMirror();
    const cs         = window.getComputedStyle(ta);
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    const paddingTop  = parseFloat(cs.paddingTop)  || 16;
    const paddingLeft = parseFloat(cs.paddingLeft) || 20;

    const textBefore = ta.value.substring(0, position);
    const lines      = textBefore.split('\n');
    const lineIndex  = lines.length - 1;
    const lastLine   = lines[lineIndex];

    cursorMirror.style.fontFamily    = cs.fontFamily;
    cursorMirror.style.fontSize      = cs.fontSize;
    cursorMirror.style.lineHeight    = cs.lineHeight;
    cursorMirror.style.tabSize       = cs.tabSize || '4';
    cursorMirror.style.letterSpacing = cs.letterSpacing;
    cursorMirror.textContent         = lastLine || '';
    const textWidth = cursorMirror.offsetWidth;

    return {
        top  : lineIndex * lineHeight + paddingTop  - ta.scrollTop,
        left : textWidth              + paddingLeft - ta.scrollLeft,
        line : lineIndex + 1,
        col  : lastLine.length + 1
    };
}

// ========== Initialization ==========
(function init() {
    const userData = sessionStorage.getItem('user');
    if (!userData) {
        window.location.href = 'index.html';
        return;
    }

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
    avatar.textContent   = currentUser.username.charAt(0).toUpperCase();
    avatar.style.background = currentUser.color || '#6366f1';

    if (currentUser.role === 'ADMIN') {
        document.getElementById('adminBtn').style.display = 'block';
    }

    createCursorMirror();
    connectWebSocket();
    loadSessions();
    loadOnlineUsers();
    setInterval(loadOnlineUsers, 5000);
    setInterval(loadSessions, 5000); // 세션 목록 주기적 갱신 (fallback)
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

// ========== WebSocket (요구사항 1.1, 1.2, 1.3) ==========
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

    // 전역 알림 구독 (접속/해제 통보, 요구사항 1.3)
    stompClient.subscribe('/topic/notifications', (msg) => {
        handleNotification(JSON.parse(msg.body));
    });

    // 연결 즉시 최신 상태 동기화
    loadSessions();
    loadOnlineUsers();

    // 재연결 시 세션 재구독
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

// 요구사항 1.3: 접속/해제 알림 + 세션 변경 알림
function handleNotification(data) {
    if (data.type === 'USER_JOINED' && data.username !== currentUser.username) {
        showToast(`${data.username}님이 접속했습니다.`, 'info');
        loadOnlineUsers();
    } else if (data.type === 'USER_LEFT') {
        showToast(`${data.username}님이 나갔습니다.`, 'info');
        loadOnlineUsers();
    } else if (data.type === 'SESSION_CHANGED') {
        // 세션 생성/삭제 시 목록 즉시 갱신
        loadSessions();
        if (data.action === 'CREATED') {
            showToast('새 문서가 추가되었습니다: ' + (data.title || ''), 'info');
        } else if (data.action === 'DELETED') {
            if (currentSessionId && data.sessionId == currentSessionId) {
                // 현재 열려있는 세션이 삭제된 경우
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

// ========== Sessions (요구사항 3.1) ==========
async function loadSessions() {
    try {
        const res = await fetch('/api/sessions');
        if (!res.ok) return;
        renderSessionList(await res.json());
    } catch (e) {
        console.error('[loadSessions]', e);
    }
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
    // 이전 세션 정리
    if (currentSessionId && stompClient && isConnected) {
        stompClient.send('/app/session/' + currentSessionId + '/leave', {},
            JSON.stringify({ username: currentUser.username }));
        unsubscribeSession();
    }
    clearRemoteCursors();
    document.getElementById('lockOverlays').innerHTML  = '';
    document.getElementById('activeEditors').innerHTML = '';
    currentLocks = [];

    currentSessionId = sessionId;

    try {
        const res = await fetch('/api/sessions/' + sessionId);
        if (!res.ok) {
            showToast('세션 로드 실패 (' + res.status + ')', 'error');
            currentSessionId = null;
            return;
        }
        const session = await res.json();

        // 에디터 UI 표시
        document.getElementById('noSession').style.display = 'none';
        document.getElementById('editorArea').style.display = 'flex';
        document.getElementById('sessionTitleInput').value = session.title || '';

        textarea.value = session.content || '';
        lastContent    = textarea.value;
        updateLineNumbers();
        updateCursorPosition();
        updateCharCount();

        // WebSocket 구독 + join
        if (stompClient && isConnected) {
            subscribeToSession(sessionId);
            stompClient.send('/app/session/' + sessionId + '/join', {},
                JSON.stringify({ username: currentUser.username, color: currentUser.color }));
        }

        loadSessions();

    } catch (e) {
        console.error('[openSession]', e);
        showToast('세션을 열 수 없습니다. 서버에 연결되어 있는지 확인하세요.', 'error');
        currentSessionId = null;
    }
}

function subscribeToSession(sessionId) {
    if (!stompClient || !isConnected) return;
    unsubscribeSession();

    // 실시간 편집 (요구사항 2.4, 3.4)
    subscriptions.edit = stompClient.subscribe(
        '/topic/session/' + sessionId + '/edit', (msg) => handleRemoteEdit(JSON.parse(msg.body)));

    // 커서 위치 (편집 위치 실시간 반영)
    subscriptions.cursor = stompClient.subscribe(
        '/topic/session/' + sessionId + '/cursor', (msg) => handleRemoteCursor(JSON.parse(msg.body)));

    // 세션 내 유저 목록
    subscriptions.users = stompClient.subscribe(
        '/topic/session/' + sessionId + '/users', (msg) => handleSessionUsers(JSON.parse(msg.body)));

    // Late-comer 동기화 (요구사항 3.2)
    subscriptions.sync = stompClient.subscribe(
        '/topic/session/' + sessionId + '/sync', (msg) => handleSync(JSON.parse(msg.body)));

    // 뮤텍스 (요구사항 3.3)
    subscriptions.mutex = stompClient.subscribe(
        '/topic/session/' + sessionId + '/mutex', (msg) => handleMutex(JSON.parse(msg.body)));
}

function unsubscribeSession() {
    Object.values(subscriptions).forEach(sub => { try { sub.unsubscribe(); } catch(_) {} });
    subscriptions = {};
}

// ========== 실시간 편집 이벤트 (요구사항 2.1~2.4, 3.4) ==========
textarea.addEventListener('input', () => {
    const content = textarea.value;

    // 키 입력마다 전체 내용 브로드캐스트 (편집 과정 공유, 요구사항 3.4)
    if (stompClient && isConnected && currentSessionId) {
        stompClient.send('/app/session/' + currentSessionId + '/edit', {},
            JSON.stringify({
                type     : 'EDIT',
                username : currentUser.username,
                color    : currentUser.color,
                content  : content,
                position : textarea.selectionStart,
                timestamp: Date.now()
            }));
    }

    lastContent = content;
    updateLineNumbers();
    updateCharCount();
    updateCursorPosition();
    sendCursorImmediate();

    clearTimeout(saveTimeout);
    updateSaveStatus('saving');
    saveTimeout = setTimeout(saveContent, 3000);
});

textarea.addEventListener('keyup',  () => { updateCursorPosition(); sendCursorThrottled(); });
textarea.addEventListener('click',  () => { updateCursorPosition(); sendCursorImmediate(); });
textarea.addEventListener('select', () => { sendCursorImmediate(); });

// 스크롤: 줄번호 동기화 + 원격 커서/오버레이 재렌더
textarea.addEventListener('scroll', () => {
    lineNumbersEl.scrollTop = textarea.scrollTop;
    Object.keys(remoteCursorData).forEach(renderRemoteCursorFromData);
    if (currentLocks.length > 0) renderLockOverlays(currentLocks);
});

// 뮤텍스: 포커스 시 라인 잠금 요청 (요구사항 3.3)
textarea.addEventListener('focus', requestLineLock);
textarea.addEventListener('blur',  releaseLineLock);

// ========== 커서 위치 전송 ==========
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
            pixelTop : caret.top,
            pixelLeft: caret.left
        }));
}

function sendCursorThrottled() {
    if (cursorThrottleTimer) return;
    cursorThrottleTimer = setTimeout(() => {
        sendCursorImmediate();
        cursorThrottleTimer = null;
    }, 50);
}

// ========== 원격 편집 수신 (요구사항 2.4, 3.4) ==========
function handleRemoteEdit(data) {
    if (data.type === 'SAVE_CONFIRMED') {
        updateSaveStatus('saved');
        return;
    }
    if (!data.username || data.username === currentUser.username) return;

    const savedStart = textarea.selectionStart;
    const savedEnd   = textarea.selectionEnd;
    textarea.value   = data.content || '';
    textarea.selectionStart = savedStart;
    textarea.selectionEnd   = savedEnd;
    lastContent = textarea.value;
    updateLineNumbers();
    updateCharCount();
}

// ========== 원격 커서 렌더 (편집 위치 실시간 반영) ==========
function handleRemoteCursor(data) {
    if (!data.username || data.username === currentUser.username) return;
    remoteCursorData[data.username] = data;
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

    const caret = getCaretPixelPosition(textarea, data.position);
    const cs    = window.getComputedStyle(textarea);
    const lh    = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;

    el.style.cssText = `position:absolute;top:${caret.top}px;left:${caret.left}px;
                        pointer-events:none;z-index:10;
                        transition:top 0.06s ease,left 0.06s ease;`;

    const bar = el.querySelector('.remote-cursor-bar');
    bar.style.cssText = `width:2px;height:${lh}px;background:${data.color};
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
}

function clearRemoteCursors() {
    Object.keys(remoteCursors).forEach(u => { if (remoteCursors[u]) remoteCursors[u].remove(); });
    for (const k in remoteCursors)    delete remoteCursors[k];
    for (const k in remoteCursorData) delete remoteCursorData[k];
}

// ========== 세션 유저 목록 ==========
function handleSessionUsers(data) {
    if (data.type === 'SESSION_USERS') {
        renderActiveEditors(data.users || []);
    } else if (data.type === 'SESSION_USER_JOINED') {
        showToast(data.username + '님이 문서에 참가했습니다.', 'info');
    } else if (data.type === 'SESSION_USER_LEFT') {
        showToast(data.username + '님이 문서에서 나갔습니다.', 'info');
        removeRemoteCursor(data.username);
    }
}

// ========== Late-comer 동기화 (요구사항 3.2) ==========
function handleSync(data) {
    // targetUsername으로 본인에게 온 SYNC만 적용 (다른 사용자 내용 덮어쓰기 방지)
    if (data.type === 'SYNC' && data.targetUsername === currentUser.username) {
        textarea.value = data.content || '';
        lastContent    = textarea.value;
        if (data.title) document.getElementById('sessionTitleInput').value = data.title;
        updateLineNumbers();
        updateCharCount();
    }
}

// ========== 뮤텍스 / 라인 잠금 (요구사항 3.3, Ricart-Agrawala) ==========
function requestLineLock() {
    if (!stompClient || !isConnected || !currentSessionId) return;
    const line = textarea.value.substring(0, textarea.selectionStart).split('\n').length;
    stompClient.send('/app/session/' + currentSessionId + '/mutex/request', {},
        JSON.stringify({
            username : currentUser.username,
            color    : currentUser.color,
            lineStart: line,
            lineEnd  : line
        }));
}

function releaseLineLock() {
    if (!stompClient || !isConnected || !currentSessionId) return;
    stompClient.send('/app/session/' + currentSessionId + '/mutex/release', {},
        JSON.stringify({ username: currentUser.username }));
    updateLockStatus('🔓 잠금 없음');
}

function handleMutex(data) {
    if (data.type === 'LOCK_STATE') {
        currentLocks = data.locks || [];
        renderLockOverlays(currentLocks);
    } else if ((data.type === 'MUTEX_REPLY' || data.type === 'MUTEX_GRANTED')
               && data.username === currentUser.username && data.granted) {
        updateLockStatus('🔒 편집 중 (줄 ' + data.lineStart + '-' + data.lineEnd + ')');
    }
}

function renderLockOverlays(locks) {
    const container  = document.getElementById('lockOverlays');
    container.innerHTML = '';

    const lineNums   = lineNumbersEl.querySelectorAll('.line-num');
    const cs         = window.getComputedStyle(textarea);
    const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6;
    const paddingTop = parseFloat(cs.paddingTop)  || 16;

    lineNums.forEach(ln => { ln.classList.remove('locked'); ln.style.borderLeft = ''; });

    locks.forEach(lock => {
        if (lock.username === currentUser.username) return;
        for (let i = lock.lineStart; i <= lock.lineEnd; i++) {
            if (lineNums[i - 1]) {
                lineNums[i - 1].classList.add('locked');
                lineNums[i - 1].style.borderLeft = '3px solid ' + lock.color;
            }
            const overlay = document.createElement('div');
            const top = (i - 1) * lineHeight + paddingTop - textarea.scrollTop;
            overlay.style.cssText = `position:absolute;top:${top}px;left:0;right:0;
                height:${lineHeight}px;background:${lock.color};opacity:0.10;
                border-left:3px solid ${lock.color};pointer-events:none;`;
            overlay.title = lock.username + '이(가) 편집 중';
            container.appendChild(overlay);
        }
    });
}

// ========== 활성 편집자 표시 ==========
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

// ========== 줄번호 ==========
function updateLineNumbers() {
    const count = textarea.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= Math.max(count, 1); i++) {
        html += '<div class="line-num">' + i + '</div>';
    }
    lineNumbersEl.innerHTML = html;
    lineNumbersEl.scrollTop = textarea.scrollTop;
}

// ========== 상태바 ==========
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

    // WebSocket 저장
    if (stompClient && isConnected) {
        stompClient.send('/app/session/' + currentSessionId + '/save', {},
            JSON.stringify({ content: textarea.value }));
    }

    // REST 백업 저장
    fetch('/api/sessions/' + currentSessionId, {
        method : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body   : JSON.stringify({ content: textarea.value })
    }).then(res => { if (res.ok) updateSaveStatus('saved'); })
      .catch(e => console.error('[saveContent]', e));
}

// ========== 온라인 사용자 (요구사항 1.3) ==========
async function loadOnlineUsers() {
    try {
        const res = await fetch('/api/auth/online');
        if (!res.ok) return;
        renderOnlineUsers(await res.json());
    } catch { /* silent fail */ }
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
        showToast('문서 생성 실패: 서버에 연결되어 있는지 확인하세요.', 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '만들기';
    }
});

// Enter 키로 새 문서 생성
document.getElementById('newSessionTitle').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('createNewSession').click();
});

// ========== 네비게이션 ==========
document.getElementById('logoutBtn').addEventListener('click', async () => {
    // 세션 떠나기 (요구사항 1.2)
    if (currentSessionId && stompClient && isConnected) {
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

// ========== 페이지 종료 (요구사항 1.2) ==========
window.addEventListener('beforeunload', () => {
    if (currentSessionId && stompClient && isConnected) {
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
