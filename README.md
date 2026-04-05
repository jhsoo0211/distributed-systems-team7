# 📝 Distributed Shared Text Editor (Team 7)

**Konkuk University Distributed Systems Term Project** **건국대학교 분산시스템 및 컴퓨팅 텀 프로젝트**

---

## 👥 Team Information / 팀 정보
* **Member 1**: [정현수 / 202315055]
* **Member 2**: [최지민 / 202315326]
* **Role**: Backend (Spring Boot), Frontend (React), Distributed Algorithm

---

## 🛠 Tech Stack / 기술 스택
* **Language**: Java 17
* **IDE**: IntelliJ IDEA (Requirements Complied)
* **Framework**: Spring Boot (Backend), Vanilla JavaScript (Frontend)
* **Communication**: WebSocket (STOMP)
* **Database**: H2 (Filed-base)

---

## 🚀 Key Features / 주요 기능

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
* **Distributed Mutual Exclusion Algorithm** 직접 구현
* 편집 세션 내 특정 영역(Critical Section)에 대한 동시 편집 제한 및 정합성 보장

---

## 💻 How to Run / 실행 방법

### Server (Spring Boot)
1. IntelliJ IDEA에서 프로젝트를 엽니다.
2. 메인 애플리케이션 파일을 실행하거나 터미널에서 다음 명령어를 입력합니다.
   ```bash
   ./gradlew bootRun

3. 다음과 같이 80프로가 되면, 4번으로 넘어간다 
<==========---> 80% EXECUTING [1m 22s]

4. 서버가 시작되면 브라우저에서 **http://localhost:8080** 으로 접속합니다.
