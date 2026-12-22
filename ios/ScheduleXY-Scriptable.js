// ScheduleXY — виджет расписания лицея НГТУ для iOS (Scriptable)
// Установка:
// 1. Установите приложение Scriptable из App Store (бесплатно).
// 2. Скопируйте этот скрипт в Scriptable под названием "ScheduleXY".
// 3. Запустите скрипт один раз в приложении для выбора класса/учителя,
//    либо укажите класс/учителя в поле Parameter виджета (например: 10-3).

const API_BASE = 'https://lyceum.nstu.ru/info/api';
const PWA_URL = 'https://magmaxy.github.io/ScheduleXY/';
const CONFIG_FILE = 'schedulexy_config.json';

const fm = FileManager.local();
const configPath = fm.joinPath(fm.documentsDirectory(), CONFIG_FILE);

function loadConfig() {
  if (fm.fileExists(configPath)) {
    try {
      return JSON.parse(fm.readString(configPath));
    } catch (_) {}
  }
  return { type: 'class', name: '10-3', showPairs: true };
}

function saveConfig(cfg) {
  fm.writeString(configPath, JSON.stringify(cfg));
}

async function fetchJson(path) {
  const req = new Request(`${API_BASE}/${path}`);
  req.timeoutInterval = 12;
  return await req.loadJSON();
}

function getTodayInfo() {
  const now = new Date();
  const jsDay = now.getDay(); // 0=Sun..6=Sat
  const dayIndex = jsDay === 0 ? 0 : jsDay - 1; // Sun -> Mon(0)
  const targetDate = new Date(now);
  if (jsDay === 0) targetDate.setDate(now.getDate() + 1);
  const dd = String(targetDate.getDate()).padStart(2, '0');
  const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
  const yyyy = targetDate.getFullYear();
  return {
    dayIndex,
    dateStr: `${dd}.${mm}.${yyyy}`,
    isSunday: jsDay === 0,
  };
}

function isCancelled(c) {
  if (!c) return false;
  if (c.isCancelled) return true;
  const s = (c.subject || '').trim().toUpperCase();
  return s === 'F' || s === '$' || s.startsWith('$');
}

function getChangesForLesson(data, type, name, dateStr, lessonNum) {
  const bucket = type === 'teacher' ? data?.changes?.teacher : data?.changes?.class;
  if (!bucket) return [];
  const prefix = `${name}|${dateStr}|${lessonNum}`;
  const out = [];
  for (const [key, val] of Object.entries(bucket)) {
    if (key === prefix || key.startsWith(prefix + '|')) {
      out.push(val);
    }
  }
  return out;
}

function formatSubgroupText(sg, sgChange, isTeacher) {
  const cancelled = isCancelled(sgChange);
  const subj = (sgChange?.subject && !cancelled ? sgChange.subject : sg.subject) || '';
  const room = (sgChange?.room || sg.room || '').replace(/^\(|\)$/g, '');
  const who = isTeacher
    ? (sgChange?.className || sg.className || '')
    : (sgChange?.teacher || sg.teacher || '');
  const parts = [subj];
  if (who) parts.push(who);
  if (room) parts.push(`(${room})`);
  return { text: parts.filter(Boolean).join(' · '), cancelled, replaced: Boolean(sgChange && !cancelled) };
}

async function runSetup() {
  const alert = new Alert();
  alert.title = 'Настройка ScheduleXY';
  alert.message = 'Выберите режим расписания';
  alert.addAction('Класс');
  alert.addAction('Учитель');
  alert.addCancelAction('Отмена');
  const modeIdx = await alert.presentAlert();
  if (modeIdx === -1) return;

  const isTeacher = modeIdx === 1;
  const listRes = await fetchJson(isTeacher ? 'schedule/teachers' : 'schedule/classes');
  const items = isTeacher ? (listRes.teachers || []) : (listRes.classes || []);

  const pick = new Alert();
  pick.title = isTeacher ? 'Выберите учителя' : 'Выберите класс';
  items.slice(0, 60).forEach((item) => pick.addAction(item));
  pick.addCancelAction('Отмена');
  const idx = await pick.presentSheet();
  if (idx === -1) return;

  const cfg = { type: isTeacher ? 'teacher' : 'class', name: items[idx], showPairs: true };
  saveConfig(cfg);

  const done = new Alert();
  done.title = 'Сохранено';
  done.message = `Выбрано: ${cfg.name}`;
  done.addAction('OK');
  await done.presentAlert();
}

