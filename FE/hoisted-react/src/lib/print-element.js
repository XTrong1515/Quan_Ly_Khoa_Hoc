/**
 * In (hoặc lưu PDF) riêng một phần tử, kể cả khi nó nằm trong <dialog>: chép sang iframe ẩn rồi in iframe đó.
 * In thẳng trang thì trình duyệt in cả trang phía sau và cắt nội dung theo chiều cao hộp thoại.
 * iframe không có class `dark` nên bản in luôn là nền trắng chữ đen.
 */
export async function printElement(element, title) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none;z-index:-1';
  document.body.append(frame);
  const doc = frame.contentDocument;
  doc.documentElement.lang = 'vi';
  doc.title = title;

  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((node) => doc.importNode(node, true));
  const page = doc.createElement('style');
  page.textContent = `@page { size: A4; margin: 12mm 0; } @page :first { margin-top: 0; }
    html, body { background: #fff; margin: 0; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`;
  const loading = styles.filter((n) => n.tagName === 'LINK').map((n) => new Promise((done) => { n.onload = done; n.onerror = done; }));
  doc.head.append(...styles, page);
  doc.body.append(doc.importNode(element, true));

  const images = [...doc.images].filter((img) => !img.complete).map((img) => new Promise((done) => { img.onload = done; img.onerror = done; }));
  // Ảnh / CSS treo mạng thì vẫn in sau 4 giây
  await Promise.race([Promise.all([...loading, ...images]).then(() => doc.fonts.ready), new Promise((done) => { setTimeout(done, 4000); })]);
  frame.contentWindow.onafterprint = () => setTimeout(() => frame.remove(), 0);
  frame.contentWindow.print();
}
