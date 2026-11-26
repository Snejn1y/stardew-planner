# Розгортання та встановлення на iPad

## 1. Приватний репозиторій на GitHub

1. Відкрийте https://github.com/new, назва наприклад `stardew-farm-planner`, оберіть **Private**, без README/.gitignore/ліцензії. Натисніть **Create repository**.
2. У папці проєкту:

   ```bash
   git remote add origin https://github.com/<ваш-логін>/stardew-farm-planner.git
   git push -u origin feat/stage1
   ```

   (Якщо хочете деплоїти з `main`, спершу злийте гілку в `main` і запуште `main`.)

## 2. Cloudflare Pages

1. https://dash.cloudflare.com → **Workers & Pages** → **Create** → вкладка **Pages** → **Connect to Git**.
2. Авторизуйте GitHub і виберіть репозиторій (доступ можна обмежити лише ним).
3. Налаштування збірки:
   - **Production branch**: `main` (або `feat/stage1`, якщо ще не злили);
   - **Framework preset**: None (або Vite);
   - **Build command**: `npm run build`;
   - **Build output directory**: `dist`;
   - **Environment variables**: `NODE_VERSION` = `22`.
4. **Save and Deploy**. Після збірки застосунок буде на `https://<проєкт>.pages.dev` (HTTPS, потрібний для service worker).
5. Кожен push у вибрану гілку перезбирає сайт автоматично. Нова версія застосунку встановлюється у фоні й підхоплюється при **наступному запуску** (закрийте застосунок повністю й відкрийте знову).

## 3. Встановлення на iPad

1. Відкрийте адресу `https://<проєкт>.pages.dev` у **Safari** (саме Safari, не Chrome).
2. Натисніть **Поділитися** → **На початковий екран** → **Додати**.
3. Запустіть застосунок з іконки. Один раз відкрийте ферму онлайн: після цього вона (і всі пори року цієї ферми) працює без мережі. Інші ферми кешуються при першому відкритті.

## 4. Перевірка на iPad під час розробки (локальна мережа)

1. Комп'ютер та iPad в одній Wi-Fi мережі.
2. `npm run dev -- --host`, у виводі знайдіть адресу `http://192.168.x.x:5173`, відкрийте її в Safari на iPad (за потреби дозвольте вхідні з'єднання у брандмауері Windows).
3. Обмеження: це **HTTP**, тому service worker (офлайн) і буфер обміну (копіювання посилання) не працюють, а у dev-режимі service worker вимкнено взагалі. Це лише для швидкої перевірки дотику та Pencil. Офлайн та встановлення перевіряйте на `pages.dev`, або локально через `npm run build && npm run preview -- --host` (теж HTTP, тож для офлайну потрібен HTTPS-тунель).
