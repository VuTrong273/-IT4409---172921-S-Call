# Tích hợp backend cho phần chat S-Call

Ghi chú cho lần tích hợp tiếp theo. Đối chiếu các hợp đồng trong [OpenAPI](./%5BS-Call%5D%20openapi.yaml) và [AsyncAPI](./%5BS-Call%5D%20asyncapi.yaml) với backend thực tế trước khi nối dữ liệu. Tại thời điểm rà soát, backend trong repo mới đăng ký route health và xử lý heartbeat WebSocket. Chat, nhóm, PIN và cuộc gọi trên frontend đang dùng dữ liệu cục bộ hoặc luồng demo.

## Thứ tự tích hợp

1. **Hội thoại và lịch sử.** Thay dữ liệu demo trong `frontend/src/features/conversations/hooks/useConversations.js` bằng danh sách hội thoại và lịch sử từ API. Tải 20 tin gần nhất khi mở hội thoại, tải thêm khi cuộn lên và giữ nguyên vị trí cuộn. Dùng ID từ server để khôi phục hội thoại đang mở. Đồng bộ tin cuối, số chưa đọc, vị trí tin chưa đọc đầu tiên và trạng thái đã xem.
2. **Gửi và nhận tin nhắn.** Nối WebSocket cho tin đến, đã xem và đang soạn tin. Thêm trạng thái **Đang gửi**, **Đã gửi**, **Gửi thất bại** và **Thử lại**. Xác nhận cách đối chiếu tin tạm với tin server trả về để tránh trùng khi nhận sự kiện hoặc gửi lại. Khi kết nối lại, tải phần dữ liệu bị lỡ trước khi cập nhật danh sách.
3. **Ảnh và tệp.** Dùng API đính kèm theo hợp đồng thực tế. Thêm tiến độ, lỗi tải lên và thao tác thử lại. Kiểm tra giới hạn 20 MB, quyền xem và tải tệp, cùng luồng xem trước ảnh. Dùng ID và URL do backend trả về cho lịch sử, panel ảnh đã chia sẻ và kết quả tìm kiếm.
4. **Tìm kiếm và thao tác tin nhắn.** Nối tìm trong hội thoại qua API để tìm được cả tin chưa tải. Thống nhất hỗ trợ tìm toàn bộ hội thoại theo bốn tab **Tất cả**, **Liên hệ**, **Tin nhắn**, **File**. Kết quả tin hoặc tệp cần mở đúng hội thoại và tải đến vị trí tin, đồng thời giữ từ khóa và tab đang chọn. Đối chiếu hợp đồng cho trả lời, chuyển tiếp, cảm xúc, ghim, thu hồi, xóa phía mình và xóa lịch sử. Xác nhận thêm các thao tác ghim hội thoại, lưu trữ, tắt thông báo và biệt danh nếu backend chưa có endpoint.
5. **Nhóm và PIN.** Đọc vai trò **Trưởng nhóm** (`admin`) và **Thành viên** (`member`) từ backend. Kiểm tra quyền thêm, xóa thành viên và các quyền tùy chỉnh gồm đổi tên hoặc ảnh nhóm, ghim và gửi tin. Khi trưởng nhóm rời đi, xác nhận backend chuyển quyền cho thành viên đang hoạt động đã vào nhóm sớm nhất trong cùng giao dịch. Nối API đặt, mở và tắt PIN. Kiểm tra giới hạn nhập sai và quyền truy cập ở cả lịch sử, kết quả tìm kiếm và tệp đính kèm.
6. **Cuộc gọi.** Thay luồng demo trong `frontend/src/features/calls/usePreviewCalls.js` bằng signaling theo AsyncAPI và cấu hình ICE server. Nối trạng thái đổ chuông, nhận, từ chối, nhỡ và kết thúc. Kiểm tra mic, camera, chia sẻ màn hình và lịch sử cuộc gọi trong chat.

## Checklist trước khi hoàn thành

- [ ] Hai tài khoản thấy cùng một cuộc trò chuyện và nhận tin theo thời gian thực. Tải lại trang vẫn giữ được lịch sử và trạng thái đã xem.
- [ ] Mất mạng giữa lúc gửi hoặc tải tệp có trạng thái lỗi rõ ràng. Thử lại không tạo tin trùng.
- [ ] Cuộn tải lịch sử không nhảy vị trí. Bấm kết quả tìm kiếm đi đến đúng tin, kể cả tin chưa từng tải.
- [ ] Hội thoại đang khóa không lộ đoạn trích, ảnh hoặc tệp trong tìm kiếm. Tài khoản đã rời nhóm và thành viên thường được kiểm tra quyền trên server.
- [ ] Đổi quyền nhóm, thêm hoặc xóa thành viên và chuyển trưởng nhóm cập nhật trên các tài khoản liên quan.
- [ ] Hai trình duyệt gọi được qua mạng khác nhau. Cuộc gọi kết thúc, nhỡ hoặc bị từ chối đều có bản ghi phù hợp.
- [ ] Trên điện thoại, kiểm tra bàn phím, nút quay lại sidebar, kết quả tìm kiếm, panel nhóm và xem ảnh.