async function buildWidget(cfg) {
  const w = new ListWidget();
  w.url = PWA_URL;
  w.backgroundColor = Color.dynamic(new Color('#FFFFFF'), new Color('#0B0B0D'));
  w.setPadding(8, 10, 8, 10);

  const textPrimary = Color.dynamic(new Color('#0F172A'), new Color('#F4F4F5'));
  const textMuted = Color.dynamic(new Color('#AAAAAA'), new Color('#71717A'));
  const subjColor = Color.dynamic(new Color('#222288'), new Color('#93C5FD'));
  const subInfoColor = Color.dynamic(new Color('#226666'), new Color('#5EEAD4'));
  const timeColor = Color.dynamic(new Color('#008000'), new Color('#34D399'));
  const bellColor = Color.dynamic(new Color('#059669'), new Color('#10B981'));
  const changeColor = new Color('#EF4444');
  const dividerColor = Color.dynamic(new Color('#E2E8F0'), new Color('#27272A'));

  const { dayIndex, dateStr, isSunday } = getTodayInfo();
  const dayNames = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const dayShort = dayNames[dayIndex] || 'Пн';

  // Top Row: Target (left) & Live Status (right)
  const topRow = w.addStack();
  topRow.layoutHorizontally();
  topRow.centerAlignContent();
  const targetIcon = topRow.addText(cfg.type === 'teacher' ? '👤 ' : '👥 ');
  targetIcon.font = Font.systemFont(11);
  const title = topRow.addText(cfg.name);
  title.font = Font.boldSystemFont(11.5);
  title.textColor = textPrimary;
  topRow.addSpacer();
  const statusTxt = topRow.addText(isSunday ? 'Завтра' : 'Сегодня');
  statusTxt.font = Font.boldSystemFont(10);
  statusTxt.textColor = bellColor;

  // Date Row
  const dateRow = w.addStack();
  dateRow.layoutHorizontally();
  dateRow.centerAlignContent();
  const dateTxt = dateRow.addText(`${dayShort}, ${dateStr.slice(0, 5)}`);
  dateTxt.font = Font.boldSystemFont(10.5);
  dateTxt.textColor = textPrimary;

  w.addSpacer(4);
  const div = w.addStack();
  div.size = new Size(0, 1);
  div.backgroundColor = dividerColor;
  div.addSpacer();
  w.addSpacer(4);

  try {
    const endpoint =
      cfg.type === 'teacher'
        ? `schedule/teacher/${encodeURIComponent(cfg.name)}?week=0`
        : `schedule/class/${encodeURIComponent(cfg.name)}?week=0`;
    const data = await fetchJson(endpoint);
    const day = (data.days || []).find((d) => d.dayIndex === dayIndex);
    const lessonsMap = new Map((day?.lessons || []).map((l) => [l.num, l]));

    for (let num = 1; num <= 10; num++) {
      if (!lessonsMap.has(num)) {
        const ch = getChangesForLesson(data, cfg.type, cfg.name, dateStr, num);
        if (ch.some((c) => !isCancelled(c))) {
          lessonsMap.set(num, { num, time: '', subgroups: [] });
        }
      }
    }

    const lessons = Array.from(lessonsMap.values()).sort((a, b) => a.num - b.num);
    if (lessons.length === 0) {
      const empty = w.addText('Уроков нет');
      empty.font = Font.systemFont(11);
      empty.textColor = textMuted;
      return w;
    }

    const maxRows = config.widgetFamily === 'large' ? 10 : config.widgetFamily === 'medium' ? 5 : 4;
    for (const lsn of lessons.slice(0, maxRows)) {
      const ch = getChangesForLesson(data, cfg.type, cfg.name, dateStr, lsn.num);
      const baseSgs =
        lsn.subgroups.length === 0 && ch.length > 0
          ? ch.filter((c) => !isCancelled(c)).map((c) => ({
              label: c.group || c.subgroup || c.label || '',
              subject: c.subject || '',
              teacher: c.teacher || '',
              room: c.room || '',
              className: c.className || '',
            }))
          : lsn.subgroups;

      if (baseSgs.length === 0) continue;

      const row = w.addStack();
      row.layoutHorizontally();
      row.topAlignContent();
      row.setPadding(2, 0, 2, 0);

      // Lesson Number
      const numCol = row.addStack();
      numCol.size = new Size(16, 0);
      numCol.centerAlignContent();
      const numTxt = numCol.addText(String(lsn.num));
      numTxt.font = Font.boldSystemFont(10);
      numTxt.textColor = textMuted;

      // Lesson Time (stacked start / end)
      const timeCol = row.addStack();
      timeCol.layoutVertically();
      timeCol.size = new Size(28, 0);
      const timeParts = (lsn.time || '').split(/[–-]/).map((t) => t.trim());
      if (timeParts[0]) {
        const t1 = timeCol.addText(timeParts[0]);
        t1.font = Font.boldSystemFont(7.5);
        t1.textColor = timeColor;
      }
      if (timeParts[1]) {
        const t2 = timeCol.addText(timeParts[1]);
        t2.font = Font.boldSystemFont(7.5);
        t2.textColor = timeColor;
      }

      row.addSpacer(4);

      // Content Column (Subgroup 1 & Optional Subgroup 2)
      const contentCol = row.addStack();
      contentCol.layoutVertically();
      contentCol.spacing = 1.5;

      baseSgs.slice(0, 2).forEach((sg, i) => {
        const sgChange = ch[i] || (baseSgs.length === 1 ? ch[0] : null);
        const cancelled = isCancelled(sgChange);
        const replaced = Boolean(sgChange && !cancelled);
        const subj = (sgChange?.subject && !cancelled ? sgChange.subject : sg.subject) || '—';
        const roomRaw = (sgChange?.room || sg.room || '').replace(/^\(|\)$/g, '').trim();
        const who = cfg.type === 'teacher'
          ? (sgChange?.className || sg.className || '')
          : (sgChange?.teacher || sg.teacher || '');
        const grp = sg.label ? `${String(sg.label).replace(/\D/g, '') || sg.label} группа` : '';

        const sgStack = contentCol.addStack();
        sgStack.layoutVertically();

        // Line 1: Subject + Room on the right
        const line1 = sgStack.addStack();
        line1.layoutHorizontally();
        line1.centerAlignContent();
        const subjTxt = line1.addText(subj);
        subjTxt.font = Font.boldSystemFont(9.5);
        subjTxt.lineLimit = 1;
        subjTxt.textColor = cancelled ? textMuted : replaced ? changeColor : subjColor;
        line1.addSpacer();
        if (roomRaw) {
          const roomTxt = line1.addText(`(${roomRaw})`);
          roomTxt.font = Font.boldSystemFont(9);
          roomTxt.textColor = cancelled ? textMuted : textPrimary;
        }

        // Line 2: Teacher/Class - Group
        const meta = [who, grp].filter(Boolean).join(' - ');
        if (meta) {
          const subTxt = sgStack.addText(meta);
          subTxt.font = Font.systemFont(8);
          subTxt.lineLimit = 1;
          subTxt.textColor = cancelled ? textMuted : subInfoColor;
        }
      });

      w.addSpacer(2);
    }
  } catch (err) {
    const errTxt = w.addText('Ошибка загрузки расписания');
    errTxt.font = Font.systemFont(10);
    errTxt.textColor = changeColor;
  }

  return w;
}

if (!config.runsInWidget) {
  await runSetup();
} else {
  const cfg = loadConfig();
  const param = (args.widgetParameter || '').trim();
  if (param) {
    cfg.name = param;
    cfg.type = /^\d/.test(param) ? 'class' : 'teacher';
  }
  const widget = await buildWidget(cfg);
  Script.setWidget(widget);
}
Script.complete();
