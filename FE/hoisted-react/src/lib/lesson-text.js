/** Nội dung bài cũ soạn bằng HTML, bài mới soạn bằng Markdown — phân biệt theo thẻ mở đầu. */
export const looksLikeHtml = (s) => /^\s*<(p|div|h[1-6]|ul|ol|section|article|span|strong|em|br|pre|blockquote|table|img)\b/i.test(s);

/** Số phút đọc ước lượng: chữ 200 từ / phút; code đọc chậm hơn, tính 12 dòng / phút. Tối thiểu 1. */
export function readingMinutes(content) {
  const source = String(content ?? '');
  let codeLines = 0;
  const prose = source.replace(/```[\s\S]*?(```|$)/g, (block) => {
    codeLines += Math.max(0, block.split('\n').length - 2);
    return ' ';
  }).replace(/<[^>]+>/g, ' ');
  const words = prose.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200 + codeLines / 12));
}
