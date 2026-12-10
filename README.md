# Distributed Shared Text Editor (Team 7)

<p align="center">
  <img src="docs/assets/intro.svg" alt="Distributed Shared Text Editor 소개 애니메이션" width="100%">
</p>

**Konkuk University Distributed Systems Term Project** **건국대학교 분산시스템 및 컴퓨팅 텀 프로젝트**

---

## Team Information / 팀 정보
* **Member 1**: [정현수 / 202315055]
* **Member 2**: [최지민 / 202315326]
* **Role**: Backend (Spring Boot), Frontend (Vanilla JS), Distributed Algorithm

---

## Tech Stack / 기술 스택
* **Language**: Java 17
* **IDE**: IntelliJ IDEA (Requirements Complied)
* **Framework**: Spring Boot (Backend), Vanilla JavaScript (Frontend)
* **Communication**: WebSocket (STOMP + SockJS)
* **Database**: H2 (File-based)

---

## Key Features / 주요 기능

### 1. Connection & Authentication / 접속 및 인증
* 사용자 아이디 및 암호를 이용한 서버 접속 및 로그인 기능
* 클라이언트 접속/해제 시 모든 참여자에게 실시간 상태 통보

### 2. Shared Editing / 공유 편집
* 실시간 텍스트 추가, 삭제 및 수정 기능
* 모든 클라이언트 간 편집 결과 실시간 동기화
* 결과물뿐만 아니라 편집이 이루어지는 과정(Process) 공유

### 3. Session Management / 세션 관리
* 여러 개의 텍스트 세션 저장 및 로드(Load) 기능
* **Late-comer 클라이언트 지원**: 늦게 참여한 사용자에게 이전 세션 정보 자동 공유

### 4. Concurrency Control / 동시성 제어
* **Distributed Mutual Exclusion Algorithm** (Ricart-Agrawala) 직접 구현
* 편집 세션 내 특정 영역(Critical Section)에 대한 동시 편집 제한 및 정합성 보장

---

## How to Run / 실행 방법

### Server (Spring Boot)
1. IntelliJ IDEA에서 프로젝트를 엽니다.
2. 메인 애플리케이션 파일을 실행하거나 터미널에서 다음 명령어를 입력합니다.
   ```bash
   .\gradlew.bat bootRun
   ```
3. 80% EXECUTING 상태가 되면 서버가 준비된 것입니다.
   ```
   <==========---> 80% EXECUTING [1m 22s]
   ```
4. 브라우저에서 **http://localhost:8080** 으로 접속합니다.

### Default Accounts / 기본 계정

| 아이디 | 비밀번호 | 역할 |
|--------|----------|------|
| admin | admin123 | ADMIN |
| user1 | pass1 | USER |
| user2 | pass2 | USER |
| user3 | pass3 | USER |
| user4 | pass4 | USER |

---

## Data Reset / 데이터 초기화

모든 사용자 및 세션 데이터를 삭제하고 기본 계정(admin, user1~4)으로 초기화하려면:

### Windows (CMD)
```bash
# 1. 서버가 실행 중이면 먼저 종료 (Ctrl+C)

# 2. data 폴더 삭제
rm -r -fo data

# 3. 서버 재시작 (기본 계정 자동 재생성)
.\gradlew.bat bootRun
```

### Windows (PowerShell)
```powershell
# 1. 서버 종료 후
Remove-Item -Recurse -Force data

# 2. 서버 재시작
.\gradlew.bat bootRun
```

### macOS / Linux
```bash
rm -rf data/
gradle bootRun
```

> 서버 재시작 시 `data/` 폴더가 없으면 자동으로 H2 데이터베이스가 새로 생성되며, admin(admin123) 및 user1\~4(pass1\~4) 기본 계정이 자동 생성됩니다.

---

## Project Structure / 프로젝트 구조

```
shared-editor/
├── src/main/java/com/dsc/sharededitor/
│   ├── SharedEditorApplication.java    # 메인 애플리케이션
│   ├── config/                         # WebSocket, CORS 설정
│   ├── controller/                     # REST API (Auth, Session, Admin)
│   ├── model/                          # JPA 엔티티 (User, TextSession)
│   ├── repository/                     # JPA Repository
│   ├── service/                        # 비즈니스 로직 (UserService, MutexService)
│   └── websocket/                      # WebSocket 핸들러
├── src/main/resources/
│   ├── application.properties          # 서버 설정
│   └── static/                         # 프론트엔드 (HTML, CSS, JS)
├── build.gradle                        # Gradle 빌드 설정
├── start.bat                           # 간편 실행 스크립트
└── USER_MANUAL.md                      # 상세 사용 설명서
```
