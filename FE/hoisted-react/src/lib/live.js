/*
 * Dữ liệu người khác có thể đổi bất cứ lúc nào (duyệt khóa, đơn hàng, đánh giá…) phải tự hiện, không bắt tải lại trang.
 * Trải vào useQuery: useQuery({ queryKey, queryFn, ...LIVE }). Tab đang ẩn thì tạm dừng, mở lại tab là cập nhật ngay.
 * meta.live: query đang hiện cũng được tải lại ngay sau mọi thao tác ghi (lib/query-client.js).
 *
 * Lần tự tải lại có thể lỗi (rớt mạng): trang dùng `isLoadingError` (chưa có gì để hiện) thay cho `isError`,
 * nếu không cả trang — kèm chữ đang gõ — bị thay bằng khung báo lỗi.
 */

/** Trang quản lý và trang cá nhân. */
export const LIVE = { refetchInterval: 15_000, meta: { live: true } };

/** Trang công khai: ít đổi hơn, nhiều người mở hơn. */
export const BROWSE = { staleTime: 15_000, refetchInterval: 30_000, meta: { live: true } };
