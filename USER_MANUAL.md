# 공유 텍스트 편집 시스템 - 사용 설명서

**실시간 공유 텍스트 편집 시스템 (Shared Editor)**
버전: 1.0.0 | Spring Boot + WebSocket (STOMP + SockJS)

---

## 목차

1. [시스템 요구사항](#1-시스템-요구사항)
2. [설치 및 실행](#2-설치-및-실행)
3. [기본 계정 정보](#3-기본-계정-정보)
4. [사용 방법](#4-사용-방법)
   - 4.1 [로그인](#41-로그인)
   - 4.2 [회원가입](#42-회원가입)
   - 4.3 [에디터 사용](#43-에디터-사용)
   - 4.4 [실시간 공동 편집](#44-실시간-공동-편집)
   - 4.5 [관리자 기능](#45-관리자-기능)
5. [테스트 방법](#5-테스트-방법)
6. [구현 기능 체크리스트](#6-구현-기능-체크리스트)
7. [API 참조](#7-api-참조)
8. [기술 스택 및 아키텍처](#8-기술-스택-및-아키텍처)
9. [문제 해결](#9-문제-해결)

---

## 1. 시스템 요구사항

| 구분 | 요구사항 |
|------|---------|
| **Java** | JDK 17 이상 (Java 21 권장) |
| **OS** | Windows / macOS / Linux |
| **브라우저** | Chrome, Edge, Firefox (최신 버전) |
| **포트** | 8080 (기본값) |
| **Gradle** | 별도 설치 불필요 (Wrapper 포함) |

---

## 2. 설치 및 실행

### 2.1 빠른 시작

```bash
# 프로젝트 폴더로 이동
cd shared-editor

# 서버 실행
.\gradlew.bat bootRun
```

또는 `start.bat` 파일을 더블클릭하면 서버 시작 후 브라우저가 자동으로 열립니다.

서버가 시작되면 브라우저에서 **http://localhost:8080** 으로 접속합니다.

### 2.2 JAR 빌드 후 실행

```bash
# 빌드
.\gradlew.bat build -x test

# JAR 실행
java -jar build\libs\shared-editor-1.0.0.jar
```

### 2.3 종료

- 터미널에서 `Ctrl + C`를 눌러 서버를 종료합니다.

---

## 3. 기본 계정 정보

서버 최초 실행 시 아래의 기본 계정이 자동으로 생성됩니다.

### 관리자 계정

| 아이디 | 비밀번호 | 역할 |
|--------|----------|------|
| admin | admin123 | ADMIN |

### 일반 사용자 계정

| 아이디 | 비밀번호 |
|--------|----------|
| user1 | pass1 |
| user2 | pass2 |
| user3 | pass3 |
| user4 | pass4 |

> 기본 계정은 최초 실행 시에만 생성됩니다. 이후에는 회원가입 또는 관리자 페이지에서 계정을 추가할 수 있습니다.

---

## 4. 사용 방법

### 4.1 로그인

1. 브라우저에서 **http://localhost:8080** 접속
2. 아이디와 비밀번호 입력
3. **로그인** 버튼 클릭
4. 성공 시 에디터 화면으로 자동 이동

### 4.2 회원가입

1. 로그인 화면 하단의 **회원가입** 링크 클릭
2. 원하는 아이디와 비밀번호 입력
3. **가입하기** 버튼 클릭
4. 성공 시 로그인 화면으로 돌아감 → 방금 만든 계정으로 로그인

### 4.3 에디터 사용

#### 문서 만들기
1. 좌측 사이드바의 **+ 새 문서** 버튼 클릭
2. 문서 제목 입력 후 **만들기** 클릭
3. 새 문서가 열리고 바로 편집 가능
4. 다른 접속자의 화면에도 새 문서가 즉시 표시됨

#### 문서 열기
1. 좌측 사이드바의 세션 목록에서 원하는 문서 클릭
2. 문서 내용이 에디터에 로드됨

#### 문서 편집
- 에디터 영역에 직접 텍스트를 입력/수정/삭제
- **줄 번호**가 좌측에 표시됨
- 하단 상태바에 **커서 위치**(줄, 열), **글자 수**, **저장 상태** 표시

#### 저장
- **자동 저장**: 마지막 입력 후 3초 뒤 자동 저장
- **수동 저장**: 상단 툴바의 **저장** 버튼 클릭
- 저장 상태 표시: ⏳ 저장 중... → ✅ 저장됨

#### 로그아웃
- 좌측 사이드바 하단의 🚪 버튼 클릭
- 브라우저/탭을 닫아도 자동으로 로그아웃 처리됨

### 4.4 실시간 공동 편집

여러 사용자가 동시에 같은 문서를 편집할 수 있습니다.

#### 공동 편집 방법
1. 2개 이상의 브라우저(또는 시크릿 모드)에서 각각 다른 계정으로 로그인
2. 같은 문서 세션을 열기
3. 한쪽에서 텍스트를 입력하면 다른 쪽에 **즉시 반영**

#### 실시간 기능

| 기능 | 설명 |
|------|------|
| **실시간 텍스트 동기화** | 키 입력 단위로 다른 사용자에게 전파 (요구사항 2.4, 3.4) |
| **온라인 사용자 표시** | 좌측 사이드바에 접속 중인 사용자 목록 + 색상 아바타 |
| **접속/해제 알림** | 다른 사용자가 접속/해제하면 토스트 알림 표시 (요구사항 1.3) |
| **세션 변경 알림** | 새 문서 생성/삭제 시 모든 클라이언트에 즉시 반영 |
| **라인 잠금** | 다른 사용자가 편집 중인 라인에 색상 표시 (요구사항 3.3) |
| **문서 내 활성 편집자** | 에디터 상단 툴바에 현재 문서를 편집 중인 사용자 아바타 표시 |
| **Late-comer 지원** | 나중에 참가하는 사용자도 현재까지의 내용을 자동 동기화 (요구사항 3.2) |

#### 라인 잠금 (상호 배제, Ricart-Agrawala 알고리즘)

- 에디터에 포커스하면 현재 커서가 있는 라인에 대해 **자동으로 잠금 요청**
- 다른 사용자가 이미 편집 중인 라인은 **색상 오버레이**로 표시
- 에디터에서 포커스가 빠지면 **자동으로 잠금 해제**
- 하단 상태바에 현재 잠금 상태 표시: `🔒 편집 중 (줄 N-N)` 또는 `🔓 잠금 없음`
- Critical section은 편집 세션 전체가 아닌 **라인 단위로 지정** (요구사항 3.3)

### 4.5 관리자 기능

`ADMIN` 역할을 가진 계정만 접근할 수 있는 관리자 대시보드입니다.

#### 접근 방법
1. ADMIN 계정(`admin / admin123`)으로 로그인
2. 에디터 좌측 사이드바 하단의 ⚙️ 버튼 클릭
3. 또는 직접 **http://localhost:8080/admin.html** 접속

#### 관리자 기능 목록

| 기능 | 설명 |
|------|------|
| **통계 대시보드** | 전체 사용자 수, 온라인 사용자 수, 전체 세션 수 표시 |
| **사용자 관리** | 사용자 추가, 역할 변경 (USER↔ADMIN), 사용자 삭제 |
| **세션 관리** | 세션 목록 조회, 세션 삭제 |

---

## 5. 테스트 방법

### 5.1 실시간 공동 편집 테스트

1. **브라우저 2개** 열기 (하나는 일반, 하나는 시크릿 모드)
2. 각 브라우저에서 다른 계정으로 로그인
   - 브라우저 1: `user1 / pass1`
   - 브라우저 2: `user2 / pass2`
3. 한쪽에서 새 문서 세션 만들기 → 다른 쪽 사이드바에 즉시 표시되는지 확인
4. 다른 쪽에서도 같은 세션 클릭하여 열기
5. 양쪽에서 번갈아 텍스트 입력 → **실시간 반영** 확인

### 5.2 접속/해제 알림 테스트

1. `user1`으로 로그인 상태에서
2. 다른 브라우저에서 `user2`로 로그인
3. `user1` 화면에 **"user2님이 접속했습니다"** 토스트 알림 확인
4. `user2`가 로그아웃하면 **"user2님이 나갔습니다"** 알림 확인

### 5.3 Late-comer 동기화 테스트

1. `user1`으로 로그인하여 새 문서 만들고 텍스트 입력
2. `user2`로 로그인하여 같은 문서를 열기
3. `user2`에게 `user1`이 입력한 내용이 **자동으로 로드**되는지 확인

### 5.4 관리자 기능 테스트

1. `admin / admin123`으로 로그인
2. ⚙️ 버튼으로 관리자 페이지 진입
3. 사용자 추가/역할 변경/삭제 테스트
4. 세션 삭제 테스트

---

## 6. 구현 기능 체크리스트

### 중간보고서 범위

| # | 기능 | 구현 여부 |
|---|------|----------|
| 1.1 | 클라이언트는 아이디와 암호로 서버 접속 (또는 로그인) | O |
| 1.2 | 클라이언트 종료시 서버는 해당 클라이언트 접속 해제 처리 | O |
| 1.3 | 서버는 클라이언트의 접속/해제 정보를 다른 클라이언트들에게 통보 | O |
| 2.1 | 텍스트 추가 | O |
| 2.2 | 텍스트 삭제 | O |
| 2.3 | 기 작성된 텍스트의 수정 | O |
| 2.4 | 텍스트 추가/삭제/편집의 최종 결과를 모든 클라이언트가 실시간 공유 | O |

### 최종보고서 범위

| # | 기능 | 구현 여부 |
|---|------|----------|
| 3.1 | 여러 개의 텍스트 세션 저장 및 로드 기능 | O |
| 3.2 | Late-comer 클라이언트 지원 | O |
| 3.3 | 동시성 지원 (Ricart-Agrawala distributed mutual exclusion) | O |
| 3.4 | 편집 과정 공유 (편집되는 과정도 공유) | O |

---

## 7. API 참조

### 7.1 인증 API

#### 로그인
```
POST /api/auth/login
Content-Type: application/json

{"username": "user1", "password": "pass1"}
```
응답 (200 OK):
```json
{"userId": 2, "username": "user1", "role": "USER", "color": "#4ECDC4"}
```

#### 로그아웃
```
POST /api/auth/logout
Content-Type: application/json

{"username": "user1"}
```
응답 (200 OK):
```json
{"message": "Logged out"}
```

#### 회원가입
```
POST /api/auth/register
Content-Type: application/json

{"username": "newuser", "password": "mypass"}
```
응답 (200 OK):
```json
{"userId": 6, "username": "newuser", "role": "USER"}
```

#### 온라인 사용자 조회
```
GET /api/auth/online
```
응답 (200 OK):
```json
[
  {"userId": 1, "username": "admin", "role": "ADMIN", "color": "#FF6B6B"},
  {"userId": 2, "username": "user1", "role": "USER", "color": "#4ECDC4"}
]
```

### 7.2 세션 API

#### 세션 목록 조회
```
GET /api/sessions
```
응답 (200 OK):
```json
[
  {"id": 1, "title": "문서 제목", "createdBy": "user1", "createdAt": "2026-04-05T10:00:00", "updatedAt": "2026-04-05T10:05:00"}
]
```

#### 세션 생성
```
POST /api/sessions
Content-Type: application/json

{"title": "새 문서", "createdBy": "user1"}
```
응답 (200 OK):
```json
{"id": 2, "title": "새 문서", "createdBy": "user1", "createdAt": "2026-04-05T11:00:00"}
```

#### 세션 상세 조회
```
GET /api/sessions/{id}
```
응답 (200 OK):
```json
{"id": 1, "title": "문서 제목", "content": "편집 내용", "createdBy": "user1", "createdAt": "...", "updatedAt": "..."}
```

#### 세션 내용 저장
```
PUT /api/sessions/{id}
Content-Type: application/json

{"content": "편집된 내용"}
```
응답 (200 OK):
```json
{"message": "Content updated"}
```

#### 세션 삭제
```
DELETE /api/sessions/{id}
```
응답 (200 OK):
```json
{"message": "Session deleted"}
```

### 7.3 관리자 API

#### 사용자 목록
```
GET /api/admin/users
```

#### 사용자 추가
```
POST /api/admin/users
Content-Type: application/json

{"username": "newuser", "password": "mypass", "role": "USER"}
```

#### 사용자 역할 변경
```
PUT /api/admin/users/{id}/role
Content-Type: application/json

{"role": "ADMIN"}
```

#### 사용자 삭제
```
DELETE /api/admin/users/{id}
```

#### 세션 관리 (목록/삭제)
```
GET /api/admin/sessions
DELETE /api/admin/sessions/{id}
```

#### 통계 조회
```
GET /api/admin/stats
```
응답 (200 OK):
```json
{"totalUsers": 5, "onlineUsers": 2, "totalSessions": 3}
```

### 7.4 WebSocket API (STOMP over SockJS)

연결 엔드포인트: `/ws` (SockJS)

#### 실시간 편집
```
송신: /app/session/{sessionId}/edit
수신: /topic/session/{sessionId}/edit
```
메시지:
```json
{"type": "EDIT", "username": "user1", "color": "#4ECDC4", "content": "텍스트 내용", "position": 10}
```

#### 커서 위치 공유
```
송신: /app/session/{sessionId}/cursor
수신: /topic/session/{sessionId}/cursor
```

#### 세션 참가/퇴장
```
송신: /app/session/{sessionId}/join
송신: /app/session/{sessionId}/leave
수신: /topic/session/{sessionId}/users
```

#### Late-comer 동기화
```
수신: /topic/session/{sessionId}/sync
```

#### 뮤텍스 잠금 요청/해제
```
송신: /app/session/{sessionId}/mutex/request
송신: /app/session/{sessionId}/mutex/release
수신: /topic/session/{sessionId}/mutex
```
잠금 요청 메시지:
```json
{"username": "user1", "color": "#4ECDC4", "lineStart": 5, "lineEnd": 5}
```

#### 전역 알림
```
수신: /topic/notifications
```
알림 유형: `USER_JOINED`, `USER_LEFT`, `SESSION_CHANGED`

### 7.5 H2 DB 콘솔

- 접속 URL: **http://localhost:8080/h2-console**
- JDBC URL: `jdbc:h2:file:./data/sharededitor`
- Username: `sa`
- Password: (비워두기)

---

## 8. 기술 스택 및 아키텍처

| 구분 | 기술 |
|------|------|
| **언어** | Java 17+ |
| **프레임워크** | Spring Boot 3.2.5 |
| **실시간 통신** | WebSocket (STOMP + SockJS) |
| **데이터베이스** | H2 (파일 기반) |
| **ORM** | Spring Data JPA + Hibernate |
| **프론트엔드** | Vanilla JavaScript, HTML5, CSS3 |
| **빌드 도구** | Gradle |

### 아키텍처

```
클라이언트 (브라우저)
  ├── index.html (로그인/회원가입)
  ├── editor.html (공유 에디터)
  └── admin.html (관리자 대시보드)
       │
       ├── REST API (/api/**)
       │     ├── AuthController ─ 인증
       │     ├── SessionController ─ 세션 CRUD
       │     └── AdminController ─ 관리자 기능
       │
       └── WebSocket (/ws, STOMP)
             └── EditorWebSocketHandler ─ 실시간 편집/커서/뮤텍스
                   └── MutexService ─ Ricart-Agrawala 상호배제

서버 (Spring Boot)
  ├── Service Layer
  │     ├── UserService ─ 사용자 관리 + 접속/해제 알림
  │     ├── TextSessionService ─ 세션 CRUD + 저장
  │     └── MutexService ─ 라인 잠금 (분산 상호 배제)
  │
  └── Database (H2 File)
        ├── users 테이블
        └── text_sessions 테이블
```

---

## 9. 문제 해결

### Q: HTML 파일을 직접 열면 작동하지 않습니다

**A:** 반드시 Spring Boot 서버를 실행한 후 **http://localhost:8080** 으로 접속해야 합니다.
파일을 직접 열거나 VS Code Live Server로 열면 API 연결이 되지 않습니다.

### Q: 서버가 시작되지 않습니다

**A:** Java 17 이상이 설치되어 있는지 확인하세요.
```bash
java -version
```

### Q: 8080 포트가 이미 사용 중입니다

**A:** 기존 Java 프로세스를 종료하세요:
```bash
taskkill /F /IM java.exe
```
또는 `application.properties`에서 포트를 변경하세요:
```properties
server.port=9090
```

### Q: 실시간 동기화가 되지 않습니다

**A:**
1. 두 브라우저가 **같은 서버**(http://localhost:8080)에 연결되어 있는지 확인
2. 두 사용자가 **같은 세션(문서)**을 열었는지 확인
3. 하단 상태바가 **🟢 연결됨** 인지 확인

### Q: 새 문서가 다른 사용자에게 보이지 않습니다

**A:** WebSocket 연결이 정상인지 확인하세요. 정상이면 즉시 반영됩니다.
그래도 안 보이면 5초 후 자동으로 목록이 갱신됩니다.

### Q: 데이터를 초기화하고 싶습니다

**A:** `data` 폴더를 삭제하고 서버를 재시작하면 기본 계정이 다시 생성됩니다.
```bash
rmdir /s /q data
.\gradlew.bat bootRun
```

### Q: 관리자 페이지에 접근할 수 없습니다

**A:** `ADMIN` 역할이 있는 계정으로 로그인해야 합니다. 기본 관리자 계정: `admin / admin123`

### Q: 빌드 중 에러가 발생합니다

**A:** Gradle 캐시를 정리 후 재빌드:
```bash
.\gradlew.bat clean build -x test
```

---

> 기술 스택: Spring Boot 3.2.5 | WebSocket (STOMP + SockJS) | H2 Database | JPA | Vanilla JS
