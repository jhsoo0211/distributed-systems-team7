/**
 * Admin Panel Logic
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
        </div>
    `;
    throw new Error('file:// 프로토콜로 접속 불가.');
}

let currentUser = null;

// ========== Initialization ==========
(function init() {
    const userData = sessionStorage.getItem('user');
    if (!userData) {
        window.location.href = 'index.html';
        return;
    }
    currentUser = JSON.parse(userData);

    if (currentUser.role !== 'ADMIN') {
        alert('관리자 권한이 필요합니다.');
        window.location.href = 'editor.html';
        return;
    }

    loadStats();
    loadUsers();
    loadSessions();
})();

// ========== Toast ==========
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons = { success: '✅', info: 'ℹ️', warning: '⚠️', error: '❌' };
    toast.innerHTML = `<span class="toast-icon">${icons[type]}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// ========== Stats ==========
async function loadStats() {
    try {
        const response = await fetch('/api/admin/stats');
        const data = await response.json();
        document.getElementById('statTotalUsers').textContent = data.totalUsers;
        document.getElementById('statOnlineUsers').textContent = data.onlineUsers;
        document.getElementById('statTotalSessions').textContent = data.totalSessions;
    } catch (e) {
        console.error('통계 로드 실패:', e);
    }
}

// ========== Users ==========
async function loadUsers() {
    try {
        const response = await fetch('/api/admin/users');
        const users = await response.json();
        renderUsersTable(users);
    } catch (e) {
        console.error('사용자 목록 로드 실패:', e);
    }
}

function renderUsersTable(users) {
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = '';
    users.forEach(u => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${u.id}</td>
            <td>${escapeHtml(u.username)}</td>
            <td><span class="badge ${u.role === 'ADMIN' ? 'badge-admin' : 'badge-user'}">${u.role}</span></td>
            <td><span class="badge ${u.online ? 'badge-online' : 'badge-offline'}">${u.online ? 'ONLINE' : 'OFFLINE'}</span></td>
            <td>
                <div class="action-buttons">
                    <button class="btn btn-secondary btn-sm" onclick="toggleRole(${u.id}, '${u.role}')">
                        ${u.role === 'ADMIN' ? 'USER로 변경' : 'ADMIN으로 변경'}
                    </button>
                    <button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id}, '${u.username}')">삭제</button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function toggleRole(id, currentRole) {
    const newRole = currentRole === 'ADMIN' ? 'USER' : 'ADMIN';
    try {
        await fetch(`/api/admin/users/${id}/role`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: newRole })
        });
        showToast(`역할이 ${newRole}로 변경되었습니다.`, 'success');
        loadUsers();
        loadStats();
    } catch (e) {
        showToast('역할 변경 실패', 'error');
    }
}

async function deleteUser(id, username) {
    if (!confirm(`정말 "${username}" 사용자를 삭제하시겠습니까?`)) return;
    try {
        await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
        showToast('사용자가 삭제되었습니다.', 'success');
        loadUsers();
        loadStats();
    } catch (e) {
        showToast('사용자 삭제 실패', 'error');
    }
}

// ========== Sessions ==========
async function loadSessions() {
    try {
        const response = await fetch('/api/admin/sessions');
        const sessions = await response.json();
        renderSessionsTable(sessions);
    } catch (e) {
        console.error('세션 목록 로드 실패:', e);
    }
}

function renderSessionsTable(sessions) {
    const tbody = document.getElementById('sessionsTableBody');
    tbody.innerHTML = '';
    if (sessions.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">세션이 없습니다.</td></tr>';
        return;
    }
    sessions.forEach(s => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${s.id}</td>
            <td>${escapeHtml(s.title)}</td>
            <td>${escapeHtml(s.createdBy || '-')}</td>
            <td>${new Date(s.createdAt).toLocaleString('ko-KR')}</td>
            <td>
                <div class="action-buttons">
                    <button class="btn btn-danger btn-sm" onclick="deleteSession(${s.id})">삭제</button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function deleteSession(id) {
    if (!confirm('정말 이 세션을 삭제하시겠습니까?')) return;
    try {
        await fetch(`/api/admin/sessions/${id}`, { method: 'DELETE' });
        showToast('세션이 삭제되었습니다.', 'success');
        loadSessions();
        loadStats();
    } catch (e) {
        showToast('세션 삭제 실패', 'error');
    }
}

// ========== Add User Modal ==========
document.getElementById('addUserBtn').addEventListener('click', () => {
    document.getElementById('addUserModal').classList.add('active');
    document.getElementById('newUsername').focus();
});

document.getElementById('cancelAddUser').addEventListener('click', () => {
    document.getElementById('addUserModal').classList.remove('active');
});

document.getElementById('submitAddUser').addEventListener('click', async () => {
    const username = document.getElementById('newUsername').value.trim();
    const password = document.getElementById('newPassword').value.trim();
    const role = document.getElementById('newRole').value;

    if (!username || !password) {
        showToast('아이디와 비밀번호를 입력해주세요.', 'warning');
        return;
    }

    try {
        const response = await fetch('/api/admin/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password, role })
        });

        if (response.ok) {
            showToast('사용자가 추가되었습니다.', 'success');
            document.getElementById('addUserModal').classList.remove('active');
            document.getElementById('newUsername').value = '';
            document.getElementById('newPassword').value = '';
            loadUsers();
            loadStats();
        } else {
            const err = await response.json();
            showToast(err.error || '사용자 추가 실패', 'error');
        }
    } catch (e) {
        showToast('서버 오류', 'error');
    }
});

document.getElementById('addUserModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.classList.remove('active');
});

// ========== Utility ==========
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
