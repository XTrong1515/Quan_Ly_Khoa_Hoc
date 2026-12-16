import { Children, createContext, isValidElement, useContext, useId, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertTriangle, Check, Info, Lightbulb, OctagonAlert } from 'lucide-react';
import { RichContent } from '@/components/rich-content.jsx';
import { looksLikeHtml } from '@/lib/lesson-text';
import { cn } from '@/lib/utils';
import { LessonCode } from './lesson-code.jsx';

/*
 * Trình bày tài liệu bài học (Markdown). Chữ của tác giả giữ nguyên; trang chỉ nhận ra CẤU TRÚC có sẵn:
 *   - Danh sách ngay dưới tiêu đề "Ý chính" / "Ghi nhớ" / "Tóm tắt"… → bảng ý chính, tick được từng ý.
 *     Mục dạng "thuật ngữ: giải thích" được tách thành 2 cột.
 *   - Trích dẫn mở đầu bằng "Lưu ý:", "Mẹo:", "Cảnh báo:" hoặc [!NOTE] / [!TIP] / [!WARNING] → khung ghi chú.
 *   - Khối ```js → đánh số dòng, chạy và sửa được tại chỗ.
 * Không dùng raw HTML (react-markdown bỏ qua), nội dung HTML cũ đi qua RichContent (DOMPurify).
 */

const KEYPOINT_TITLE = /^(các )?(ý chính|điểm chính|ghi nhớ|cần nhớ|tóm tắt|tổng kết|key (points|takeaways))(?!\p{L})/iu;
const CALLOUTS = {
  note:    { Icon: Info,          cls: 'border-accent/25 bg-accent/5',   tone: 'text-accent',  label: 'Lưu ý' },
  tip:     { Icon: Lightbulb,     cls: 'border-success/25 bg-success/5', tone: 'text-success', label: 'Mẹo' },
  warning: { Icon: AlertTriangle, cls: 'border-warn/30 bg-warn/5',       tone: 'text-warn',    label: 'Cảnh báo' },
  caution: { Icon: OctagonAlert,  cls: 'border-danger/25 bg-danger/5',   tone: 'text-danger',  label: 'Dễ sai' },
};
const CALLOUT_START = [
  [/^\[!(note|important|info)\]\s*/i, 'note'], [/^\[!tip\]\s*/i, 'tip'], [/^\[!warning\]\s*/i, 'warning'], [/^\[!caution\]\s*/i, 'caution'],
  [/^(lưu ý|ghi chú)\s*:\s*/i, 'note'], [/^(mẹo|gợi ý)\s*:\s*/i, 'tip'], [/^(cảnh báo|chú ý)\s*:\s*/i, 'warning'], [/^(dễ sai|lỗi thường gặp)\s*:\s*/i, 'caution'],
];

const textOf = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join(''));
const isEl = (node, ...names) => node?.type === 'element' && names.includes(node.tagName);

/** "const: không gán lại được" → [thuật ngữ][giải thích]. Không khớp thì để nguyên cả câu. */
function splitTerm(li) {
  if (li.children.length === 1 || li.children.filter((c) => c.type !== 'text' || c.value.trim()).length === 1) {
    const only = li.children.find((c) => isEl(c, 'p'));
    if (only) li.children = only.children; // danh sách thưa: bỏ lớp <p> bọc ngoài
  }
  const [first, second, ...rest] = li.children;
  let term = null;
  let desc = null;
  if (first?.type === 'text') {
    const m = /^([^:.!?]{1,36}):\s+(\S[\s\S]*)$/.exec(first.value);
    if (m) { term = [{ type: 'text', value: m[1] }]; desc = [{ type: 'text', value: m[2] }, ...li.children.slice(1)]; }
  } else if (isEl(first, 'code', 'strong') && second?.type === 'text' && /^\s*:\s+/.test(second.value)) {
    term = first.children;
    desc = [{ type: 'text', value: second.value.replace(/^\s*:\s+/, '') }, ...rest];
  }
  if (!term) return false;
  const label = term.map(textOf).join('');
  const isCode = isEl(first, 'code') || /^[a-z_$][\w$.]*(\(.*\))?$|^\(.*\)$/.test(label);
  li.children = [
    { type: 'element', tagName: isCode ? 'code' : 'strong', properties: { dataTerm: '' }, children: term },
    { type: 'element', tagName: 'span', properties: {}, children: desc },
  ];
  return true;
}

function rehypeLesson() {
  return (tree) => {
    const blocks = tree.children.filter((n) => n.type === 'element');

    // Trang đã có h1 → tiêu đề cao nhất của tác giả thành h2, các cấp khác giữ khoảng cách
    const heads = blocks.filter((n) => /^h[1-6]$/.test(n.tagName));
    const shift = heads.length ? 2 - Math.min(...heads.map((h) => Number(h.tagName[1]))) : 0;
    heads.forEach((h) => { h.tagName = `h${Math.min(6, Math.max(2, Number(h.tagName[1]) + shift))}`; });

    if (isEl(blocks[0], 'p') && blocks.length > 1) blocks[0].properties.dataLead = '';

    blocks.forEach((node, i) => {
      if (isEl(node, 'ul') && heads.includes(blocks[i - 1]) && KEYPOINT_TITLE.test(textOf(blocks[i - 1]).trim())) {
        const items = node.children.filter((c) => isEl(c, 'li'));
        items.forEach((li) => { li.properties.dataPoint = textOf(li).trim(); });
        const split = items.map(splitTerm);
        node.properties.dataKeypoints = split.some(Boolean) ? 'terms' : 'plain';
      }
      if (isEl(node, 'blockquote')) {
        const p = node.children.find((c) => isEl(c, 'p'));
        const lead = p?.children[0];
        const inner = lead?.type === 'text' ? lead : isEl(lead, 'strong') ? lead.children[0] : null;
        const hit = inner?.type === 'text' && CALLOUT_START.find(([re]) => re.test(inner.value));
        if (hit) {
          // Nhãn đã thành tiêu đề của khung → phần còn lại bắt đầu câu mới
          const text = inner.value.replace(hit[0], '');
          inner.value = text.charAt(0).toUpperCase() + text.slice(1);
          node.properties.dataCallout = hit[1];
        }
      }
    });
  };
}

