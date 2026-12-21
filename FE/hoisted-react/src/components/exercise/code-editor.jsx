import CodeMirror, { EditorView, Decoration, StateField, StateEffect, Prec, keymap } from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { useEffect, useMemo, useRef } from 'react';
import { useTheme } from '@/store/theme';
import { cn } from '@/lib/utils';

const EXTENSIONS = { javascript: [javascript()], typescript: [javascript({ typescript: true })] };

/* Dòng lỗi (số dòng từ bộ chấm): nền đỏ nhạt cho cả dòng, như LeetCode tô dòng gây lỗi */
const setErrorLine = StateEffect.define();
const errorLineMark = Decoration.line({ class: 'cm-error-line' });
const errorLineField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setErrorLine)) continue;
      const n = e.value;
      next = n && n >= 1 && n <= tr.state.doc.lines
        ? Decoration.set([errorLineMark.range(tr.state.doc.line(n).from)])
        : Decoration.none;
    }
    // Học viên sửa code → bỏ tô (lỗi cũ có thể không còn đúng)
    return tr.docChanged ? Decoration.none : next;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const errorLineTheme = EditorView.baseTheme({
  '.cm-error-line': { backgroundColor: 'rgba(220, 38, 38, 0.14)', boxShadow: 'inset 3px 0 0 rgb(220, 38, 38)' },
});

/**
 * Editor JS / TS (CodeMirror 6, đóng gói sẵn — không tải từ CDN). Import qua React.lazy để không nặng bundle chính.
 * errorLine: dòng cần tô đỏ (null = không tô). shortcuts: [{ key: 'Mod-Enter', run }] — phím tắt chạy / nộp bài.
 */
export default function CodeEditor({
  value, onChange, height = '100%', readOnly = false, className, language = 'javascript',
  ariaLabel = 'Trình soạn code', alwaysDark = false, errorLine = null, shortcuts = null,
}) {
  const mode = useTheme((s) => s.mode);
  const viewRef = useRef(null);
  // Phím tắt đọc qua ref → không phải dựng lại extensions mỗi lần handler đổi
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;
  const shortcutKeys = (shortcuts ?? []).map((s) => s.key).join('|');

  // Tên cho vùng contenteditable của CodeMirror — trình đọc màn hình không đọc được <label> rời
  const extensions = useMemo(() => {
    const keys = shortcutKeys ? shortcutKeys.split('|') : [];
    return [
      ...(EXTENSIONS[language] ?? EXTENSIONS.javascript),
      EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
      errorLineField,
      errorLineTheme,
      ...(keys.length ? [Prec.highest(keymap.of(keys.map((key) => ({
        key,
        preventDefault: true,
        run: () => { shortcutsRef.current?.find((s) => s.key === key)?.run(); return true; },
      }))))] : []),
    ];
  }, [language, ariaLabel, shortcutKeys]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setErrorLine.of(errorLine) });
  }, [errorLine]);

  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      onCreateEditor={(view) => { viewRef.current = view; if (errorLine) view.dispatch({ effects: setErrorLine.of(errorLine) }); }}
      extensions={extensions}
      theme={alwaysDark || mode === 'dark' ? oneDark : 'light'}
      height={height}
      readOnly={readOnly}
      basicSetup={{ tabSize: 2, foldGutter: false }}
      className={cn('text-[13px] [&_.cm-editor]:outline-none', className)}
    />
  );
}
