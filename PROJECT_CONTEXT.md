# Project Context: ScheduleXY

Этот файл содержит полный технический контекст проекта **ScheduleXY** для быстрого продолжения разработки в другой нейросети, IDE или другим разработчиком (включая организаторов хакатона).

---

## 1. Общая информация о проекте
- **Название:** Единая экосистема организации учебного процесса «ScheduleXY»
- **Назначение:** Кроссплатформенный помощник для учащихся, преподавателей и родителей МАОУ «Инженерный лицей НГТУ» (г. Новосибирск).
- **Автор:** Филиппов Дмитрий Дмитриевич (10-3 класс), научный руководитель: Муль Павел Фридрихович.
- **Текущая версия Android:** `1.0.4` (`versionCode = 5`, `applicationId = "ru.nstu.lyceum.schedule"`, `minSdk = 24`, `targetSdk = 34`).
- **Репозиторий:** `https://github.com/MagmaXY/ScheduleXY.git`

---

## 2. Структура репозитория

```text
ScheduleXY/
├── app/                          # Нативное Android-приложение (Kotlin + Jetpack Compose + Material 3)
│   ├── build.gradle.kts          # Зависимости и версия (1.0.3, versionCode 4)
│   └── src/main/java/ru/nstu/lyceum/schedule/
│       ├── LyceumApp.kt          # Application: инициализация API, кэша, репозиториев, YandexSync, ClassShare
│       ├── data/
│       │   ├── api/              # LyceumApiService.kt (Retrofit 2), ApiModels.kt
│       │   ├── local/            # CacheManager.kt, NotesRepository.kt, NoteFilesManager.kt, FreeAvailabilityEngine.kt, NotesModels.kt
│       │   ├── repository/       # ScheduleRepository.kt, PreferencesRepository.kt
│       │   ├── sync/             # YandexDiskSyncService.kt, ClassShareRepository.kt (Supabase)
│       │   └── update/           # AppUpdateManager.kt
│       ├── domain/               # BellSchedule.kt, PairSchedule.kt, RealtimeSyncManager.kt, VacationChecker.kt
│       ├── notifications/        # OngoingStatusNotificationManager, ScheduleNotificationManager, ScheduleSyncWorker
│       ├── tiles/                # ScheduleTileService (плитка быстрых настроек)
│       ├── widget/               # ScheduleWidgetProvider, ScheduleWidgetService (виджет 2x2)
│       └── ui/
│           ├── MainActivity.kt   # Корневой экран, навигация, OAuth-коллбек
│           ├── screens/          # ScheduleScreen.kt, NotesScreen.kt, CalendarScreen.kt, FreeRoomsScreen.kt, ArchiveScreen.kt, SettingsDialog.kt
│           └── components/       # LessonCard.kt, PairCard.kt, DaySelector.kt, NoteEditDialog.kt, WeekScheduleTable.tsx и др.
├── web/                          # Кроссплатформенный веб-клиент PWA (React 19 + TypeScript + Vite)
│   ├── package.json
│   ├── vite.config.ts            # Настройка Vite + vite-plugin-pwa (Workbox)
│   └── src/
│       ├── api/                  # client.ts (fetchWithProxy, Promise.any), endpoints.ts, scheduleRepository.ts
│       ├── cache/                # cacheManager.ts (IndexedDB)
│       ├── domain/               # bellSchedule.ts, pairSchedule.ts, schedulePairMerger.ts, freeAvailabilityEngine.ts, vacationChecker.ts
│       ├── services/             # yandexSync.ts, classShareService.ts, noteFilesService.ts, notificationService.ts
│       ├── store/                # scheduleStore.ts, notesStore.ts, preferencesStore.ts (Zustand)
│       ├── pages/                # SchedulePage.tsx, NotesPage.tsx, CalendarPage.tsx, FreeRoomsPage.tsx, ArchivePage.tsx, WidgetPage.tsx
│       └── utils/                # smartSearch.ts, notesLessonHelper.ts, dateUtils.ts, scheduleNav.ts
├── yandex-cloud/                 # Бессерверные функции (CORS-прокси + рассылка Web Push через OneSignal)
│   ├── notifier.js
│   └── package.json
├── .github/workflows/deploy.yml  # Автодеплой PWA (web/dist) на GitHub Pages при push в main/master
├── supabase_setup.sql            # SQL-схема таблицы shared_notes, RLS, GRANT и триггер автоочистки (TTL 21 день)
└── PROJECT_CONTEXT.md            # Этот файл
```

