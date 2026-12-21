<!--
  MẪU KHÓA HỌC — LearningJS
  Cách dùng: giữ nguyên cấu trúc, thay nội dung ví dụ bằng khóa học của bạn, rồi chọn
  "Tạo khóa từ file" trong trang Khóa học của giảng viên. Phần chú thích này sẽ được bỏ qua.

  #     Tên khóa học (chỉ một dòng)
  Mô tả ngắn / Trình độ (Cơ bản | Trung cấp | Nâng cao) / Giá (0 = miễn phí, hoặc từ 5000)
  Các đoạn sau đó, trước chương đầu tiên = mô tả chi tiết của khóa
  ##    Chương
  ###   Bài học — nội dung bài viết bằng Markdown, tiêu đề bên trong bài dùng ####
  ####  Quiz (không bắt buộc, đặt cuối bài): "Điểm đạt: 70", rồi các câu hỏi:
        Câu 1: …   A. …   *B. … (dấu * = đáp án đúng)   hoặc dòng "Đáp án: A, C"
-->

# Làm quen với JavaScript

Mô tả ngắn: Viết những dòng JavaScript đầu tiên và hiểu cách trình duyệt chạy code của bạn.
Trình độ: Cơ bản
Giá: 0

Khóa học dành cho người mới bắt đầu, chưa cần biết lập trình. Sau khóa học bạn khai báo được biến, dùng đúng kiểu dữ liệu, viết hàm nhỏ và đọc hiểu thông báo lỗi trong DevTools.

## Chương 1: Biến và kiểu dữ liệu

### Bài 1: Khai báo biến với let và const

Biến là cái tên gắn với một giá trị để dùng lại về sau. JavaScript hiện đại có hai cách khai báo chính:

```js
const ten = 'Lan';      // không gán lại được
let tuoi = 20;          // gán lại được
tuoi = tuoi + 1;
console.log(ten, tuoi); // Lan 21
```

Dùng `const` cho mọi biến không cần gán lại, chỉ dùng `let` khi giá trị thật sự thay đổi. Tránh `var`: nó không có phạm vi khối nên dễ gây lỗi khó tìm.

#### Ý chính
- `const` không gán lại được, `let` thì được
- Cả hai đều có phạm vi khối (block scope)
- Không dùng `var` trong code mới

#### Quiz

Điểm đạt: 70

Câu 1: Từ khóa nào khai báo biến KHÔNG gán lại được?
A. let
*B. const
C. var

Câu 2: Những từ khóa nào có phạm vi khối (block scope)? (chọn nhiều đáp án)
A. let
B. const
C. var
Đáp án: A, B

### Bài 2: Các kiểu dữ liệu cơ bản

JavaScript có các kiểu nguyên thủy: `string`, `number`, `boolean`, `null`, `undefined`, `bigint`, `symbol`. Mọi thứ còn lại là `object` (kể cả mảng và hàm).

```js
console.log(typeof 'xin chào'); // "string"
console.log(typeof 42);         // "number"
console.log(typeof true);       // "boolean"
console.log(typeof undefined);  // "undefined"
console.log(typeof null);       // "object" — một lỗi lịch sử của ngôn ngữ
```

> Lưu ý: `typeof null` trả về `"object"`. Muốn kiểm tra null hãy so sánh trực tiếp `x === null`.

## Chương 2: Hàm

### Bài 3: Viết hàm đầu tiên

Hàm gói một đoạn code lại để gọi nhiều lần với dữ liệu khác nhau.

```js
function chao(ten) {
  return `Xin chào, ${ten}!`;
}
const binhPhuong = (x) => x * x;

console.log(chao('Lan'));     // Xin chào, Lan!
console.log(binhPhuong(5));   // 25
```

Hàm mũi tên (arrow function) ngắn gọn hơn và hay dùng cho các hàm nhỏ truyền vào `map`, `filter`. Một hàm tốt chỉ làm một việc và có tên nói rõ việc đó.
