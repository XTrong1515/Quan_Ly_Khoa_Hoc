import { docxToHtml, htmlToMarkdown, fileToMarkdown, ImportError } from '@/lib/import-lesson-file';
import { docxLines } from '@/lib/quiz-import';
import { segmentCourse, finishTemplate, readTemplateMarkdown } from '@/lib/course-template';

/*
 * Đọc file mẫu khóa học (Word / Markdown) trên trình duyệt → bản nháp theo lib/course-template.js. Không gọi AI.
 * Word: chia theo phần tử của tài liệu (Tiêu đề 1–3 hoặc đoạn "Chương 1:", "Bài 1:"), nội dung bài chuyển sang Markdown
 * như khi nhập bài học, phần Quiz đọc bằng bộ đọc quiz của Word (nhận cả đáp án in đậm, danh sách tự đánh chữ A, B…).
 */

const MB = 1024 * 1024;
export const TEMPLATE_ACCEPT = '.docx,.md,.markdown,.txt';
export { ImportError };

const containerOf = (els) => {
  const div = document.createElement('div');
  els.forEach((el) => div.appendChild(el.cloneNode(true)));
  return div;
};

async function readDocxTemplate(file) {
  const { html, notices } = await docxToHtml(file);
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const blocks = [...body.children].map((el) => {
    const h = /^H([1-6])$/.exec(el.nodeName);
    return h ? { kind: 'heading', level: Number(h[1]), text: el.textContent.trim(), value: el } : { kind: 'text', text: el.textContent.trim(), value: el };
  });
  // segmentCourse cần render đồng bộ: gom phần tử trước, chuyển sang Markdown sau
  const pending = [];
  const render = {
    content: (els) => { const slot = { els, md: '' }; pending.push(slot); return `\uE001${pending.length - 1}\uE001`; },
    quiz: (els) => docxLines(containerOf(els)).text,
  };
  const result = segmentCourse(blocks, render);
  for (const slot of pending) slot.md = slot.els.length ? (await htmlToMarkdown(containerOf(slot.els).innerHTML)).trim() : '';
  const fill = (s) => s.replace(/\uE001(\d+)\uE001/g, (_, i) => pending[Number(i)].md);
  result.draft.description = fill(result.draft.description);
  for (const s of result.draft.sections) for (const l of s.lessons) l.content = fill(l.content);
  return { ...finishTemplate(result), notices: [...notices, ...result.notices] };
}

/** @returns {Promise<{ draft, problems, notices, isTemplate, missing }>} */
export async function readCourseTemplate(file) {
  const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
  if (ext === 'docx') return readDocxTemplate(file);
  if (['md', 'markdown', 'txt'].includes(ext)) {
    const { markdown, notices } = await fileToMarkdown(file, { maxBytes: 5 * MB });
    const result = readTemplateMarkdown(markdown);
    return { ...result, notices: [...notices, ...result.notices] };
  }
  throw new ImportError('Chỉ đọc được file Word (.docx), Markdown (.md) hoặc PDF.');
}
