# الرفقة v2 — دليل النشر

## المشروع يتكون من جزئين:
- **backend/** — Node.js + PostgreSQL (يرفع على Railway)
- **frontend/** — HTML واحد (يرفع على GitHub Pages)

---

## ١. رفع الـ Backend على Railway

### الخطوات:
1. أنشئ repo على GitHub اسمه `rafqa-backend` وارفع محتويات مجلد `backend/` فيه
2. روح [railway.app](https://railway.app) واعمل حساب
3. اضغط **New Project** ← **Deploy from GitHub repo** ← اختر `rafqa-backend`
4. بعد ما يكتمل الـ deploy، اضغط **+ New** ← **Database** ← **Add PostgreSQL**
5. Railway تلقائياً يضيف `DATABASE_URL` في الـ environment
6. اضغط على الـ backend service ← **Variables** ← أضف:
   ```
   JWT_SECRET=اكتب_أي_نص_عشوائي_طويل_هنا
   NODE_ENV=production
   ```
7. من **Settings** ← **Networking** ← **Generate Domain** ← انسخ الرابط

---

## ٢. رفع الـ Frontend على GitHub Pages

1. أنشئ repo ثاني اسمه `rafqa`
2. ارفع `frontend/index.html` باسم `index.html`
3. Settings ← Pages ← Source: main / (root) ← Save
4. افتح الرابط وأدخل رابط الـ Railway في شاشة الإعداد

---

## الـ Stack

| طبقة | التقنية |
|------|---------|
| Backend Language | Node.js (JavaScript) |
| Framework | Express.js |
| Real-time | Socket.io |
| Database | PostgreSQL |
| Auth | JWT (JSON Web Tokens) |
| Frontend | HTML + CSS + JS |
| Hosting (Backend) | Railway |
| Hosting (Frontend) | GitHub Pages |

---

## المميزات
- ✦ Real-time updates عبر WebSockets
- ✦ JWT authentication
- ✦ PostgreSQL database مع relations
- ✦ ضغط الصور قبل الرفع
- ✦ CORS support
- ✦ حماية من SQL injection
- ✦ Connection status indicator
