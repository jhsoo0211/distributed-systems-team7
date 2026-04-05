/**
 * Authentication page logic (Login / Register)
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
            <div style="background:#1a1a2e;border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:16px 24px;margin-top:8px;">
                <p style="color:#64748b;font-size:13px;margin-bottom:8px;">서버 실행 방법 (프로젝트 폴더에서):</p>
                <code style="color:#4ECDC4;font-size:13px;">start.bat 실행</code>
                <span style="color:#64748b;font-size:13px;"> 또는 </span>
                <code style="color:#4ECDC4;font-size:13px;">.\\gradlew.bat bootRun</code>
            </div>
        </div>
    `;
    throw new Error('file:// 프로토콜로 접속 불가. http://localhost:8080 으로 접속하세요.');
}

// Toast notification
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icons = { success: '✅', info: 'ℹ️', warning: '⚠️', error: '❌' };
    toast.innerHTML = `<span class="toast-icon">${icons[type] || icons.info}</span><span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.animation = 'fadeIn 0.3s ease reverse';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// Check if already logged in
(function checkSession() {
    const user = sessionStorage.getItem('user');
    if (user) {
        window.location.href = 'editor.html';
    }
})();

// Login form
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value.trim();
    const errorDiv = document.getElementById('loginError');

    if (!username || !password) {
        errorDiv.textContent = '아이디와 비밀번호를 입력해주세요.';
        errorDiv.style.display = 'block';
        return;
    }

    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        if (response.ok) {
            const data = await response.json();
            sessionStorage.setItem('user', JSON.stringify(data));
            showToast(`환영합니다, ${data.username}님!`, 'success');
            setTimeout(() => {
                window.location.href = 'editor.html';
            }, 500);
        } else {
            const err = await response.json();
            errorDiv.textContent = err.error || '로그인에 실패했습니다.';
            errorDiv.style.display = 'block';
        }
    } catch (error) {
        errorDiv.textContent = '서버에 연결할 수 없습니다.';
        errorDiv.style.display = 'block';
    }
});

// Register modal
document.getElementById('registerLink').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('registerModal').classList.add('active');
});

document.getElementById('cancelRegister').addEventListener('click', () => {
    document.getElementById('registerModal').classList.remove('active');
});

document.getElementById('submitRegister').addEventListener('click', async () => {
    const username = document.getElementById('regUsername').value.trim();
    const password = document.getElementById('regPassword').value.trim();

    if (!username || !password) {
        showToast('아이디와 비밀번호를 입력해주세요.', 'warning');
        return;
    }

    try {
        const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        if (response.ok) {
            showToast('회원가입 성공! 로그인해주세요.', 'success');
            document.getElementById('registerModal').classList.remove('active');
            document.getElementById('username').value = username;
            document.getElementById('password').focus();
        } else {
            const err = await response.json();
            showToast(err.error || '회원가입 실패', 'error');
        }
    } catch (error) {
        showToast('서버에 연결할 수 없습니다.', 'error');
    }
});

// Close modal on overlay click
document.getElementById('registerModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
        e.currentTarget.classList.remove('active');
    }
});
