/**
 * Authentication page logic (Login / Register)
 * - 실시간 유효성 검증
 * - 한글 에러/힌트 메시지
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
                <code style="color:#4ECDC4;font-size:13px;">.\\\\gradlew.bat bootRun</code>
            </div>
        </div>
    `;
    throw new Error('file:// 프로토콜로 접속 불가. http://localhost:8080 으로 접속하세요.');
}

// ========== Toast notification ==========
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

// ========== 유효성 검증 유틸 ==========

/**
 * 힌트를 표시하고 input에 상태 클래스를 적용한다.
 * @param {HTMLElement} hintEl  - .field-hint div
 * @param {HTMLInputElement} inputEl - 해당 input
 * @param {string} message - 표시할 메시지
 * @param {'info'|'error'|'success'} type - 힌트 타입
 */
function setHint(hintEl, inputEl, message, type) {
    if (!hintEl) return;
    hintEl.textContent = message;
    hintEl.className = `field-hint hint-${type}`;

    if (inputEl) {
        inputEl.classList.remove('input-error', 'input-success');
        if (type === 'error' && message) inputEl.classList.add('input-error');
        if (type === 'success') inputEl.classList.add('input-success');
    }
}

function clearHint(hintEl, inputEl) {
    if (hintEl) {
        hintEl.textContent = '';
        hintEl.className = 'field-hint';
    }
    if (inputEl) {
        inputEl.classList.remove('input-error', 'input-success');
    }
}

// ===== 로그인 유효성 검증 =====
function validateLoginUsername(value) {
    if (value.length === 0) return { msg: '', type: 'info' };
    if (value.length < 4) return { msg: `아이디는 4자 이상 입력해주세요. (현재 ${value.length}자)`, type: 'error' };
    return { msg: '', type: 'info' };
}

function validateLoginPassword(value) {
    if (value.length === 0) return { msg: '', type: 'info' };
    if (value.length < 5) return { msg: `비밀번호는 5자 이상 입력해주세요. (현재 ${value.length}자)`, type: 'error' };
    return { msg: '', type: 'info' };
}

// ===== 회원가입 유효성 검증 =====
function validateRegUsername(value) {
    if (value.length === 0) return { msg: '영문, 숫자를 조합하여 4~20자로 입력해주세요.', type: 'info' };
    if (/[^a-zA-Z0-9_]/.test(value)) return { msg: '영문, 숫자, 밑줄(_)만 사용 가능합니다.', type: 'error' };
    if (value.length < 4) return { msg: `${4 - value.length}자 더 입력해주세요. (최소 4자)`, type: 'error' };
    if (value.length > 20) return { msg: '20자 이하로 입력해주세요.', type: 'error' };
    return { msg: '사용 가능한 형식입니다. ✓', type: 'success' };
}

function validateRegPassword(value) {
    if (value.length === 0) return { msg: '5자 이상 입력해주세요.', type: 'info' };
    if (value.length < 5) return { msg: `${5 - value.length}자 더 입력해주세요. (최소 5자)`, type: 'error' };
    if (value.length > 30) return { msg: '30자 이하로 입력해주세요.', type: 'error' };

    // 비밀번호 강도 표시
    let strength = 0;
    if (/[a-z]/.test(value)) strength++;
    if (/[A-Z]/.test(value)) strength++;
    if (/[0-9]/.test(value)) strength++;
    if (/[^a-zA-Z0-9]/.test(value)) strength++;

    if (strength <= 1) return { msg: '보안이 약한 비밀번호입니다. 영문 대소문자, 숫자, 특수문자를 조합하세요.', type: 'error' };
    if (strength === 2) return { msg: '사용 가능한 비밀번호입니다. ✓', type: 'success' };
    return { msg: '안전한 비밀번호입니다! ✓', type: 'success' };
}

function validateRegPasswordConfirm(password, confirm) {
    if (confirm.length === 0) return { msg: '위 비밀번호와 동일하게 입력해주세요.', type: 'info' };
    if (password !== confirm) return { msg: '비밀번호가 일치하지 않습니다.', type: 'error' };
    return { msg: '비밀번호가 일치합니다. ✓', type: 'success' };
}

// ========== 세션 체크 ==========
(function checkSession() {
    const user = sessionStorage.getItem('user');
    if (user) {
        window.location.href = 'editor.html';
    }
})();

// ========== 로그인 실시간 검증 ==========
const loginUsernameInput = document.getElementById('username');
const loginPasswordInput = document.getElementById('password');
const loginUsernameHint = document.getElementById('loginUsernameHint');
const loginPasswordHint = document.getElementById('loginPasswordHint');

loginUsernameInput.addEventListener('input', () => {
    const result = validateLoginUsername(loginUsernameInput.value.trim());
    if (result.msg) {
        setHint(loginUsernameHint, loginUsernameInput, result.msg, result.type);
    } else {
        clearHint(loginUsernameHint, loginUsernameInput);
    }
    // 에러 div 숨기기
    document.getElementById('loginError').style.display = 'none';
});

loginPasswordInput.addEventListener('input', () => {
    const result = validateLoginPassword(loginPasswordInput.value.trim());
    if (result.msg) {
        setHint(loginPasswordHint, loginPasswordInput, result.msg, result.type);
    } else {
        clearHint(loginPasswordHint, loginPasswordInput);
    }
    document.getElementById('loginError').style.display = 'none';
});

