# Footage Toolkit

ค้น B-roll และ stock motion จาก Pexels, Pixabay และ Coverr แล้วบันทึก MP4 ที่เลือกพร้อม `source.json` เพื่อใช้ใน 990 Studio, CapCut หรือโปรแกรมตัดต่ออื่น เครื่องมือนี้รันบนเครื่องด้วย Node.js 22 ขึ้นไป

Search stock video through the official provider APIs. Download one selected MP4 at a time with its source and license record. The CLI and local MCP server use the same implementation and need no npm dependencies.

## ลองทันทีโดยไม่ต้องมี API key

```sh
git clone https://github.com/metafxclub/footage-toolkit.git
cd footage-toolkit
node bin/footage.mjs sources
node bin/footage.mjs download --from examples/free-samples.json --id pexels:34555292
```

คำสั่งสุดท้ายโหลดช็อตคนตัดวิดีโอจากหน้า Download ของ Pexels ลง `footage-output/` พร้อมไฟล์บันทึกต้นทาง ตัวอย่างแนวตั้งอีกไฟล์ใช้ ID `pexels:40839098` ตัวอย่างใน Git เป็นลิงก์ไปที่ผู้ให้บริการ ผู้ใช้แต่ละคนดาวน์โหลดไฟล์จากต้นทางเอง

## ค้นช็อตของคุณ

1. คัดลอก `.env.example` เป็น `.env` แล้วกรอก API key ของเว็บที่ต้องการใช้ที่เครื่องของคุณ ใช้เว็บเดียวได้เลย ไฟล์ `.env` ถูกละเว้นจาก Git
2. ค้นตามภาพที่ต้องการ เช่น `Bangkok street market at night` แล้วเลือกจากหน้าต้นทาง

```sh
node --env-file-if-exists=.env bin/footage.mjs search --query "Bangkok street market" --orientation portrait --out results.json
node --env-file-if-exists=.env bin/footage.mjs search --provider pixabay --kind motion --query "digital network" --out motion.search.json
node bin/footage.mjs download --from results.json --id pexels:34555292
```

ใช้ ID ที่ได้จริงจากผลค้นบรรทัดแรก พิมพ์ `node bin/footage.mjs --help` เพื่อดูตัวกรอง `--limit` และ `--page` ตั้งชื่อไฟล์ผลค้นใหม่เมื่อต้องการเก็บคำค้นใหม่ ผลค้นแนวตั้งจากผู้ให้บริการบางรายถูกกรองหลังรับผล จึงอาจได้จำนวนน้อยกว่าที่ขอ

| ผู้ให้บริการ | คีย์ | ข้อจำกัดเริ่มต้น |
| --- | --- | --- |
| [Pexels](https://www.pexels.com/api/) | `PEXELS_API_KEY` | 200 คำขอ/ชม. และ 20,000 คำขอ/เดือน แสดงต้นทางและชื่อผู้สร้างในผลค้น [เอกสาร API](https://www.pexels.com/api/documentation/) |
| [Pixabay](https://pixabay.com/api/docs/) | `PIXABAY_API_KEY` | 100 คำขอ/60 วินาที ค้นได้ทั้ง `film` และ `animation` เครื่องมือเก็บผลค้น 24 ชม. และแสดงลิงก์ต้นทางในผลลัพธ์ |
| [Coverr](https://coverr.co/developers/) | `COVERR_API_KEY` | Demo 50 คำขอ/ชม. ให้เครดิต Coverr ในแอปที่แสดงผล [โควตา](https://api.coverr.co/docs/start/) · [ใบอนุญาต](https://coverr.co/license) |

ผลค้นระบุชื่อผู้สร้างเมื่อ API ส่งมา พร้อมลิงก์หน้าคลิปและเงื่อนไขของคลัง ดาวน์โหลดหนึ่งไฟล์ต่อคำสั่ง สูงสุด 500 MiB ต่อไฟล์ ตัวเลขโควตาในตารางใช้กับคำขอ API ส่วนระยะเวลาที่นำไปตัดขึ้นกับไฟล์ที่เลือกและเงื่อนไขผู้ให้บริการ ตรวจหน้าคลิปสำหรับงานโฆษณาหรือเมื่อบทพูดระบุชื่อสถานที่ เหตุการณ์ หรือบุคคลจริง

`sources` ยังรวมทางเข้าคลัง Mixkit, Vidsplay, Videezy, Magnific (ปลายทางของ Videvo และ Mazwai), Life of Vids, SplitShire และ Pinterest สำหรับตรวจและเลือกจากเว็บโดยตรง Mixkit ให้ดูป้าย Stock Video Free License สำหรับงานเชิงพาณิชย์ ส่วน Pinterest ใช้หาเรฟแล้วตามไปตรวจสิทธิ์ที่ต้นทาง [Mixkit License](https://mixkit.co/license/) · [Pinterest Terms](https://policy.pinterest.com/en/terms-of-service)

## เชื่อมกับ Codex หรือ MCP client

เปิด clone นี้เป็นโปรเจกต์ Codex เพื่อให้เจอสกิล [`$footage-toolkit`](.agents/skills/footage-toolkit/SKILL.md) จากนั้นใช้ CLI ตามตัวอย่างได้ทันที สำหรับ MCP ให้ตั้งตัวเชื่อม stdio โดยกำหนด `cwd` เป็นพาธเต็มของโฟลเดอร์ clone และใช้คำสั่ง `node --env-file-if-exists=.env mcp.mjs` หรือใส่ config นี้ใน Codex แล้วแทนค่า `cwd` ด้วยพาธจริง

```toml
[mcp_servers.footage_toolkit]
command = "node"
args = ["--env-file-if-exists=.env", "mcp.mjs"]
cwd = "C:/path/to/footage-toolkit"
```

- `list_footage_sources` ดูแหล่งที่ตั้งคีย์แล้วและลิงก์เว็บไซต์
- `search_stock_footage` ค้นและคืนรายการที่เปิดตรวจต้นทางได้
- `download_stock_footage` รับ ID ที่เลือกจากคำค้นใน session เดียวกันแล้วบันทึกลง `footage-output/`

ใน 990 Studio ให้เลือกไฟล์ MP4 ที่ดาวน์โหลดแล้วและวางเป็น Insert ตามเวลาของคลิปคัท เก็บ `source.json` ไว้กับช็อตเพื่อย้อนดูที่มาและเครดิต สามารถใช้ไฟล์เดียวกันใน CapCut หรือ editor อื่นได้โดยนำเข้าเป็น B-roll

## ทดสอบ

```sh
node --test
```

ตัวทดสอบใช้ผลตอบกลับจำลองสำหรับ API ของผู้ให้บริการ และตรวจว่า CLI/MCP ส่งผลตามคาดโดยไม่ต้องใช้คีย์

โค้ดเผยแพร่ภายใต้ [MIT License](LICENSE) ไฟล์สื่อที่ผู้ใช้ดาวน์โหลดใช้ใบอนุญาตของผู้ให้บริการและช็อตนั้น
