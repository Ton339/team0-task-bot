# team0-task-bot

บอท Discord ที่อ่านงานจาก ClickUp (อ่านอย่างเดียว) แล้วเตือนงานค้างทุกวันจันทร์ถึงศุกร์ 9:00 เวลาไทย
รันบน Cloudflare Workers Free + D1 ไม่มี gateway connection (ใช้ HTTP interactions)

ขั้นตอนตั้งค่าแบบละเอียดอยู่ในคู่มือ `setup-guide.md` ส่วนนี้สรุปสิ่งที่โค้ดต้องการ

## ค่าที่ต้องตั้ง

| ชื่อ | ชนิด | ตั้งที่ | หมายเหตุ |
|---|---|---|---|
| `DISCORD_TOKEN` | secret | `npx wrangler secret put` | Bot token |
| `DISCORD_PUBLIC_KEY` | secret | `npx wrangler secret put` | Public key ของแอป ใช้ตรวจ interaction |
| `CLICKUP_API_TOKEN` | secret | `npx wrangler secret put` | Personal token `pk_...` (ใช้แค่อ่าน) |
| `DISCORD_APPLICATION_ID` | var | `wrangler.toml` | Application ID |
| `DISCORD_GUILD_ID` | var | `wrangler.toml` | Server ID ของ Team 0 |
| `CLICKUP_TEAM_ID` | var | `wrangler.toml` | `90182977815` (workspace) |
| `CLICKUP_SPACE_ID` | var | `wrangler.toml` | `901812512508` (Team Space) |
| `database_id` | D1 | `wrangler.toml` | ได้จาก `npx wrangler d1 create task-bot-db` |

ค่าเสริม (มีค่าเริ่มต้นแล้ว แก้ได้ใน `wrangler.toml`): `CATEGORY_NAME` = Task tacking, `DASHBOARD_CHANNEL_NAME` = dashbord,
`MEMBER_CHANNEL_NAME` = member-task-tacking, `OPEN_STATUSES` = to do,in progress,fix, `CLOSED_STATUSES` = deliver,complete,
`INCLUDE_SUBTASKS` = true

บอทแจ้งเตือนรายคนเฉพาะงานที่สถานะอยู่ใน `OPEN_STATUSES` สถานะอื่น (เช่น cancel) ไม่แจ้ง ส่วนกราฟใน dashboard แสดงทุกสถานะ และ `CLOSED_STATUSES` ใช้คิด % งานเสร็จ

ทดสอบในเครื่อง: คัดลอก `.dev.vars.example` เป็น `.dev.vars` แล้วใส่ secret

## คำสั่ง npm

```
npm install
npx wrangler d1 create task-bot-db     # เอา database_id ไปใส่ wrangler.toml
npm run db:init                        # สร้างตาราง (schema.sql) บน D1
npx wrangler secret put DISCORD_TOKEN  # ทำซ้ำกับ DISCORD_PUBLIC_KEY, CLICKUP_API_TOKEN
npm run deploy                         # ได้ URL https://team0-task-bot.<account>.workers.dev
npm run register                       # ลงทะเบียน slash command ในเซิร์ฟเวอร์ (ต้องมี DISCORD_TOKEN ใน .dev.vars หรือ shell)
npm test                               # ทดสอบ logic (ไม่ต่อเน็ตจริง)
```

แล้วนำ URL ของ Worker (path `/`) ไปใส่ช่อง **Interactions Endpoint URL** ในหน้า Discord Developer Portal

## สิทธิ์บอท

Scopes: `bot`, `applications.commands` · Permissions: View Channel, Send Messages, Manage Roles, Manage Channels (permissions integer `268438544`)
ไม่ต้องเปิด Privileged Gateway Intents

## คำสั่งใน Discord (ใช้ได้เฉพาะคนที่มีสิทธิ์ Manage Roles)

- `/link clickup_user discord_user` เลือกชื่อ ClickUp จากรายการ บอทสร้างยศชื่อเดียวกับ user ClickUp (ถ้ายังไม่มี) แล้วใส่ให้คนนั้น จับคู่ได้หลายต่อหลาย
- `/unlink clickup_user discord_user` ยกเลิกการจับคู่และถอดยศ (ไม่ลบยศออกจากเซิร์ฟเวอร์)
- `/links` ดูการจับคู่ทั้งหมด
- `/remind-now` ส่งข้อความของวันนี้ทันที ใช้ทดสอบ ถ้าวันนี้ส่งแล้วจะไม่ส่งซ้ำ

## การทำงานตอน 9:00

1. หา List ใน Team Space ที่ช่วงวันที่ในชื่อ เช่น `(11/21 - 11/27)` ครอบวันนี้ ถ้าไม่มี (เช่นช่วงรอยต่อ Sprint) ใช้ Sprint ล่าสุดที่เริ่มไปแล้ว
2. ดึงงานของ List นั้น และงานที่ยังไม่ปิดจาก List ก่อนหน้าใน Folder (Cycle) เดียวกัน
3. หาหมวด "Task tacking" และห้อง #dashbord, #member-task-tacking ถ้าไม่มีจะสร้าง
4. ส่งภาพรวม 1 ข้อความใน #dashbord (ไม่แท็กใคร)
5. ส่งข้อความรายคนใน #member-task-tacking คนละ 1 ข้อความ แท็กเฉพาะยศของคนนั้น ถ้าไม่มีงานค้างไม่ส่ง

กันส่งซ้ำ: ตาราง `runs` ล็อกวันละครั้ง และ `daily_sends` บันทึกว่าส่งให้ใครไปแล้ว ยศหนึ่งจึงถูกแท็กไม่เกินวันละครั้ง
ทุกข้อความใช้ `allowed_mentions` จำกัดการแท็ก จึงไม่มี @everyone และไม่แท็กคนอื่นนอกจากยศที่ตั้งใจ
โค้ด ClickUp มีแต่คำสั่ง GET ไม่มีการเขียนกลับ

## โครงสร้าง

```
src/index.ts     จุดเริ่ม: POST / (interactions) และ cron
src/commands.ts  /link /unlink /links /remind-now + autocomplete
src/daily.ts     งานรายวัน
src/sprint.ts    หา Sprint, จัดกลุ่มงาน (pure)
src/messages.ts  สร้างข้อความ (pure)
src/guild.ts     สร้าง/หาหมวด ห้อง ยศ
src/clickup.ts   ClickUp API (GET อย่างเดียว)
src/discord.ts   Discord REST + ตรวจลายเซ็น
src/store.ts     D1
schema.sql       ตาราง links, runs, settings, daily_sends
```
