# [S-Call] Hệ thống nhắn tin và gọi thoại / video

Bài tập lớn IT4409 - Nhóm 6 - Mã lớp 172921
Ứng dụng web nhắn tin thời gian thực và gọi thoại / video.

## Mục lục

1.  [Kiến trúc](#1-kiến-trúc)
2.  [Yêu cầu](#2-yêu-cầu)
3.  [Chạy nhanh bằng Docker Compose](#3-chạy-nhanh-bằng-docker-compose)
4.  [Tài khoản demo](#4-tài-khoản-demo-seed-data)
5.  [Cấu trúc thư mục](#5-cấu-trúc-thư-mục)
6.  [Chế độ phát triển (hot-reload)](#6-chế-độ-phát-triển-hot-reload)
7.  [Cloudflare Tunnel (HTTPS công khai)](#7-chạy-trên-cloudflare-tunnel)
8.  [Cuộc gọi qua mạng khác: TURN](#8-cuộc-gọi-qua-mạng-khác-turn-server)
9.  [Lệnh thường dùng](#9-lệnh-thường-dùng)
10. [Xử lý sự cố](#10-xử-lý-sự-cố)
11. [Ghi chú cho Frontend/Backend Dev](#11-ghi-chú-cho-frontendbackend-Dev)

---

## 1. Kiến trúc

```
                      ┌──────────────────────────────────────────────┐
 Trình duyệt ───────► │   frontend (nginx) → cổng 8080               │
 (HTTP/HTTPS)         │   /            → file tĩnh React (SPA)       │
                      │   /api/        → backend:3000  (REST)        │
                      │   /ws          → backend:3000  (WebSocket)   │
                      │   /avatars/, /chat-files/ → minio:9000       │
                      └───────┬───────────────────────┬──────────────┘
                              │                       │
                       ┌──────▼──────┐         ┌──────▼──────┐
                       │  backend    │────────►│   minio     │  (ảnh đại diện, file chat)
                       │ Express+ws  │         └─────────────┘
                       └──────┬──────┘
                              │
                       ┌──────▼──────┐        ┌─────────────┐
                       │  postgres   │        │   coturn    │  (STUN/TURN – UDP 3478 + 49160-49200)
                       └─────────────┘        └─────────────┘

   Tuỳ chọn: cloudflared ──► http://frontend:80   (đưa ra Internet bằng HTTPS)
```

| Service             | Image / Build              | Cổng host (mặc định)          | Vai trò                                                  |
|---------------------|----------------------------|-------------------------------|----------------------------------------------------------|
| `frontend`          | `./frontend` (nginx)       | **8080**                      | SPA + reverse proxy cho API, WebSocket, MinIO            |
| `backend`           | `./backend` (Node 22)      | 3000                          | REST API `/api/v1`, WebSocket `/ws`                      |
| `postgres`          | `postgres:16-alpine`       | 5433                          | CSDL, tự nạp schema + seed khi volume trống              |
| `minio`             | `alpine/minio` (cộng đồng) | 9000 (S3), 9001 (console)     | Lưu file                                                 |
| `minio-init`        | `amazon/aws-cli`           | –                             | Job chạy 1 lần: tạo bucket, nạp ảnh/file mẫu             |
| `coturn`            | `coturn/coturn:4.18.0`     | 3478 UDP/TCP, 49160–49200 UDP | STUN/TURN cho WebRTC                                     |
| `cloudflared`       | `cloudflare/cloudflared`   | –                             | (profile `tunnel`) Cloudflare Tunnel có tên miền riêng   |
| `cloudflared-quick` | `cloudflare/cloudflared`   | –                             | (profile `quick-tunnel`) Tunnel tạm, không cần tài khoản |

Cổng của `backend`, `postgres`, `minio` chỉ mở cho chính máy chạy Docker (`127.0.0.1`) để debug; máy khác trong LAN
truy cập ứng dụng qua cổng 8080 hoặc tên miền Cloudflare Tunnel.

Đặc tả giao tiếp (hợp đồng giữa Frontend và Backend) nằm trong `doc/`:
`[S-Call] openapi.yaml` (REST) và `[S-Call] asyncapi.yaml` (WebSocket/Signaling).

## 2. Yêu cầu

- Docker Desktop (hoặc Docker Engine) có **Docker Compose v2.24+** (dùng `docker compose`, không phải `docker-compose`).
- Còn trống các cổng: 8080, 3000, 5433, 9000, 9001, 3478, 49160–49200 (đổi trong `.env` nếu bị trùng).
- Không cần cài Node.js/PostgreSQL trên máy nếu chỉ chạy bằng Docker.

## 3. Chạy nhanh bằng Docker Compose

```powershell
# 1) Tạo file cấu hình từ mẫu
copy .env.example .env # Linux/macOS: cp .env.example .env

# 2) Build và chạy toàn bộ
docker compose up -d --build

# 3) Kiểm tra (đợi khoảng 30–60 giây cho lần đầu)
docker compose ps
```

Lần chạy đầu Postgres tự thực thi `Database/000_RelationshipTable.sql` (schema) rồi `Database/001_SeedData.sql` (dữ liệu mẫu),
`minio-init` tạo bucket và nạp ảnh/file mẫu.

| Địa chỉ                             | Mô tả                                                                               |
|-------------------------------------|-------------------------------------------------------------------------------------|
| http://localhost:8080               | Ứng dụng (frontend)                                                                 |
| http://localhost:8080/api/v1/health | Kiểm tra backend/DB/MinIO → `{"status":"ok","database":"up","storage":"up"}`        |
| http://localhost:3000/api/v1/health | Gọi thẳng backend (bỏ qua nginx)                                                    |
| http://localhost:9001               | MinIO Console (đăng nhập bằng `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` trong `.env`) |
| `localhost:5433`                    | PostgreSQL (`psql -h localhost -p 5433 -U scall scall`)                             |

> **Lưu ý:** `.env` bị `.gitignore` loại nên không có trong repo. Sau khi clone, bắt buộc phải tạo `.env`
> từ `.env.example` và **đổi các secret** (`JWT_*`, `TURN_SECRET`, mật khẩu DB/MinIO) nếu đưa lên Internet.

### Nạp lại dữ liệu mẫu từ đầu

Script seed chỉ chạy khi volume Postgres còn trống. Muốn reset toàn bộ (xoá cả DB và file MinIO):

```powershell
docker compose down -v
docker compose up -d --build
```

### Dừng

```powershell
docker compose down    # dừng, giữ dữ liệu
docker compose down -v # dừng và xoá dữ liệu
```

### khi đã chạy trên cloudflare tunnel

```powershell
docker compose --profile tunnel down    # dừng, giữ dữ liệu
docker compose --profile tunnel down -v # dừng và xoá dữ liệu
```

## 4. Tài khoản demo (Seed Data)

Mật khẩu chung cho **mọi** tài khoản: `Scall@2026`. Email dạng `<username>@scall.local`.
Mã PIN của hội thoại bị khoá giữa `minhanh` và `hoangnam`: `1234`.

| Username     | Họ tên hiển thị  | Vai trò / trạng thái         | Dùng để demo                                                    |
|--------------|------------------|------------------------------|-----------------------------------------------------------------|
| `superadmin` | Quản trị cấp cao | Super Admin                  | Quản lý admin, toàn quyền, cảnh báo đăng nhập qua email         |
| `admin`      | Admin Hệ Thống   | Admin                        | Quản lý người dùng: khoá / mở khoá, xoá mềm, xem audit log      |
| `minhanh`    | Nguyễn Minh Anh  | User chính                   | Tài khoản trung tâm: có đủ bạn bè, nhóm, cuộc gọi, tin chưa đọc |
| `quocbao`    | Trần Quốc Bảo    | User, bạn của `minhanh`      | Chat 1-1, gọi video, Trưởng nhóm "Nhóm Web"                     |   
| `hoangnam`   | Lê Hoàng Nam     | User, bạn của `minhanh`      | Hội thoại khoá PIN (`1234`), cuộc gọi thoại                     |
| `tuankiet`   | Phạm Tuấn Kiệt   | User, bạn của `minhanh`      | Cuộc gọi bị từ chối, có 2 tin nhắn chưa đọc                     |
| `thutrang`   | Hoàng Thu Trang  | User, bạn của `minhanh`      | Thành viên nhóm, chưa có hội thoại 1 - 1 với `minhanh`          |
| `giahuy`     | Đặng Gia Huy     | Người lạ                     | Tìm kiếm và gửi lời mời kết bạn tới `minhanh`                   |
| `phuongthao` | Đỗ Phương Thảo   | Đã gửi lời mời tới `minhanh` | Chấp nhận / từ chối lời mời kết bạn đến                         |
| `thanhha`    | Ngô Thanh Hà     | Nhận lời mời từ `minhanh`    | Lời mời đang chờ (chiều gửi đi)                                 |
| `vantoan99`  | Bùi Văn Toàn     | Bị `minhanh` chặn            | Tính năng chặn / bỏ chặn người dùng                             |
| `quockhanh`  | Lý Quốc Khánh    | Bị admin khoá (`banned`)     | Đăng nhập thất bại do tài khoản bị khoá; Admin demo Mở khoá     |
| `dinhkhoa`   | Vũ Đình Khoa     | Đã vô hiệu (`deactivated`)   | Tài khoản tự vô hiệu hoá; đăng nhập lại để kích hoạt            |

Dữ liệu hội thoại: 3 chat 1-1 (`minhanh`–`quocbao` có ảnh, tin thu hồi, cuộc gọi video 03:15 có chia sẻ màn hình, cuộc gọi nhỡ;
`minhanh`–`hoangnam` khoá PIN; `minhanh`–`tuankiet` có cuộc gọi bị từ chối), nhóm **"BTL Web 36"** (40 tin nhắn thảo luận tự nhiên để thử phân trang, file `.pdf`/`.zip`, tin của "Người dùng đã xóa") và nhóm **"Nhóm Web"**. Trong **"BTL Web 36"** có sẵn tin đã ghim, cảm xúc và tin trả lời để demo các tính năng này.
Hồ sơ mẫu có giới tính, ngày sinh (và số điện thoại với `minhanh`, `quocbao`). OTP mẫu trong `email_outbox`: `482913`.

> Kịch bản demo chi tiết từng bước: xem phụ lục trong `doc/TestCases.md`.

## 5. Cấu trúc thư mục

```
.
├── docker-compose.yml              # Stack chạy thật (prod): postgres, minio, coturn, backend, frontend, cloudflared
├── docker-compose.dev.yml          # Override cho phát triển (hot-reload)
├── .env.example                    # Mẫu biến môi trường (commit)
├── .env                            # Biến môi trường thật (KHÔNG commit)
├── database/
│   ├── 000_RelationshipTable.sql   # Schema (bảng, index, trigger)
│   └── 001_SeedData.sql            # Dữ liệu mẫu cho demo
├── doc/                            # PRD, OpenAPI, AsyncAPI, ERD, Sequence Diagram, Test Cases
├── docker/minio/seed/              # Ảnh đại diện, file đính kèm mẫu (khớp với seed SQL)
├── backend/                        # Express + ws + pg + minio
│   ├── src/
│   │   ├── index.js                # Khởi động server, gắn route, tắt server an toàn (SIGTERM)
│   │   ├── config.js, db.js, storage.js, turn.js, ws.js, jobs.js
│   │   ├── routes/                 # REST theo openapi.yaml (auth, users, friends, blocks, conversations, messages, calls, admin, dev, health)
│   │   ├── services/               # Nghiệp vụ + truy vấn SQL
│   │   ├── realtime/               # Sự kiện WebSocket theo asyncapi.yaml (chat, typing, unlock, call)
│   │   ├── middleware/, lib/       # Xác thực, PIN unlock, lỗi, validate, mail, upload
│   └── tests/                      # Smoke test từng chặng (stage1..8)
└── frontend/                       # React 19 + Vite + Tailwind 4
    ├── nginx.conf                  # Reverse proxy cho bản prod
    └── src/
        ├── app/                    # App, định tuyến, ngôn ngữ
        ├── features/               # auth, conversations, friends, calls, profile, settings, admin, landing
        └── lib/                    # api.js, socket.js, session.js (gọi REST / WebSocket)
```

## 6. Chế độ phát triển (hot-reload)

Dùng file override `docker-compose.dev.yml`: backend chạy `node --watch`, frontend chạy Vite dev server, mã nguồn được mount từ máy.
Postgres, MinIO, Coturn vẫn chạy như bình thường.

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

- Ứng dụng: http://localhost:5173 (Vite proxy sẵn `/api`, `/ws`, `/avatars`, `/chat-files`).
- API trực tiếp: http://localhost:3000/api/v1/health.
- Sau khi thêm / xoá package trong `package.json`, `node_modules` nằm trong volume riêng nên cần cài lại:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend npm install
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec frontend npm install
```

- Quay lại chế độ chạy thật: `docker compose up -d --build`.

Nếu muốn chạy backend/frontend trực tiếp trên máy (không Docker) vẫn được: chỉ chạy `postgres`, `minio`, `minio-init`, `coturn`
bằng Compose, rồi `npm install && npm run dev` trong `backend/` và `frontend/`.
Khi đó `.env` cần trỏ `localhost` (ví dụ `DATABASE_URL=postgres://scall:...@localhost:5433/scall`, `MINIO_ENDPOINT=localhost`).

## 7. Chạy trên Cloudflare Tunnel

Camera / Micro của trình duyệt **chỉ hoạt động trên HTTPS** (hoặc `localhost`). Để demo gọi video giữa hai thiết bị (ví dụ điện thoại),
cần một địa chỉ HTTPS công khai. Cloudflare Tunnel cung cấp việc này mà không cần mở cổng router.
Nginx của `frontend` là điểm vào duy nhất, nên **chỉ cần một Public Hostname trỏ tới `http://frontend:80`**
(đã bao gồm REST, WebSocket và file MinIO).

### Cách A – Tunnel có tên miền cố định (khuyến nghị)

Yêu cầu: tài khoản Cloudflare và một tên miền đã thêm vào Cloudflare.

1. Vào [Cloudflare Zero Trust](https://one.dash.cloudflare.com) → **Networks → Tunnels → Create a tunnel** → chọn **Cloudflared**, đặt tên (`scall`).
2. Ở bước cài đặt, chọn Docker và sao chép **token** (chuỗi dài sau `--token`).
3. Tab **Routes → Add route**:
   - Subdomain/Domain: ví dụ `scall.example.com`
   - Service: **Type `HTTP`**, **URL `frontend:80`**
   - Thêm Domain và cập nhật DNS do Cloudflare cung cấp vào trang cung cấp dịch vụ tên miền (bao gồm cả DNS của SMTP)
   - Chờ đợi Domain và chứng chỉ SSL/TLS Active
4. Sửa `.env`:

   ```env
   CLOUDFLARE_TUNNEL_TOKEN=<token vừa sao chép>
   PUBLIC_URL=https://scall.example.com
   # MINIO_PUBLIC_URL mặc định = ${PUBLIC_URL}, giữ nguyên
   ```

5. Khởi động cùng profile `tunnel`:

   ```powershell
   docker compose --profile tunnel up -d --build
   ```

6. Mở https://scall.example.com. Kiểm tra: `docker compose logs cloudflared` phải có dòng `Registered tunnel connection`.

Tên miền chính thức: https://scall.comviser.com (chỉ vào được khi máy admin đang mở)

### Cách B – Quick Tunnel (thử nhanh, không cần tài khoản/tên miền)

```powershell
docker compose --profile quick-tunnel up -d --build
docker compose logs cloudflared-quick # tìm dòng https://<ngẫu-nhiên>.trycloudflare.com
```

Mở URL `https://....trycloudflare.com` hiển thị trong log. URL **đổi mỗi lần khởi động lại container**, nên cần đặt lại
`PUBLIC_URL` (và `MINIO_PUBLIC_URL`) trong `.env` rồi chạy lại `docker compose up -d backend` để các link tải file/ảnh có chữ ký
được tạo đúng domain.

### Điểm cần nhớ khi dùng Tunnel

- `PUBLIC_URL` **phải khớp** với địa chỉ người dùng truy cập (dùng để ký URL tải file MinIO - chữ ký bao gồm Host). Sau khi đổi, chạy `docker compose up -d backend`.
- WebSocket đi qua cùng tên miền (`wss://<tên-miền>/ws`), Cloudflare hỗ trợ sẵn, không cần cấu hình thêm.
- Giới hạn upload của Cloudflare gói miễn phí là 100 MB/request; ứng dụng giới hạn file 20 MB nên không ảnh hưởng.
- **Tunnel không chuyển được UDP** → gọi giữa hai mạng khác nhau cần cấu hình TURN ở mục dưới.

## 8. Cuộc gọi qua mạng khác: TURN server

WebRTC truyền âm thanh/hình ảnh trực tiếp (UDP) giữa hai trình duyệt, **không đi qua Cloudflare Tunnel**.
- Hai thiết bị **cùng mạng LAN/Wi-Fi**: hoạt động ngay với cấu hình mặc định (dùng STUN).
- Hai thiết bị **khác mạng** (ví dụ 4G và Wi-Fi): thường cần TURN relay. Chọn một trong hai cách:

### Cách 1 – Dùng Coturn trong Compose (cần IP công khai, khả năng bị nhà mạng chặn cao)

1. Mở/chuyển tiếp (port-forward) trên router về máy chạy Docker: **UDP + TCP 3478** và **UDP 49160–49200**.
   Cho phép trong Windows Firewall.
2. Trong `.env` (thay `203.0.113.10` bằng IP công khai của mạng, xem tại https://ifconfig.me):

   ```env
   TURN_MODE=coturn
   TURN_EXTERNAL_IP=203.0.113.10
   TURN_URLS=turn:203.0.113.10:3478?transport=udp,turn:203.0.113.10:3478?transport=tcp
   ```

3. `docker compose up -d coturn backend`.
4. Backend cấp **credential tạm thời** cho từng người dùng (TURN REST API, HMAC-SHA1 với `TURN_SECRET`, hết hạn sau
   `TURN_CREDENTIAL_TTL_SECONDS`). Frontend lấy `iceServers` từ API (xem OpenAPI) – không nhúng mật khẩu TURN vào mã nguồn.
5. Kiểm tra bằng https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/ (nhập URL TURN và username/credential lấy từ API; cần thấy ứng viên loại `relay`).

### Cách 2 – Dịch vụ TURN bên ngoài (Metered.ca, không cần mở cổng)

Đăng ký gói miễn phí tại https://www.metered.ca/stun-turn, rồi đặt:

```env
TURN_MODE=metered
METERED_APP_NAME=<tên app>
METERED_API_KEY=<api key>
```

Khi đó có thể dừng container `coturn`: `docker compose stop coturn`.

> Nếu không cấu hình TURN, cuộc gọi cùng mạng vẫn bình thường; cuộc gọi khác mạng có thể không kết nối được
> (hiển thị trạng thái "Kết nối thất bại" theo thiết kế).

Kiểm thử TURN / STUN qua: https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/

## 9. Lệnh thường dùng

```powershell
docker compose logs -f backend                      # xem log một service
docker compose restart backend                      # khởi động lại
docker compose up -d --build backend                # build lại sau khi sửa code (chế độ prod)
docker compose exec postgres psql -U scall -d scall # mở psql
docker compose config --quiet                       # kiểm tra cú pháp compose/.env
docker compose ps                                   # trạng thái
```

## 10. Xử lý sự cố

| Triệu chứng                                                 | Nguyên nhân / cách xử lý                                                                 |
|-------------------------------------------------------------|------------------------------------------------------------------------------------------|
| `port is already allocated`                                 | Cổng bị trùng, đổi `FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_PORT`,... trong `.env`.    |
| Đổi seed/schema nhưng dữ liệu không đổi                     | Script init chỉ chạy khi volume trống: `docker compose down -v` rồi `up -d --build`.     |
| Tiếng Việt hiển thị sai khi dùng `psql` trên Windows        | Đặt `$env:PGCLIENTENCODING="UTF8"` trước khi chạy `psql`.                                |
| Ảnh/file tải về lỗi `403 SignatureDoesNotMatch`             | `PUBLIC_URL`/`MINIO_PUBLIC_URL` không khớp địa chỉ, chạy `docker compose up -d backend`. |
| Không bật được camera/micro                                 | Trang không ở HTTPS. Dùng `http://localhost:8080` trên cùng máy, hoặc Cloudflare Tunnel. |
| Gọi khác mạng mãi "đang kết nối"                            | Chưa có TURN khả dụng.                                                                   |
| `minio-init` báo lỗi                                        | MinIO chưa sẵn sàng hoặc sai `MINIO_ROOT_*`. Chạy: `docker compose up -d minio-init`.    |
| Sau khi sửa file `.sh`/`.sql`/`.conf` trên Windows lỗi `\r` | Dự án có `.gitattributes` ép LF; nếu vẫn lỗi, chuyển file sang LF trong editor.          |
| `.env` bị đổi mà container không nhận                       | `docker compose up -d` (tạo lại container); biến chỉ đọc lúc tạo container.              |

## 11. Ghi chú cho Frontend/Backend Dev

**Cảnh báo bảo mật:** với `APP_ENV=development` backend bật `GET /dev/emails` và trường `debugOtp` (để hiển thị OTP / mail cảnh báo
trên màn hình theo yêu cầu demo). Khi công khai ra Internet hãy đổi secret trong `.env`; chỉ giữ chế độ này trong lúc demo.

**Backend** (`backend/`) – đã cài đặt đủ REST theo `doc/[S-Call] openapi.yaml` và sự kiện WebSocket theo
`doc/[S-Call] asyncapi.yaml`.

- Xác thực JWT (access 15 phút + refresh xoay vòng), OTP quên mật khẩu, cảnh báo Super Admin đăng nhập qua email.
- Hồ sơ (giới tính, ngày sinh, số điện thoại chỉ chủ tài khoản thấy), bạn bè, biệt danh, chặn.
- Hội thoại 1-1 (nhắn được cả với người chưa kết bạn, gọi điện chỉ với bạn bè) / nhóm (quyền thành viên: đổi thông tin
  nhóm, ghim tin, gửi tin; tin hệ thống "[Tên] đã rời nhóm"), khoá PIN, cài đặt riêng của từng người (ghim, lưu trữ,
  tắt thông báo, xoá lịch sử).
- Tin nhắn: thu hồi, đã đọc, trả lời, chuyển tiếp, cảm xúc, ghim tin, xoá phía tôi, tìm trong hội thoại và tìm toàn cục;
  tệp đính kèm qua MinIO.
- Cuộc gọi WebRTC: signaling qua `/ws`, `GET /calls/ice-servers` cấp ICE (coturn / Metered / chỉ STUN).
- API quản trị `/admin/*`: thống kê, tìm / lọc theo ngày tạo / sắp theo tên gọi, khoá / mở khoá / xoá người dùng, quản lý Admin (Super Admin), nhật ký thao tác (Admin và Super Admin).
- Job nền (`src/jobs.js`): gửi lại mail lỗi (2 phút/lần, tối đa 3 lần), dọn session / OTP hết hạn và tệp mồ côi (mỗi giờ).
- Tắt server (`docker compose stop`, Ctrl+C): dừng job, kết thúc cuộc gọi đang diễn ra (gửi `call.ended`), đóng WebSocket,
  ghi `last_seen_at`, đóng CSDL (tối đa 10 giây). Backend tắt đột ngột thì lần khởi động sau tự đóng các cuộc gọi còn treo.

Smoke test (Node 22, chạy khi backend đang chạy với `APP_ENV=development`, `MAIL_MODE=dev`):

```powershell
cd backend
node tests/stage1.smoke.mjs                       # mặc định gọi http://localhost:3000
$env:BASE_URL="http://localhost:8080"; node tests/stage6.smoke.mjs   # đi qua nginx
```

| Biến          | Ý nghĩa                                                                                       |
|---------------|-----------------------------------------------------------------------------------------------|
| `BASE_URL`    | Địa chỉ backend hoặc nginx (mặc định `http://localhost:3000`)                                 |
| `MINIO_URL`   | stage1: địa chỉ MinIO để tải thử ảnh đại diện (mặc định `http://localhost:9000`)               |
| `NO_FAKE_IP=1`| Không giả header `CF-Connecting-IP` (bắt buộc khi chạy qua Cloudflare)                       |
| `SKIP_PIN=1`  | Bỏ các kiểm tra PIN dùng tài khoản mẫu (stage3–6)                                             |
| `GRACE_SECONDS`, `EXPECT_TURN=1` | stage6: thời gian chờ kết nối lại của server; bắt buộc có TURN trong ICE   |
| `SUPER=1`     | stage7: chạy thêm phần Super Admin. Đăng nhập `superadmin` gửi mail cảnh báo, chỉ dùng với `MAIL_MODE=dev` |

stage8 kiểm tra các tính năng mở rộng (hồ sơ, biệt danh, cài đặt hội thoại, trả lời / chuyển tiếp, cảm xúc, ghim tin,
quyền nhóm, xoá phía tôi, xoá lịch sử, tìm kiếm toàn cục, lọc Admin, tin rời nhóm, đăng ký kèm ngày sinh / SĐT).

Test tạo tài khoản `tester_*` mới, không sửa dữ liệu mẫu (trừ hội thoại / tin nhắn thử). Các route đăng nhập giới hạn
10 lần/phút/IP, nên chạy hai test liên tiếp qua tên miền công khai cần cách nhau khoảng 1 phút.

**Frontend** (`frontend/`) – Vite + React 19 + Tailwind 4, layout responsive (2 cột desktop / 1 cột mobile), giao diện tiếng Việt /
tiếng Anh. Mọi dữ liệu nghiệp vụ lấy từ API qua `lib/api.js` (gọi `/api/v1`) và `lib/socket.js` (lấy ws-ticket rồi mở WebSocket);
trình duyệt chỉ lưu tuỳ chọn giao diện (ngôn ngữ, sáng / tối, cỡ chữ, tìm kiếm gần đây). Dùng đường dẫn tương đối (`/api/v1`, `/ws`)
để chạy được cả ở localhost lẫn sau Cloudflare Tunnel.

**Tài liệu liên quan:** `doc/[S-Call] Product Requirements Document.pdf`, `doc/[S-Call] Entity Relationship Diagram.pdf`,
`doc/[S-Call] Sequence Diagram.pdf`, `doc/TestCases.md`.

**Ngoài dự án:** Khi triển khai cho nhiều người sử dụng, cần xóa `001_SeedData.sql` và thêm file `001_SuperAdmin.sql` chứa thông tin tài khoản SuperAdmin có mật khẩu đã HASH trước khi Deploy.