/** { points: string[], onToggle(text, checked) } — trang học cấp để nhớ ý đã nắm; xem trước thì tự giữ tạm. */
const PointsContext = createContext(null);

function KeyPoints({ layout, children }) {
  const shared = useContext(PointsContext);
  const [local, setLocal] = useState([]);
  const id = useId();
  const points = shared?.points ?? local;
  const toggle = shared?.onToggle ?? ((text, on) => setLocal((l) => (on ? [...l, text] : l.filter((x) => x !== text))));
  const items = Children.toArray(children).filter(isValidElement);
  const done = items.filter((li) => points.includes(li.props['data-point'])).length;

  return (
    <div data-keypoints-panel className="mb-7 mt-4 overflow-hidden rounded-lg border border-edge bg-bg-1">
      <ul data-plain className="divide-y divide-line">
        {items.map((li, i) => {
          const text = li.props['data-point'];
          const checked = points.includes(text);
          const inputId = `${id}-${i}`;
          return (
            <li key={text ?? i} className={cn('transition-colors', checked ? 'bg-success/5' : 'hover:bg-bg-2')}>
              <label htmlFor={inputId} className="flex cursor-pointer items-start gap-3.5 px-4 py-3.5 sm:px-5">
                <span className="relative mt-[4px] h-[18px] w-[18px] shrink-0">
                  <input id={inputId} type="checkbox" checked={checked} onChange={(e) => toggle(text, e.target.checked)}
                    className="peer block h-full w-full cursor-pointer appearance-none rounded-sm border border-ink-3 bg-bg-1 transition-colors checked:border-success checked:bg-success" />
                  <Check className="pointer-events-none absolute inset-0 m-auto h-3 w-3 text-success-ink opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
                </span>
                <span className={cn('lesson-point min-w-0 flex-1',
                  layout === 'terms' && 'grid gap-x-5 gap-y-0.5 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] [&>:only-child]:col-span-full')}>
                  {layout === 'terms' && !Children.toArray(li.props.children).some((c) => c?.props && 'data-term' in c.props)
                    ? <span>{li.props.children}</span> : li.props.children}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line bg-bg-2/60 px-4 py-2.5 text-[13px] text-ink-3 sm:px-5">
        {done === items.length
          ? <span className="font-medium text-success">Bạn đã nắm cả {items.length} ý.</span>
          : <>Tick ý bạn đã nắm. <span className="tabular-nums text-ink-2">{done}/{items.length}</span></>}
      </div>
    </div>
  );
}

function Pre({ node }) {
  const code = node?.children?.[0];
  const lang = (code?.properties?.className ?? []).find((c) => String(c).startsWith('language-'))?.slice(9);
  const source = textOf(code ?? { children: [] }).replace(/\n$/, '');
  // key: nội dung đổi (sang bài khác, giảng viên sửa bản nháp) → bỏ bản đang sửa / kết quả cũ
  return <LessonCode key={source} source={source} lang={lang} />;
}

const components = {
  pre: Pre,
  ul: ({ node, children, ...props }) => (props['data-keypoints']
    ? <KeyPoints layout={props['data-keypoints']}>{children}</KeyPoints>
    : <ul {...props}>{children}</ul>),
  li: ({ node, ...props }) => <li {...props} />,
  blockquote: ({ node, children, ...props }) => {
    const kind = CALLOUTS[props['data-callout']];
    if (!kind) return <blockquote {...props}>{children}</blockquote>;
    const { Icon, cls, tone, label } = kind;
    return (
      <aside className={cn('my-6 flex gap-3.5 rounded-lg border px-4 py-4 sm:px-5 [&_p:last-child]:mb-0', cls)}>
        <Icon className={cn('mt-[3px] h-5 w-5 shrink-0', tone)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className={cn('!mb-1 text-[14px] font-semibold', tone)}>{label}</p>
          {children}
        </div>
      </aside>
    );
  },
  table: ({ children }) => (
    <div tabIndex={0} role="region" aria-label="Bảng" className="my-6 overflow-x-auto rounded-lg border border-edge bg-bg-1">
      <table className="w-full border-collapse text-[15px]">{children}</table>
    </div>
  ),
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>,
  img: ({ src, alt }) => <img src={src} alt={alt ?? ''} loading="lazy" className="my-6 h-auto max-w-full rounded-lg border border-edge" />,
};

export function LessonProse({ content, points, onTogglePoint, className }) {
  const ctx = useMemo(() => (onTogglePoint ? { points: points ?? [], onToggle: onTogglePoint } : null), [points, onTogglePoint]);
  if (!content) return null;
  if (looksLikeHtml(content)) return <RichContent content={content} className={cn('text-[16px] leading-[1.75]', className)} />;
  return (
    <PointsContext.Provider value={ctx}>
      <div className={cn('lesson-prose', className)}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeLesson]} components={components}>{content}</ReactMarkdown>
      </div>
    </PointsContext.Provider>
  );
}
