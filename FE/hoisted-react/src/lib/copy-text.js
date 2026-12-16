/** Sao chép vào clipboard; trả false nếu trình duyệt từ chối (không có quyền, trang không HTTPS…). */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
