# APP Tô màu — Bé vui tô màu

Ứng dụng tô màu tương tác dành cho trẻ 2–5 tuổi, nằm trong dự án **APP chung**.
Bé chọn tranh, chọn màu, chạm để tô từng mảng, hoặc dùng cọ vẽ tự do; luôn có **Mẫu màu** lớn bên cạnh để bé nhìn và tô theo.

## Tính năng

- **202 tranh** thuộc **20 chủ đề** (178 tranh AI FLUX + 24 tranh Openclipart có bản màu gốc). Có thêm chủ đề **Chữ cái và chữ số**.
- **Tô màu bằng cách chạm** (flood fill): chạm vào một mảng trắng là cả mảng được tô màu đã chọn.
- **Cọ vẽ tự do** với cỡ cọ điều chỉnh được.
- **Tẩy màu** bằng cọ tẩy cỡ điều chỉnh được: tẩy sạch màu về nền trắng, vẫn giữ nét gốc; có hoàn tác.
- **Bảng 16 màu** tươi sáng, thân thiện với trẻ nhỏ.
- **Mẫu màu lớn** hiển thị ngay trong góc ảnh cần tô (bấm vào để xem toàn màn hình).
- **Thanh công cụ (Tô, Cọ, Tẩy, Lùi, Lại, Lưu + cỡ cọ/tẩy) đặt ngay trên tiêu đề**, không cần cuộn màn hình; cột bên trái chỉ còn bảng màu gọn.
- **Hoàn tác**, **Tô lại**, **Lưu tranh** (tải ảnh PNG về máy).
- **Đánh dấu ⭐** các tranh bé đã tô xong, lưu tiến độ trong trình duyệt.
- **Âm thanh vui** khi tô màu / lưu tranh (có nút bật/tắt).
- Giao diện tiếng Việt, nút lớn, chạy tốt trên máy tính, tablet và điện thoại.

## Cách chạy

Cách nhanh nhất trên Windows: **bấm đúp `start.bat`** — ứng dụng sẽ mở trình duyệt tại `http://127.0.0.1:5190/`.

Hoặc chạy thủ công:

```bash
# Cách 1: Python
python -m http.server 5190 --bind 127.0.0.1

# Cách 2: Node.js
node serve.mjs
```

Sau đó mở `http://127.0.0.1:5190/`.

> Lưu ý: nên mở qua địa chỉ `http://127.0.0.1:5190/` (không mở trực tiếp file `index.html` bằng `file://`) để trình duyệt cho phép đọc/ghi canvas khi tô màu và lưu tranh.

## Cấu trúc thư mục

```
APP To mau/
├─ index.html          # giao diện ứng dụng
├─ styles.css          # giao diện thân thiện trẻ nhỏ
├─ app.js              # logic tô màu, cọ vẽ, lưu tranh, tiến độ
├─ data/
│  ├─ pages.js         # danh sách 202 tranh (window.APP_DATA)
│  └─ pages.json       # cùng dữ liệu dạng JSON
├─ assets/
│  ├─ bw/              # 202 tranh đen trắng để tô (PNG)
│  ├─ color/           # 202 tranh mẫu màu (JPG)
│  └─ thumbs/          # ảnh thu nhỏ cho thư viện tranh
├─ scripts/
│  └─ build_assets.py  # tạo lại assets từ manifest của APP Tranh to mau
├─ serve.mjs           # máy chủ tĩnh (Node.js)
└─ start.bat           # mở nhanh trên Windows
```

## Tạo lại dữ liệu tranh

Khi bộ tranh trong `D:\APP Tranh to mau` thay đổi (thêm/sửa tranh, đổi tiêu đề…), chạy:

```bash
python "D:\APP chung\APP To mau\scripts\build_assets.py"
```

Script đọc `D:\APP Tranh to mau\tools\manifest.json` rồi tạo lại `assets/` và `data/pages.js`.

## Kiểm thử nội bộ

```bash
node tests/e2e.mjs
```

Script dùng Edge headless + Chrome DevTools Protocol để kiểm tra 31 mục: dữ liệu 202 tranh, tải đủ ảnh, lọc chủ đề, mở tranh, tô màu, cọ vẽ (giữ nét gốc), con trỏ cọ/xô, tẩy màu + hoàn tác, thanh công cụ nằm trên tiêu đề không cuộn, tô lại, lưu tranh, mẫu màu lớn, in tranh dọc/ngang, Ctrl+P, chuyển trang, lưu tiến độ, âm thanh, trang không vuông, giao diện mobile và lỗi console. Ảnh chụp minh chứng nằm trong `tests/screenshots/`.

## Xuất bản

- GitHub: https://github.com/monitor001/app-to-mau
- GitHub Pages: https://monitor001.github.io/app-to-mau/

## Ghi chú

- Ứng dụng chạy hoàn toàn offline, không cần internet, không gửi dữ liệu ra ngoài.
- Tiến độ và âm thanh được lưu trong `localStorage` của trình duyệt.
- Có thể thêm ứng dụng này vào **Siêu App** (`APP Sieu App`) bằng cách thêm một mục vào `src/apps-registry.js` và một dòng vào `scripts/bundle-all.mjs`.