// ========== 로그인 제출 ==========
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = loginUsernameInput.value.trim();
    const password = loginPasswordInput.value.trim();
    const errorDiv = document.getElementById('loginError');

    // 클라이언트 사이드 유효성 검증
    let hasError = false;

    if (!username) {
        setHint(loginUsernameHint, loginUsernameInput, '아이디를 입력해주세요.', 'error');
        hasError = true;
    } else if (username.length < 4) {
        setHint(loginUsernameHint, loginUsernameInput, `아이디는 4자 이상 입력해주세요. (현재 ${username.length}자)`, 'error');
        hasError = true;
    }

    if (!password) {
        setHint(loginPasswordHint, loginPasswordInput, '비밀번호를 입력해주세요.', 'error');
        hasError = true;
    } else if (password.length < 5) {
        setHint(loginPasswordHint, loginPasswordInput, `비밀번호는 5자 이상 입력해주세요. (현재 ${password.length}자)`, 'error');
        hasError = true;
    }

    if (hasError) return;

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
            errorDiv.textContent = err.error || '아이디 또는 비밀번호가 올바르지 않습니다.';
            errorDiv.style.display = 'block';
        }
    } catch (error) {
        errorDiv.textContent = '서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.';
        errorDiv.style.display = 'block';
    }
});

// ========== 회원가입 모달 ==========
document.getElementById('registerLink').addEventListener('click', (e) => {
    e.preventDefault();
    // 모달 열 때 필드 초기화
    document.getElementById('regUsername').value = '';
    document.getElementById('regPassword').value = '';
    document.getElementById('regPasswordConfirm').value = '';
    clearHint(document.getElementById('regUsernameHint'), document.getElementById('regUsername'));
    clearHint(document.getElementById('regPasswordHint'), document.getElementById('regPassword'));
    clearHint(document.getElementById('regPasswordConfirmHint'), document.getElementById('regPasswordConfirm'));
    document.getElementById('registerModal').classList.add('active');
});

document.getElementById('cancelRegister').addEventListener('click', () => {
    document.getElementById('registerModal').classList.remove('active');
});

// ========== 회원가입 실시간 검증 ==========
const regUsernameInput = document.getElementById('regUsername');
const regPasswordInput = document.getElementById('regPassword');
const regPasswordConfirmInput = document.getElementById('regPasswordConfirm');
const regUsernameHint = document.getElementById('regUsernameHint');
const regPasswordHint = document.getElementById('regPasswordHint');
const regPasswordConfirmHint = document.getElementById('regPasswordConfirmHint');

regUsernameInput.addEventListener('input', () => {
    const result = validateRegUsername(regUsernameInput.value.trim());
    setHint(regUsernameHint, regUsernameInput, result.msg, result.type);
});

regPasswordInput.addEventListener('input', () => {
    const result = validateRegPassword(regPasswordInput.value);
    setHint(regPasswordHint, regPasswordInput, result.msg, result.type);

    // 비밀번호 확인 필드도 재검증
    if (regPasswordConfirmInput.value.length > 0) {
        const confirmResult = validateRegPasswordConfirm(regPasswordInput.value, regPasswordConfirmInput.value);
        setHint(regPasswordConfirmHint, regPasswordConfirmInput, confirmResult.msg, confirmResult.type);
    }
});

regPasswordConfirmInput.addEventListener('input', () => {
    const result = validateRegPasswordConfirm(regPasswordInput.value, regPasswordConfirmInput.value);
    setHint(regPasswordConfirmHint, regPasswordConfirmInput, result.msg, result.type);
});

// ========== 회원가입 제출 ==========
document.getElementById('submitRegister').addEventListener('click', async () => {
    const username = regUsernameInput.value.trim();
    const password = regPasswordInput.value;
    const passwordConfirm = regPasswordConfirmInput.value;

    // 클라이언트 사이드 유효성 검증
    let hasError = false;

    const usernameResult = validateRegUsername(username);
    if (usernameResult.type === 'error' || username.length === 0) {
        if (username.length === 0) {
            setHint(regUsernameHint, regUsernameInput, '아이디를 입력해주세요.', 'error');
        } else {
            setHint(regUsernameHint, regUsernameInput, usernameResult.msg, usernameResult.type);
        }
        hasError = true;
    }

    const passwordResult = validateRegPassword(password);
    if (passwordResult.type === 'error' || password.length === 0) {
        if (password.length === 0) {
            setHint(regPasswordHint, regPasswordInput, '비밀번호를 입력해주세요.', 'error');
        } else {
            setHint(regPasswordHint, regPasswordInput, passwordResult.msg, passwordResult.type);
        }
        hasError = true;
    }

    const confirmResult = validateRegPasswordConfirm(password, passwordConfirm);
    if (confirmResult.type === 'error' || passwordConfirm.length === 0) {
        if (passwordConfirm.length === 0) {
            setHint(regPasswordConfirmHint, regPasswordConfirmInput, '비밀번호 확인을 입력해주세요.', 'error');
        } else {
            setHint(regPasswordConfirmHint, regPasswordConfirmInput, confirmResult.msg, confirmResult.type);
        }
        hasError = true;
    }

    if (hasError) return;

    try {
        const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        if (response.ok) {
            showToast('회원가입이 완료되었습니다! 로그인해주세요.', 'success');
            document.getElementById('registerModal').classList.remove('active');
            loginUsernameInput.value = username;
            loginPasswordInput.focus();
        } else {
            const err = await response.json();
            showToast(err.error || '회원가입에 실패했습니다. 다시 시도해주세요.', 'error');
        }
    } catch (error) {
        showToast('서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.', 'error');
    }
});

// Close modal on overlay click
document.getElementById('registerModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
        e.currentTarget.classList.remove('active');
    }
});