---

## 3. Архитектура и ключевые механизмы

### 3.1. Источник расписания и маршрутизация
- Базовый API лицея: `https://lyceum.nstu.ru/info/api/`
  - `schedule/classes`, `schedule/teachers`
  - `schedule/class/{name}?week={n}`, `schedule/teacher/{name}?week={n}`
  - `schedule/archive`, `events`
  - `schedule/free-rooms`, `free-teachers`, `admin/check`, `POST schedule/refresh` (заголовок `X-Admin-Password`)
- **Android:** `Retrofit 2` + `OkHttp 4` с сохранением кэша в `filesDir/schedule_cache` (`CacheManager.kt`).
- **Web PWA:** `fetchWithProxy` в `web/src/api/client.ts` (в dev — `/api-lyceum`, в prod — `Promise.any` между прямым запросом и прокси Yandex Cloud Functions `DEFAULT_PROXY_BASE` с отменой проигравшего через `AbortController`). Кэш хранится в `IndexedDB` (`idb-keyval`).

### 3.2. Доменная логика (синхронна в Kotlin и TypeScript)
- **Звонки и пары:** `BellSchedule` (12 слотов по 45/40 мин, 8 в субботу) и `SchedulePairMerger` (объединение уроков `[1,2]`, `[3,4]`, `[5,6]`, `[7,8]` в пары для 9–11 классов). В `RealtimeSyncManager.kt` поле `lessonBellState` всегда хранит номер текущего урока по `BellSchedule` (используется в `FreeRoomsScreen.kt`), независимо от режима пар в статус-баре.
- **Свободные кабинеты:** `FreeAvailabilityEngine` анализирует расписание 39 классов и базовый список помещений с учётом замен и отмен.
- **Умный поиск:** `smartSearch.ts` / `SmartSearchEngine.kt` — нормализация `ё→е`, коррекция раскладки `EN ↔ RU`, синонимы, расстояние Левенштейна.
- **Производительность и UX (Android):**
  - В `MainActivity.kt` все 5 вкладок удерживаются в памяти через нелистаемый `HorizontalPager` (`beyondBoundsPageCount = 4`), переключение вкладок мгновенное.
  - В `ScheduleScreen.kt` используется `HorizontalPager` (`beyondBoundsPageCount = 1`, `key(cycleOrder)`), предвычисление `notesByLesson` и `remember` для `VacationChecker.isVacation`.
  - В горизонтальной ориентации (`ScheduleScreen.kt`, `ArchiveScreen.kt`) по умолчанию открывается таблица недели (`dayIndex == 6`).
  - В `CalendarScreen.kt` карточки списка «Ближайшие события и заметки» кликабельны (переход к месяцу и дню события).
- **Совмещённые классы (Web PWA):** функция `splitCombinedClasses` в `LessonBody.tsx` (используется также в `LessonCard.tsx` и `PairCard.tsx`) разбивает совмещённые классы на отдельные кликабельные кнопки.

### 3.3. Заметки, ДЗ, Яндекс.Диск, СДО Moodle и обмен с классом (Supabase)
1. **Личные заметки и файлы:**
   - Android: `NotesRepository.kt` (`lyceum_notes.json` в `filesDir`) + `NoteFilesManager.kt` (`filesDir/note_files` и публичная папка `Pictures/ScheduleXY` / `Download/ScheduleXY`).
   - Web PWA: `notesStore.ts` + `noteFilesService.ts` (`IndexedDB`).
   - Двусторонняя синхронизация через **Яндекс.Диск REST API** (`OAuth 2.0`, `CLIENT_ID = "2954ef8874cf4e239c98b99a2cbedf36"`): файлы `app:/lyceum_notes.json` и папка `app:/files/`. Слияние по `updatedAt` и мягкое удаление (`deletedAt`).
