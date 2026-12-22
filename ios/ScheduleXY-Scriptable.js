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
  return { type: 'class', name: '10-3', subgroup: 1, showPairs: true };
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

  const cfg = { type: isTeacher ? 'teacher' : 'class', name: items[idx], subgroup: 1, showPairs: true };
  if (!isTeacher) {
    const sgAlert = new Alert();
    sgAlert.title = 'Подгруппа';
    sgAlert.addAction('1');
    sgAlert.addAction('2');
    const sgIdx = await sgAlert.presentAlert();
    cfg.subgroup = sgIdx === 1 ? 2 : 1;
  }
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
  w.backgroundColor = Color.dynamic(new Color('#FFFFFF'), new Color('#0F1115'));
  w.setPadding(12, 14, 12, 14);

  const textPrimary = Color.dynamic(new Color('#111827'), new Color('#F3F4F6'));
  const textMuted = Color.dynamic(new Color('#6B7280'), new Color('#9CA3AF'));
  const accentColor = new Color('#3B82F6');
  const changeColor = new Color('#EF4444');

  const { dayIndex, dateStr, isSunday } = getTodayInfo();

  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  const title = header.addText(`${cfg.name} · ${isSunday ? 'Завтра' : 'Сегодня'}`);
  title.font = Font.boldSystemFont(13);
  title.textColor = accentColor;
  header.addSpacer();
  const dateTxt = header.addText(dateStr.slice(0, 5));
  dateTxt.font = Font.mediumSystemFont(11);
  dateTxt.textColor = textMuted;

  w.addSpacer(6);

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
      empty.font = Font.systemFont(12);
      empty.textColor = textMuted;
      return w;
    }

    const maxRows = config.widgetFamily === 'large' ? 10 : 5;
    for (const lsn of lessons.slice(0, maxRows)) {
      const ch = getChangesForLesson(data, cfg.type, cfg.name, dateStr, lsn.num);
      const baseSgs =
        lsn.subgroups.length === 0 && ch.length > 0
          ? ch.filter((c) => !isCancelled(c)).map((c) => ({
              subject: c.subject || '',
              teacher: c.teacher || '',
              room: c.room || '',
              className: c.className || '',
            }))
          : lsn.subgroups;

      if (baseSgs.length === 0) continue;

      const row = w.addStack();
      row.layoutHorizontally();
      row.spacing = 6;

      const numTxt = row.addText(`${lsn.num}.`);
      numTxt.font = Font.boldSystemFont(11);
      numTxt.textColor = textMuted;

      const userSg = Number(cfg.subgroup || 1);
      const pickedSg =
        baseSgs.length > 1
          ? baseSgs.find((s) => String(s.label || '').includes(String(userSg))) || baseSgs[0]
          : baseSgs[0];
      const info = formatSubgroupText(pickedSg, ch[0], cfg.type === 'teacher');
      const subjTxt = row.addText(info.text || '—');
      subjTxt.font = Font.systemFont(11);
      subjTxt.lineLimit = 1;
      subjTxt.textColor = info.cancelled
        ? textMuted
        : info.replaced
        ? changeColor
        : textPrimary;

      w.addSpacer(3);
    }
  } catch (err) {
    const errTxt = w.addText('Ошибка загрузки расписания');
    errTxt.font = Font.systemFont(11);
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
