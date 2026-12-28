"""Build APP Tô màu assets from the coloring-book manifest.

Source: D:\\APP Tranh to mau\\tools\\manifest.json (bw + color per page)
Output: assets/bw/*.png, assets/color/*.jpg, assets/thumbs/*.jpg, data/pages.js
"""
import json
import os
import shutil

from PIL import Image

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = r"D:\APP Tranh to mau"
MANIFEST = os.path.join(SRC, "tools", "manifest.json")


def main():
    manifest = json.load(open(MANIFEST, encoding="utf-8"))
    topics = manifest.get("topics", [])
    topic_names = {t["id"]: t["name"] for t in topics}
    for d in ("bw", "color", "thumbs"):
        os.makedirs(os.path.join(APP, "assets", d), exist_ok=True)
    os.makedirs(os.path.join(APP, "data"), exist_ok=True)

    pages = []
    for p in manifest["pages"]:
        pid = p["id"]
        bw_src = os.path.join(SRC, p["bw"]["file"])
        color_src = os.path.join(SRC, p["color"]["file"])
        if not os.path.isfile(bw_src) or not os.path.isfile(color_src):
            print("skip missing", pid)
            continue
        bw_dst = os.path.join(APP, "assets", "bw", pid + ".png")
        shutil.copyfile(bw_src, bw_dst)

        im = Image.open(color_src).convert("RGB")
        im.save(os.path.join(APP, "assets", "color", pid + ".jpg"), "JPEG", quality=88, optimize=True)
        th = im.copy()
        th.thumbnail((256, 256), Image.LANCZOS)
        th.save(os.path.join(APP, "assets", "thumbs", pid + ".jpg"), "JPEG", quality=85, optimize=True)

        pages.append({
            "id": pid,
            "title": p.get("title", pid),
            "topic": p.get("topic", ""),
            "topicName": topic_names.get(p.get("topic", ""), p.get("topic", "")),
            "credit": p.get("credit", ""),
            "bw": f"assets/bw/{pid}.png",
            "color": f"assets/color/{pid}.jpg",
            "thumb": f"assets/thumbs/{pid}.jpg",
        })

    data = {
        "bookTitle": manifest.get("book_title", "Trang Tô Màu Cho Bé"),
        "topics": topics,
        "pages": pages,
    }
    with open(os.path.join(APP, "data", "pages.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    with open(os.path.join(APP, "data", "pages.js"), "w", encoding="utf-8") as f:
        f.write("window.APP_DATA = ")
        json.dump(data, f, ensure_ascii=False)
        f.write(";\n")
    print(f"built {len(pages)} pages, {len(topics)} topics -> {APP}")


if __name__ == "__main__":
    main()