2. **Авторизация через СДО Moodle (`supabase/functions/moodle-auth/index.ts`):**
   - В Moodle лицея (`https://lyceum.nstu.ru/sdo/`) отключены веб-службы (`moodle_mobile_app`), поэтому Edge Function `moodle-auth` (задеплоена в Supabase, `Verify JWT with legacy secret = OFF`, секрет `JWT_SECRET` задан) выполняет вход через HTML-форму (`/login/index.php` с `logintoken` + `MoodleSession`).
   - Функция открывает доступные курсы пользователя (в приоритете — «Информатика»), считывает выбранную группу (`Группа: 10В`) и маппит букву класса в формат расписания (`А→1`, `Б→2`, `В→3` и т.д., например `10В → 10-3`), сверяя с `schedule/classes`.
   - Роль `teacher` присваивается только при наличии интерфейса редактирования курсов в Moodle (`setmode` / `Включить редактирование`) или совпадении ФИО со списком из `schedule/teachers` (чтобы контент курсов вроде «Кафедральные контрольные работы» не давал ложных срабатываний).
   - Функция выдаёт подписанный HS256 JWT на 30 дней с полями `class_name` и `app_role`. Сессия хранится в `PreferencesRepository.kt` (Android) и `localStorage` (`lyceum_moodle_session` в PWA).
3. **Обмен ДЗ и заметками с классом (`ClassShareRepository.kt` / `classShareService.ts`):**
   - Кнопка **«Поделиться с классом»** на карточках во вкладке «Заметки» видна в режиме класса при активной авторизации Яндекс.Диска. При первом нажатии без СДО открывается диалог входа в Moodle; ученик может публиковать только в свой закреплённый `class_name`.
   - При публикации вложения загружаются на Яндекс.Диск, публикуются через `PUT /v1/disk/resources/publish` (получается `public_url`), после чего метаданные и текст отправляются в **Supabase** (`POST /rest/v1/shared_notes?on_conflict=class_name,source_note_id`) с заголовком `Authorization: Bearer <moodle_jwt>`.
   - В строке категорий заметок есть кнопка **«Обновить»** — запрашивает из Supabase непросроченные записи (`expires_at > now()`) для выбранного класса, отфильтровывает уже импортированные `source_note_id` и предлагает скопировать новые в локальный кеш (скачивание файлов идёт без OAuth через `GET /v1/disk/public/resources/download?public_key=...`). Если у получателя включена синхронизация с Яндекс.Диском, после импорта автоматически запускается `sync()`.
   - **Схема Supabase (`grpsolitkhqzdmrswmfl`):** описана в `supabase_setup.sql` (таблица `public.shared_notes`, `UNIQUE (class_name, source_note_id)`, `GRANT SELECT, INSERT, UPDATE` для `anon`/`authenticated`, RLS-политики `Allow moodle class insert` / `Allow moodle class update` с проверкой `auth.jwt() ->> 'class_name'`, триггер автоочистки `trg_cleanup_expired_shared_notes` для записей старше 21 дня).

---

## 4. Сборка и запуск

### 4.1. Локальное окружение на текущей машине
- **Git:** `C:\Users\danet\AppData\Local\GitHubDesktop\app-3.7.1\resources\app\git\cmd\git.exe` (пушить в GitHub удобнее через GitHub Desktop).
- **Node.js (портативный v20.18.1):** `C:\Users\danet\AppData\Local\Programs\nodejs\node-v20.18.1-win-x64`
- **Android SDK (API 34):** `C:\Users\danet\AppData\Local\Android\Sdk` (`platform-tools`, `platforms;android-34`, `build-tools;34.0.0`)

### 4.2. Команды сборки
**Web PWA (`web/`):**
```powershell
$env:PATH = "C:\Users\danet\AppData\Local\Programs\nodejs\node-v20.18.1-win-x64;$env:PATH"
cd web
npm run build
```
*(На Windows при первом запуске может понадобиться `npm install --no-save @rolldown/binding-win32-x64-msvc`, если `package-lock.json` обновлялся в Linux.)*

**Android APK / Bundle:**
```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat assembleDebug
# Для релиза (APK + App Bundle .aab):
.\gradlew.bat assembleRelease bundleRelease
```
Готовые сборки версии `1.0.4` (тег `v1.0.4`):
- Debug APK: `app/build/outputs/apk/debug/ScheduleXY_v1.0.4.apk`
- Release APK: `app/build/outputs/apk/release/ScheduleXY_v1.0.4.apk`
- Release App Bundle: `app/build/outputs/bundle/release/app-release.aab`

---

## 5. Следующие шаги (Backlog)
1. Сделать `git push origin main --tags` (через GitHub Desktop), чтобы задеплоить обновлённую PWA на GitHub Pages.
2. Прикрепить `ScheduleXY_v1.0.4.apk` и `app-release.aab` в раздел **Releases** на GitHub.
3. Перспективы развития: интеграция оценок из ГИС НСО «Электронная школа», выделенный микросервис для мгновенных Push-уведомлений, предиктивные напоминания о контрольных, трансляция `/widget` на экраны в холлах лицея.
